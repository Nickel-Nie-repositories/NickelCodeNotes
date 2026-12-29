import * as assert from 'node:assert/strict';
import { CONFIDENCE } from '../ncnote/code/confidence';
import { buildMenuActions } from '../ncnote/menuFeatures';
import { analyzeLine, analyzeLineWithMeta, supportsLanguage } from '../ncnote/code/engine';
import { C_FEATURES } from '../ncnote/code/languages/c.features';
import { CPP_FEATURES } from '../ncnote/code/languages/cpp.features';
import { runLanguageFeature } from '../ncnote/code/languages';
import { placeAvoiding, placeRelative } from '../ncnote/placement';
import { analyzeCDeclaration, isCDeclarationStart } from '../ncnote/code/languages/c.declaration';
import { analyzeCPreprocessor, isCPreprocessorLine } from '../ncnote/code/languages/c.preprocessor';
import { classifyLocally } from '../ncnote/code/local';
import { mergeRefsByConfidence, mergeSemanticFacts } from '../ncnote/code/merge';
import { buildNodeTree } from '../ncnote/code/nodes';
import type { TokenNode } from '../ncnote/code/nodes';
import { addPending, createPendingTable, fillPending, pendingEmpty, pendingSize, takePending } from '../ncnote/code/pending';
import { createRefSink } from '../ncnote/code/refs';
import { parseGrammar } from '../ncnote/code/ruleEngine';
import type { GrammarDefinition } from '../ncnote/code/ruleEngine';
import {
  parseTypeScriptExpression,
  typeScriptExpressionPattern,
} from '../ncnote/code/languages/ts.expression';
import { findEnclosingScopes, hasFunctionScope } from '../ncnote/code/scope';
import {
  boundaryProfileFor,
  findBlocks,
  findNextLine,
  findUnit,
  readUnit,
  stripLineComments,
} from '../ncnote/code/boundary';
import { REF_KINDS, SYMBOL_KINDS } from '../ncnote/code/kinds';
import { tokenizeLine, tokenizeUnit } from '../ncnote/code/tokenize';
import type { LanguageLineContext } from '../ncnote/code/types';

const lex = (line: string): ReturnType<typeof tokenizeLine> =>
  tokenizeLine(line, {    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '"', close: '"' }],
    keywords: ['typedef', 'struct', 'int', 'function', 'return', 'const', 'void'],
  });

const nodes = (line: string) => buildNodeTree(lex(line)).children;

const context = (documentText: string, line = 0): LanguageLineContext => ({
  line,
  documentText,
  resolveInfo: async () => undefined,
});

suite('code 分析框架', () => {
  test('全局类型表包含基本词', () => {
    assert.ok(SYMBOL_KINDS.includes('function'));
    assert.ok(SYMBOL_KINDS.includes('typeAlias'));
    assert.ok(REF_KINDS.includes('call'));
    assert.ok(REF_KINDS.includes('argument'));
    assert.ok(REF_KINDS.includes('operand'));
    assert.ok(REF_KINDS.includes('access'));
  });

  test('置信度分四档', () => {
    assert.equal(CONFIDENCE.semantic, 1);
    assert.equal(CONFIDENCE.local, 0.9);
    assert.equal(CONFIDENCE.structure, 0.6);
    assert.equal(CONFIDENCE.guess, 0.3);
  });

  test('语言适配器已注册', async () => {
    assert.ok(supportsLanguage('c'));
    assert.ok(supportsLanguage('typescript'));
    assert.deepEqual(await analyzeLine('const x = foo(1);', 'typescript'), []);
    const cRefs = await analyzeLine('f(x);', 'c', context('f(x);'));
    assert.ok(cRefs.some((ref) => ref.name === 'f' && ref.refType === 'call'));
  });

  test('不完整判断仍保留', async () => {
    assert.equal((await analyzeLineWithMeta('function f(a) {', 'typescript')).incomplete, true);
    assert.equal((await analyzeLineWithMeta('int main( {', 'c', context('int main( {'))).incomplete, true);
    assert.equal((await analyzeLineWithMeta('const x = 1;', 'typescript')).incomplete, false);
  });

  test('L1 平衡组树', () => {
    const tree = buildNodeTree(lex('foo(bar, baz)'));
    assert.equal(tree.children.length, 2);
    assert.equal(tree.children[1].kind, 'group');
    assert.equal(tree.incomplete, false);
    assert.equal(buildNodeTree(lex('foo( {')).incomplete, true);
  });

  test('L2 规则框架（通用 toy 规则）', () => {
    const tree = buildNodeTree(lex('foo(bar, baz)'));
    const result = classifyLocally(tree.children, [
      { id: 'callee', when: { nextGroupOpen: '(' }, set: { refType: 'call' } },
      {
        id: 'argument',
        when: { parentGroupOpen: '(', afterCommaOrOpen: true, beforeCommaOrClose: true },
        set: { refType: 'argument' },
      },
    ]);
    assert.ok(result.refs.some((ref) => ref.name === 'foo' && ref.refType === 'call'));
    assert.ok(result.refs.some((ref) => ref.name === 'bar' && ref.refType === 'argument'));
  });

  test('L3 C 声明解析', () => {
    const tree = buildNodeTree(lex('int (*fp)(int), x;'));
    const refs: Parameters<typeof createRefSink>[0] = [];
    analyzeCDeclaration(tree.children, createRefSink(refs));
    assert.ok(refs.some((ref) => ref.name === 'fp' && ref.kind === 'variable'));
    assert.ok(refs.some((ref) => ref.name === 'x' && ref.kind === 'variable'));
    assert.equal(isCDeclarationStart(tree.children), true);
    assert.equal(isCDeclarationStart(buildNodeTree(lex('f(x);')).children), false);
  });

  test('C 完整入口：声明/调用/常量', async () => {
    let refs = await analyzeLine('int add(int a, int b);', 'c', context('int add(int a, int b);'));
    assert.ok(refs.some((ref) => ref.name === 'add' && ref.kind === 'function'));
    assert.ok(refs.some((ref) => ref.name === 'a' && ref.kind === 'variable'));
    assert.ok(!refs.some((ref) => ref.name === 'add' && ref.refType === 'call'));

    refs = await analyzeLine('const double GOLDEN = 1.618;', 'c', context('const double GOLDEN = 1.618;'));
    assert.ok(refs.some((ref) => ref.name === 'GOLDEN' && ref.kind === 'constant'));

    refs = await analyzeLine('f(x);', 'c', context('f(x);'));
    assert.ok(refs.some((ref) => ref.name === 'f' && ref.refType === 'call'));
    assert.ok(refs.some((ref) => ref.name === 'x' && ref.refType === 'argument'));
  });

  test('C 完整入口：struct 类型引用/字段/初始化器', async () => {
    const documentText = [
      'struct Point { int x; int y; };',
      'struct Point origin = {0, 0};',
      'struct Point *origin_ptr = &origin;',
    ].join('\n');
    let refs = await analyzeLine('struct Point origin = {0, 0};', 'c', context(documentText, 1));
    assert.ok(refs.some((ref) => ref.name === 'Point' && ref.refType === 'type' && ref.kind === 'struct'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'origin' && ref.kind === 'variable'), JSON.stringify(refs));

    refs = await analyzeLine('struct Point *origin_ptr = &origin;', 'c', context(documentText, 2));
    assert.ok(refs.some((ref) => ref.name === 'Point' && ref.refType === 'type' && ref.kind === 'struct'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'origin_ptr' && ref.kind === 'variable'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'origin' && ref.refType === 'operand'), JSON.stringify(refs));
  });

  test('C 完整入口：typedef 函数指针参数', async () => {
    const documentText = [
      'typedef void (*callback_fn)(int code, void *ctx);',
      'void apply(callback_fn fn, void *ctx);',
    ].join('\n');
    const refs = await analyzeLine('void apply(callback_fn fn, void *ctx);', 'c', context(documentText, 1));
    assert.ok(refs.some((ref) => ref.name === 'apply' && ref.kind === 'function'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'callback_fn' && ref.refType === 'type' && ref.kind === 'typeAlias'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'fn' && ref.kind === 'variable'), JSON.stringify(refs));
    assert.ok(!refs.some((ref) => ref.name === 'callback_fn' && ref.refType === 'operand'), JSON.stringify(refs));
  });

  test('C 完整入口：成员访问', async () => {
    const refs = await analyzeLine('obj.method();', 'c', context('obj.method();'));
    assert.ok(refs.some((ref) => ref.name === 'obj' && ref.refType === 'access'));
    assert.ok(refs.some((ref) => ref.name === 'method' && ref.refType === 'call'));
    assert.ok(!refs.some((ref) => ref.name === 'method' && ref.refType === 'access'));
  });

  test('C 完整入口：结构体字段写', async () => {
    const documentText = [
      'struct Point { int x; int y; };',
      'struct Point pts[3];',
      'pts[0].x = 1;',
    ].join('\n');
    const refs = await analyzeLine('pts[0].x = 1;', 'c', context(documentText, 2));
    assert.ok(refs.some((ref) => ref.name === 'x' && ref.kind === 'field' && ref.refType === 'write'), JSON.stringify(refs));
    assert.ok(!refs.some((ref) => ref.name === 'x' && ref.refType === 'access'), JSON.stringify(refs));
  });

  test('C 成员作为参数/运算：容器 access，成员 argument/read', async () => {
    let refs = await analyzeLine('f(s.value);', 'c', context('f(s.value);'));
    assert.ok(refs.some((ref) => ref.name === 's' && ref.refType === 'access'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'value' && ref.refType === 'argument'), JSON.stringify(refs));

    refs = await analyzeLine('s.value + 1;', 'c', context('s.value + 1;'));
    assert.ok(refs.some((ref) => ref.name === 's' && ref.refType === 'access'), JSON.stringify(refs));
    assert.ok(refs.some((ref) => ref.name === 'value' && ref.refType === 'read'), JSON.stringify(refs));
  });

  test('C++ 入口：class/namespace/enum/using/字段/方法', async () => {
    assert.ok(supportsLanguage('cpp'));
    const documentText = [
      'class Shape {',
      'public:',
      '  int id_ = 0;',
      '  void setName(const std::string& name) { }',
      '};',
      'namespace geometry {',
      '  enum class Color : int { Red, Green };',
      '}',
      'using Vec2f = geometry::Vec2;',
      'struct Vec2 { double x; double y; };',
    ].join('\n');

    let refs = await analyzeLine('class Shape {', 'cpp', context(documentText, 0));
    assert.ok(refs.some((ref) => ref.name === 'Shape' && ref.kind === 'class'));
    refs = await analyzeLine('  int id_ = 0;', 'cpp', context(documentText, 2));
    assert.ok(refs.some((ref) => ref.name === 'id_' && ref.kind === 'field'));
    refs = await analyzeLine('  void setName(const std::string& name) { }', 'cpp', context(documentText, 3));
    assert.ok(refs.some((ref) => ref.name === 'setName' && ref.kind === 'method'));
    refs = await analyzeLine('namespace geometry {', 'cpp', context(documentText, 5));
    assert.ok(refs.some((ref) => ref.name === 'geometry' && ref.kind === 'namespace'));
    refs = await analyzeLine('  enum class Color : int { Red, Green };', 'cpp', context(documentText, 6));
    assert.ok(refs.some((ref) => ref.name === 'Color' && ref.kind === 'enum'));
    assert.ok(refs.some((ref) => ref.name === 'Red' && ref.kind === 'enumMember'));
    refs = await analyzeLine('using Vec2f = geometry::Vec2;', 'cpp', context(documentText, 8));
    assert.ok(refs.some((ref) => ref.name === 'Vec2f' && ref.kind === 'typeAlias'));
  });

  test('菜单声明：按功能分组，语言功能可用才生成', () => {
    const actions = buildMenuActions(C_FEATURES, [
      { name: 'f', kind: 'function', refType: 'call' },
      { name: 'a', kind: 'variable', refType: 'argument' },
      { name: 'b', kind: 'variable', refType: 'argument' },
    ]);
    const groups = new Set(actions.filter((action) => action.symbol).map((action) => action.featureLabel));
    assert.ok(groups.has('展开引用'), JSON.stringify([...groups]));
    assert.ok(groups.has('展开内部引用'), JSON.stringify([...groups]));
    assert.ok(groups.has('追溯变量'), JSON.stringify([...groups]));
    assert.ok(groups.has('跟踪变量'), JSON.stringify([...groups]));
    assert.equal(groups.has('展开变量引用'), false, JSON.stringify([...groups]));

    const fActions = actions.filter((action) => action.symbol?.name === 'f');
    assert.deepEqual(fActions.map((action) => action.symbolLabel), ['函数 f', '函数 f']);
    const aActions = actions.filter((action) => action.symbol?.name === 'a');
    assert.deepEqual(aActions.map((action) => action.symbolLabel), ['变量 a', '变量 a']);

    const statement = actions.find((action) => !action.symbol);
    assert.equal(statement?.label, '展开下一步骤');
    assert.equal(statement?.menuId, 'menu.expandNext');
    assert.equal(C_FEATURES.length, 5);
  });

  test('菜单声明：unknown kind 按 refType 兜底', () => {
    const actions = buildMenuActions(C_FEATURES, [
      { name: 'f', kind: 'unknown', refType: 'call' },
    ]);
    assert.ok(
      actions.some(
        (action) =>
          action.menuId === 'menu.references' && action.symbolLabel === '函数 f',
      ),
      JSON.stringify(actions),
    );
  });

  test('菜单声明：C++ 方法与 C 变量各自匹配语言能力', () => {
    const cppActions = buildMenuActions(CPP_FEATURES, [
      { name: 'm', kind: 'method' },
    ]);
    assert.ok(cppActions.some((action) => action.menuId === 'menu.references'));
    assert.ok(cppActions.some((action) => action.menuId === 'menu.internalReferences'));
    const cActions = buildMenuActions(C_FEATURES, [{ name: 'a', kind: 'variable' }]);
    assert.ok(cActions.some((action) => action.menuId === 'menu.tracePrevious'));
  });

  test('展开下一步骤：C 语言从分号后找下一句', async () => {
    const text = 'int x = 1;\nint y = 2;\n';
    const result = await runLanguageFeature('c', 'expandNext', undefined, {
      location: { path: 'a.c', line: 1, column: 1, language: 'c' },
      text,
    });
    assert.deepEqual(result, [
      { path: 'a.c', line: 2, column: 1, language: 'c' },
    ]);
  });

  test('过程方向默认从左到右：新便签放在锚点右侧', () => {
    assert.deepEqual(
      placeRelative(
        { x: 100, y: 50, w: 220, h: 160 },
        { w: 220, h: 160 },
        'leftToRight',
        40,
      ),
      { x: 360, y: 50 },
    );
  });

  test('向右主方向撞到便签时默认向下避让到整列最下方', () => {
    const anchor = { id: 'a', x: 0, y: 0, w: 200, h: 100 };
    const blocker = { id: 'b', x: 240, y: 0, w: 200, h: 100 };
    assert.deepEqual(
      placeAvoiding(anchor, { w: 220, h: 160 }, 'leftToRight', 40, [anchor, blocker], new Map()),
      { x: 240, y: 140 },
    );
  });

  test('向右时空位没被占就不避让，即使同列更远处有便签', () => {
    const anchor = { id: 'a', x: 0, y: 0, w: 200, h: 100 };
    const farBelow = { id: 'b', x: 240, y: 600, w: 200, h: 100 };
    assert.deepEqual(
      placeAvoiding(anchor, { w: 220, h: 160 }, 'leftToRight', 40, [anchor, farBelow], new Map()),
      { x: 240, y: 0 },
    );
  });

  test('右侧占位便签的父便签更靠下时改为向上避让', () => {
    const anchor = { id: 'a', x: 0, y: 100, w: 200, h: 100 };
    const blocker = { id: 'b', x: 240, y: 100, w: 200, h: 100 };
    const ownParent = { id: 'ap', x: 0, y: 0, w: 200, h: 100 };
    const blockerParent = { id: 'bp', x: 240, y: 300, w: 200, h: 100 };
    const parents = new Map([
      ['a', 'ap'],
      ['b', 'bp'],
    ]);
    assert.deepEqual(
      placeAvoiding(
        anchor,
        { w: 220, h: 160 },
        'leftToRight',
        40,
        [anchor, blocker, ownParent, blockerParent],
        parents,
      ),
      { x: 240, y: -100 },
    );
  });

  test('比较父便签中心而不是顶边，避免高便签误判为更靠下', () => {
    const anchor = { id: 'a', x: 0, y: 100, w: 200, h: 100 };
    const blocker = { id: 'b', x: 240, y: 100, w: 200, h: 100 };
    const ownParent = { id: 'ap', x: -300, y: 0, w: 200, h: 600 };
    const blockerParent = { id: 'bp', x: 600, y: 200, w: 200, h: 100 };
    const parents = new Map([
      ['a', 'ap'],
      ['b', 'bp'],
    ]);
    assert.deepEqual(
      placeAvoiding(
        anchor,
        { w: 220, h: 160 },
        'leftToRight',
        40,
        [anchor, blocker, ownParent, blockerParent],
        parents,
      ),
      { x: 240, y: 240 },
    );
  });

  test('右侧阻挡便签是自己的直接子便签时默认向下', () => {
    const anchor = { id: 'a', x: 0, y: 100, w: 200, h: 100 };
    const child = { id: 'b', x: 240, y: 100, w: 200, h: 100 };
    assert.deepEqual(
      placeAvoiding(
        anchor,
        { w: 220, h: 160 },
        'leftToRight',
        40,
        [anchor, child],
        new Map([['b', 'a']]),
      ),
      { x: 240, y: 240 },
    );
  });

  test('多个右侧占位便签时优先最靠左的那个，避免方向抖动', () => {
    const anchor = { id: 'a', x: 0, y: 100, w: 200, h: 100 };
    const left = { id: 'left', x: 240, y: 50, w: 200, h: 100 };
    const right = { id: 'right', x: 300, y: 120, w: 200, h: 100 };
    const ownParent = { id: 'ap', x: -300, y: 0, w: 200, h: 100 };
    const leftParent = { id: 'lp', x: -300, y: 0, w: 200, h: 100 };
    const rightParent = { id: 'rp', x: 600, y: 400, w: 200, h: 100 };
    const parents = new Map([
      ['a', 'ap'],
      ['left', 'lp'],
      ['right', 'rp'],
    ]);
    assert.deepEqual(
      placeAvoiding(
        anchor,
        { w: 220, h: 160 },
        'leftToRight',
        40,
        [anchor, left, right, ownParent, leftParent, rightParent],
        parents,
      ),
      { x: 240, y: 260 },
    );
  });

  test('向下主方向撞到便签时向右避让到整行最右侧', () => {
    const anchor = { id: 'a', x: 0, y: 0, w: 200, h: 100 };
    const blocker = { id: 'b', x: 0, y: 140, w: 200, h: 100 };
    assert.deepEqual(
      placeAvoiding(anchor, { w: 220, h: 160 }, 'topToBottom', 40, [anchor, blocker], new Map()),
      { x: 240, y: 140 },
    );
  });

  test('向下时空位没被占就不避让，即使同行更远处有便签', () => {
    const anchor = { id: 'a', x: 0, y: 0, w: 200, h: 100 };
    const farRight = { id: 'b', x: 600, y: 140, w: 200, h: 100 };
    assert.deepEqual(
      placeAvoiding(anchor, { w: 220, h: 160 }, 'topToBottom', 40, [anchor, farRight], new Map()),
      { x: 0, y: 140 },
    );
  });

  test('功能返回值：没有 handler 时返回空 CodeLocation[]', async () => {
    assert.deepEqual(
      await runLanguageFeature('c', 'references', { name: 'f', kind: 'function' }),
      [],
    );
  });

  test('外层作用域：类/方法/block', () => {
    const documentText = [
      'class A {',
      '  int field;',
      '  void m() {',
      '    if (x) {',
      '      int local;',
      '    }',
      '  }',
      '};',
    ].join('\n');
    const scopes = findEnclosingScopes(documentText, 4);
    assert.deepEqual(scopes.map((scope) => scope.kind), ['class', 'method', 'block']);
    assert.equal(scopes[1]?.headerLine, 2);
    assert.equal(hasFunctionScope(scopes), true);

    const structReturningFunction = [
      'struct Point make_point(int x, int y) {',
      '  struct Point p = { x, y };',
      '  return p;',
      '}',
    ].join('\n');
    const functionScopes = findEnclosingScopes(structReturningFunction, 1);
    assert.equal(functionScopes[0]?.kind, 'function');
    assert.equal(functionScopes[0]?.name, 'make_point');
  });

  test('结构定界：findUnit 返回最小范围，不吞外层闭花括号', () => {
    const profile = boundaryProfileFor('c')!;
    const inline = 'int main() { int x = 1; }';
    assert.deepEqual(
      findUnit(inline, { path: 'a.c', line: 1, column: 18 }, profile),
      { path: 'a.c', line: 1, column: 14, endLine: 1, endColumn: 24 },
    );

    const multiLine = ['int x = foo(', '  a,', '  b', ');', ''].join('\n');
    assert.deepEqual(
      findUnit(multiLine, { path: 'a.c', line: 2, column: 3 }, profile),
      { path: 'a.c', line: 1, column: 1, endLine: 4, endColumn: 3 },
    );
  });

  test('结构定界：findBlocks 返回块链，findNextLine 返回下一单元范围', () => {
    const profile = boundaryProfileFor('c')!;
    const documentText = [
      'class A {',
      '  int field;',
      '  void m() {',
      '    if (x) {',
      '      int local;',
      '    }',
      '  }',
      '};',
    ].join('\n');
    const frames = findBlocks(
      documentText,
      { path: 'a.c', line: 5, column: 7 },
      profile,
    );
    assert.deepEqual(frames.map((frame) => frame.open), [
      { line: 1, column: 9 },
      { line: 3, column: 12 },
      { line: 4, column: 12 },
    ]);

    const next = findNextLine(
      'int x = 1;\nint y = 2;',
      { path: 'a.c', line: 1, column: 1 },
      profile,
    );
    assert.deepEqual(next, {
      path: 'a.c',
      line: 2,
      column: 1,
      endLine: 2,
      endColumn: 11,
    });
  });

  test('结构定界：清理本行注释，字符串里的注释样式不参与', () => {
    const profile = boundaryProfileFor('c')!;
    const documentText = [
      '/* start',
      'middle',
      'end */ int x = 1; // tail',
      'const s = "//not comment";',
    ].join('\n');

    const middle = stripLineComments(
      documentText,
      { path: 'a.c', line: 2, column: 1 },
      profile,
    );
    assert.equal(middle?.text, '');
    assert.equal(middle?.range.line, 2);

    const codeLine = stripLineComments(
      documentText,
      { path: 'a.c', line: 3, column: 1 },
      profile,
    );
    assert.equal(codeLine?.text, '       int x = 1;');

    const stringLine = stripLineComments(
      documentText,
      { path: 'a.c', line: 4, column: 1 },
      profile,
    );
    assert.equal(stringLine?.text, 'const s = "//not comment";');
  });

  test('结构定界：嵌套块注释深度与注释清理', () => {
    const base = boundaryProfileFor('c')!;
    const nested = {
      lexical: { ...base.lexical, blockCommentNesting: 'nested' as const },
    };
    const documentText = [
      '/* outer',
      '  /* inner */',
      '  still outer',
      '*/',
      'int y = 2;',
    ].join('\n');

    const inside = stripLineComments(
      documentText,
      { path: 'a.c', line: 3, column: 1 },
      nested,
    );
    assert.equal(inside?.text, '');
    assert.equal(findUnit(documentText, { path: 'a.c', line: 5, column: 3 }, nested)?.line, 5);
  });

  test('结构定界：ASI 与换行布局的单元边界', () => {
    const base = boundaryProfileFor('c')!;
    const asi = {
      lexical: {
        ...base.lexical,
        newline: 'significant' as const,
        semicolonInsertion: 'asi' as const,
      },
    };
    const text = ['const x = 1', 'const y = 2'].join('\n');
    assert.deepEqual(
      findUnit(text, { path: 'a.ts', line: 2, column: 7 }, asi),
      { path: 'a.ts', line: 2, column: 1, endLine: 2, endColumn: 12 },
    );

    const call = ['foo', '(bar)'].join('\n');
    assert.deepEqual(
      findUnit(call, { path: 'a.ts', line: 2, column: 2 }, asi),
      { path: 'a.ts', line: 1, column: 1, endLine: 2, endColumn: 6 },
    );

    const go = {
      lexical: {
        ...base.lexical,
        newline: 'significant' as const,
        semicolonInsertion: 'go' as const,
      },
    };
    const loop = ['x++', 'y = 2'].join('\n');
    assert.equal(findUnit(loop, { path: 'a.go', line: 2, column: 1 }, go)?.line, 2);
    const continued = ['x = 1 +', 'y = 2'].join('\n');
    assert.equal(
      findUnit(continued, { path: 'a.go', line: 2, column: 1 }, go)?.line,
      1,
    );
  });

  test('结构定界：Python 式缩进块与换行语句', () => {
    const base = boundaryProfileFor('c')!;
    const python = {
      lexical: {
        ...base.lexical,
        blockStyle: 'indent' as const,
        indentation: 'python' as const,
        newline: 'significant' as const,
        semicolonInsertion: 'none' as const,
      },
    };
    const documentText = [
      'def f():',
      '    x = 1',
      '    if x:',
      '        y = 2',
      '    z = 3',
    ].join('\n');

    assert.equal(
      findUnit(documentText, { path: 'a.py', line: 1, column: 1 }, python)?.endLine,
      5,
    );
    assert.deepEqual(
      findBlocks(documentText, { path: 'a.py', line: 4, column: 9 }, python).map(
        (block) => block.open.line,
      ),
      [1, 3],
    );
  });

  test('语句输出：完整语句、去注释文本和原文对齐', () => {
    const profile = boundaryProfileFor('c')!;
    const source = [
      'int x = foo(',
      '  1, // note',
      '  2',
      ');',
    ].join('\n');
    const unit = readUnit(source, { path: 'a.c', line: 2, column: 3 }, profile);
    assert.ok(unit);
    assert.equal(unit.range.line, 1);
    assert.equal(unit.range.endLine, 4);
    assert.equal(unit.text.length, unit.source.length);
    assert.ok(unit.source.includes('// note'));
    assert.ok(!unit.text.includes('// note'));
    assert.equal(unit.removed.length, 1);

    const stringSource = 'const char *s = "//not /* comment */";';
    const stringUnit = readUnit(
      stringSource,
      { path: 'a.c', line: 1, column: 1 },
      profile,
    );
    assert.ok(stringUnit);
    assert.equal(stringUnit.text, stringUnit.source);
    assert.equal(stringUnit.removed.length, 0);
  });

  test('语句 tokenizer：多行语句位置、去注释和关键字', () => {
    const profile = boundaryProfileFor('c')!;
    const unit = readUnit(
      ['int x = foo(', '  1, // note', '  2', ');'].join('\n'),
      { path: 'a.c', line: 2, column: 3 },
      profile,
    );
    assert.ok(unit);
    const tokens = tokenizeUnit(unit);
    assert.equal(tokens[0]?.kind, 'keyword');
    assert.equal(tokens[0]?.value, 'int');
    assert.equal(tokens.some((token) => token.kind === 'comment'), false);

    const one = tokens.find((token) => token.value === '1');
    assert.ok(one);
    assert.deepEqual(one.range, {
      path: 'a.c',
      line: 2,
      column: 3,
      endLine: 2,
      endColumn: 4,
    });
  });

  test('语句 tokenizer：ASI 语言输出换行 token', () => {
    const profile = boundaryProfileFor('typescript')!;
    const unit = readUnit(
      ['const x = foo(', '  1', ');'].join('\n'),
      { path: 'a.ts', line: 2, column: 3 },
      profile,
    );
    assert.ok(unit);
    const tokens = tokenizeUnit(unit);
    assert.equal(
      tokens.filter((token) => token.kind === 'newline').length,
      2,
    );
  });

  test('语句 tokenizer：软关键字仍为 identifier', () => {
    const profile = boundaryProfileFor('typescript')!;
    const unit = readUnit(
      'const as = 1;',
      { path: 'a.ts', line: 1, column: 7 },
      profile,
    );
    assert.ok(unit);
    const tokens = tokenizeUnit(unit);
    assert.equal(tokens[0]?.kind, 'keyword');
    assert.equal(tokens[1]?.kind, 'identifier');
    assert.equal(tokens[1]?.value, 'as');
  });

  test('语句 tokenizer：Python 布局 token', () => {
    const base = boundaryProfileFor('c')!;
    const python = {
      lexical: {
        ...base.lexical,
        keywords: [...(base.lexical.keywords ?? []), 'def'],
        blockStyle: 'indent' as const,
        indentation: 'python' as const,
        newline: 'significant' as const,
        semicolonInsertion: 'none' as const,
      },
    };
    const unit = readUnit(
      ['def f():', '    x = 1', '    if x:', '        y = 2', '    z = 3'].join('\n'),
      { path: 'a.py', line: 1, column: 1 },
      python,
    );
    assert.ok(unit);
    const tokens = tokenizeUnit(unit);
    assert.ok(tokens.some((token) => token.kind === 'indent'));
    assert.ok(tokens.some((token) => token.kind === 'dedent'));
    assert.ok(tokens.some((token) => token.kind === 'newline'));
    assert.equal(
      tokens.find((token) => token.value === 'y')?.range.line,
      4,
    );
  });

  test('语句 tokenizer：Go 分号插入', () => {
    const base = boundaryProfileFor('c')!;
    const go = {
      lexical: {
        ...base.lexical,
        newline: 'significant' as const,
        semicolonInsertion: 'go' as const,
      },
    };
    const unit = readUnit(
      ['func f() {', '    x++', '}'].join('\n'),
      { path: 'a.go', line: 1, column: 1 },
      go,
    );
    assert.ok(unit);
    const tokens = tokenizeUnit(unit);
    assert.ok(tokens.some((token) => token.value === ';'));
    assert.equal(tokens.some((token) => token.kind === 'newline'), false);
  });

  test('行级 tokenizer：范围带文档位置', () => {
    const profile = boundaryProfileFor('c')!;
    const tokens = tokenizeLine('int x', profile.lexical, {
      path: 'a.c',
      line: 3,
      column: 5,
    });
    assert.deepEqual(tokens[0]?.range, {
      path: 'a.c',
      line: 3,
      column: 5,
      endLine: 3,
      endColumn: 8,
    });
  });

  test('C 预处理：#include / #define', () => {
    const includeTree = buildNodeTree(lex('#include <stdio.h>'));
    assert.equal(isCPreprocessorLine(includeTree.children), true);
    const includeRefs: Parameters<typeof createRefSink>[0] = [];
    analyzeCPreprocessor(includeTree.children, createRefSink(includeRefs));
    assert.ok(includeRefs.some((ref) => ref.name === 'stdio.h' && ref.refType === 'import'));

    const defineTree = buildNodeTree(lex('#define MAX 100'));
    const defineRefs: Parameters<typeof createRefSink>[0] = [];
    analyzeCPreprocessor(defineTree.children, createRefSink(defineRefs));
    assert.ok(defineRefs.some((ref) => ref.name === 'MAX' && ref.kind === 'macro'));
  });

  test('pending 表：填一个删一个、pop、判空', () => {
    const tree = buildNodeTree(lex('f(x, y)'));
    const nodes: TokenNode[] = [];
    const walk = (list: typeof tree.children): void => {
      for (const node of list) {
        if (node.kind === 'token' && node.token.kind === 'identifier') {
          nodes.push(node);
        }
        if (node.kind === 'group') {
          walk(node.children);
        }
      }
    };
    walk(tree.children);

    const table = createPendingTable();
    addPending(table, nodes[0]!);
    addPending(table, nodes[1]!);
    assert.equal(pendingSize(table), 2);
    assert.equal(pendingEmpty(table), false);

    assert.equal(fillPending(table, nodes[0]!.id), true);
    assert.equal(pendingSize(table), 1);
    assert.equal(takePending(table)?.node.id, nodes[1]!.id);
    assert.equal(pendingEmpty(table), true);
    assert.equal(takePending(table), undefined);
  });

  test('文法组合子：choice/reference/sequence/group/repeat/expression', () => {
    const grammar: GrammarDefinition = {
      rules: {
        start: {
          kind: 'choice',
          alternatives: [
            { kind: 'reference', rule: 'call' },
            { kind: 'token', tokenKind: 'keyword' },
          ],
        },
        call: {
          kind: 'sequence',
          parts: [
            { kind: 'token', tokenKind: 'identifier', capture: 'callee' },
            {
              kind: 'group',
              open: '(',
              children: {
                kind: 'repeat',
                min: 0,
                pattern: { kind: 'expression' },
              },
            },
          ],
        },
      },
    };

    const result = parseGrammar(grammar, 'start', nodes('foo(bar)'), { detail: 0 });
    assert.ok(result);
    if (!result) {
      return;
    }
    assert.equal(result.value.rule, 'start');
    const call = result.value.children[0];
    assert.equal(call?.rule, 'call');
    assert.equal(call?.children[0]?.value, 'foo');
    const group = call?.children[1];
    assert.equal(group?.kind, 'group');
    assert.equal(group?.children[0]?.kind, 'expression');
    assert.equal(group?.children[0]?.opaque, true);
  });

  test('文法组合子：detail 不展开时 expression 只 opaque 消费', () => {
    const grammar: GrammarDefinition = {
      rules: {
        start: {
          kind: 'sequence',
          parts: [
            { kind: 'token', tokenKind: 'identifier', capture: 'callee' },
            { kind: 'group', open: '(', children: { kind: 'expression' } },
          ],
        },
      },
    };

    let calls = 0;
    const parsed = parseGrammar(grammar, 'start', nodes('foo(bar)'), {
      detail: 1,
      parseExpression: () => {
        calls += 1;
        return {
          value: {
            id: 'e1',
            kind: 'expression',
            start: 0,
            end: 1,
            children: [],
            value: 'bar',
          },
          next: 1,
        };
      },
    });
    assert.equal(parsed?.value.rule, 'start');
    assert.equal(calls, 1);

    calls = 0;
    const opaque = parseGrammar(grammar, 'start', nodes('foo(bar)'), {
      detail: 0,
      parseExpression: () => {
        calls += 1;
        return null;
      },
    });
    assert.equal(opaque?.value.rule, 'start');
    assert.equal(calls, 0);
  });

  test('文法组合子：repeat 支持连续 token', () => {
    const grammar: GrammarDefinition = {
      rules: {
        start: {
          kind: 'repeat',
          min: 1,
          max: 3,
          pattern: { kind: 'token', tokenKind: 'identifier' },
        },
      },
    };
    const parsed = parseGrammar(grammar, 'start', nodes('a b c'), { detail: 0 });
    assert.equal(parsed?.value.children.length, 3);
  });

  test('Pratt：TS 操作符优先级右结合', () => {
    const result = parseTypeScriptExpression(nodes('a + b * c'), 0, 1);
    assert.ok(result);
    if (!result) {
      return;
    }
    assert.equal(result.value.kind, 'binary');
    assert.equal(result.value.value, '+');
    assert.equal(result.value.children[1]?.value, '*');
  });

  test('Pratt：成员 / 调用 / 参数链', () => {
    const result = parseTypeScriptExpression(nodes('foo(a, b).getValue()'), 0, 1);
    assert.ok(result);
    if (!result) {
      return;
    }
    assert.equal(result.value.kind, 'call');
    assert.equal(result.value.children[0]?.kind, 'member');
    assert.equal(result.value.children[0]?.value, 'getValue');
    const firstCall = result.value.children[0]?.children[0];
    assert.equal(firstCall?.kind, 'call');
    assert.equal(firstCall?.children.length, 3);
  });

  test('Pratt：可选调用 / 构造 / 三元', () => {
    const optional = parseTypeScriptExpression(nodes('a?.()'), 0, 1);
    assert.equal(optional?.value.kind, 'call');
    assert.equal(optional?.value.operator, '?.');

    const constructed = parseTypeScriptExpression(nodes('new Vector2(2, 2)'), 0, 1);
    assert.ok(constructed);
    assert.equal(constructed?.value.kind, 'unary');

    const ternary = parseTypeScriptExpression(nodes('a ? b : c'), 0, 1);
    assert.ok(ternary);
    assert.equal(ternary?.value.kind, 'conditional');
    assert.equal(ternary?.value.children.length, 3);
  });

  test('Pratt：作为 ExpressionPattern 的回调接入文法', () => {
    const grammar: GrammarDefinition = {
      rules: {
        start: { kind: 'expression' },
      },
    };
    const parsed = parseGrammar(grammar, 'start', nodes('a + b * c'), {
      detail: 1,
      parseExpression: typeScriptExpressionPattern,
    });
    assert.equal(parsed?.value.children[0]?.kind, 'binary');
  });

  test('统一 ParseContext：表达式可回调已编译的语法规则', () => {
    const grammar: GrammarDefinition = {
      rules: {
        start: { kind: 'expression' },
        inner: { kind: 'token', tokenKind: 'identifier' },
      },
    };
    const parsed = parseGrammar(grammar, 'start', nodes('foo'), {
      detail: 1,
      parseExpression: (input, index, _minBp, context) =>
        context.parseRule?.('inner', input, index, context) ?? null,
    });
    assert.equal(parsed?.value.children[0]?.rule, 'inner');
    assert.equal(parsed?.value.children[0]?.children[0]?.value, 'foo');
  });

  test('Pratt：泛型调用 f<T>(x) 与嵌套 >>', () => {
    const generic = parseTypeScriptExpression(nodes('f<T>(x)'), 0, 1);
    assert.equal(generic?.value.kind, 'call');
    assert.equal(generic?.value.children[0]?.value, 'f');
    assert.equal(
      Array.isArray(generic?.value.meta?.typeArguments)
        ? (generic?.value.meta?.typeArguments as unknown[]).length
        : 0,
      1,
    );

    const nested = parseTypeScriptExpression(nodes('f<A<B>>(x)'), 0, 1);
    assert.equal(nested?.value.kind, 'call');
    assert.ok(nested?.value.meta?.typeArguments);
  });

  test('Pratt：普通比较仍回退为二元运算', () => {
    const comparison = parseTypeScriptExpression(nodes('a < b > c'), 0, 1);
    assert.equal(comparison?.value.kind, 'binary');
    assert.equal(comparison?.value.value, '>');

    const as = parseTypeScriptExpression(nodes('value as Foo<Bar>'), 0, 1);
    assert.equal(as?.value.kind, 'binary');
    assert.equal(as?.value.value, 'as');
  });

  test('语义事实合并：unknown 声明可被补全，已知声明不被覆盖', () => {
    const refs = [
      {
        name: 'foo',
        kind: 'unknown' as const,
        refType: 'declaration' as const,
        start: 0,
        end: 3,
        source: 'syntax' as const,
        confidence: CONFIDENCE.structure,
      },
    ];
    const merged = mergeSemanticFacts(refs, [
      {
        name: 'foo',
        kind: 'function',
        start: 0,
        end: 3,
        confidence: 1,
        source: 'semantic',
      },
    ]);
    assert.equal(merged[0]?.kind, 'function');
    assert.equal(merged[0]?.refType, 'declaration');

    const known = mergeSemanticFacts(
      [{ name: 'X', kind: 'constant', refType: 'declaration', start: 0, end: 1, source: 'syntax', confidence: 0.6 }],
      [{ name: 'X', kind: 'variable', start: 0, end: 1, confidence: 1, source: 'semantic' }],
    );
    assert.equal(known[0]?.kind, 'constant');
  });

  test('同位置同 refType 取最高置信度，不同 refType 并存', () => {
    const refs = [
      { name: 'x', kind: 'unknown' as const, refType: 'argument' as const, start: 0, end: 1, source: 'syntax' as const, confidence: 0.9 },
      { name: 'x', kind: 'unknown' as const, refType: 'operand' as const, start: 0, end: 1, source: 'syntax' as const, confidence: 0.6 },
      { name: 'x', kind: 'unknown' as const, refType: 'argument' as const, start: 0, end: 1, source: 'syntax' as const, confidence: 0.6 },
    ];
    const merged = mergeRefsByConfidence(refs);
    assert.equal(merged.length, 2);
    assert.equal(merged.find((ref) => ref.refType === 'argument')?.confidence, 0.9);
    assert.equal(merged.find((ref) => ref.refType === 'operand')?.confidence, 0.6);
  });
});
