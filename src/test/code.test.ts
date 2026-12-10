import * as assert from 'node:assert/strict';
import { CONFIDENCE } from '../ncnote/code/confidence';
import { buildFeatureActions, featuresForSymbolKind } from '../ncnote/code/features';
import { analyzeLine, analyzeLineWithMeta, supportsLanguage } from '../ncnote/code/engine';
import { C_FEATURES } from '../ncnote/code/languages/c.features';
import { CPP_FEATURES } from '../ncnote/code/languages/cpp.features';
import { buildLanguageFeatureActions, runLanguageFeature } from '../ncnote/code/languages';
import { placeRelative } from '../ncnote/placement';
import { analyzeCDeclaration, isCDeclarationStart } from '../ncnote/code/languages/c.declaration';
import { analyzeCPreprocessor, isCPreprocessorLine } from '../ncnote/code/languages/c.preprocessor';
import { classifyLocally } from '../ncnote/code/local';
import { mergeRefsByConfidence, mergeSemanticFacts } from '../ncnote/code/merge';
import { buildNodeTree } from '../ncnote/code/nodes';
import type { TokenNode } from '../ncnote/code/nodes';
import { addPending, createPendingTable, fillPending, pendingEmpty, pendingSize, takePending } from '../ncnote/code/pending';
import { createRefSink } from '../ncnote/code/refs';
import { analyzeNodes } from '../ncnote/code/ruleEngine';
import { findEnclosingScopes, hasFunctionScope } from '../ncnote/code/scope';
import { REF_KINDS, SYMBOL_KINDS } from '../ncnote/code/kinds';
import { tokenizeLine } from '../ncnote/code/tokenize';
import type { LanguageLineContext } from '../ncnote/code/types';

const lex = (line: string): ReturnType<typeof tokenizeLine> =>
  tokenizeLine(line, {
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '"', close: '"' }],
    keywords: ['typedef', 'struct', 'int', 'function', 'return', 'const', 'void'],
  });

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

  test('功能表：函数/变量 × 符号生成右键动作', () => {
    const actions = buildLanguageFeatureActions('c', [
      { name: 'f', kind: 'function', refType: 'call' },
      { name: 'a', kind: 'variable', refType: 'argument' },
      { name: 'b', kind: 'variable', refType: 'argument' },
    ]);
    const labels = actions.map((action) => action.label);
    assert.ok(labels.includes('展开函数 f 引用'), JSON.stringify(labels));
    assert.ok(labels.includes('展开函数 f 内部引用'), JSON.stringify(labels));
    assert.ok(labels.includes('追溯变量 a') && labels.includes('跟踪变量 a'), JSON.stringify(labels));
    assert.ok(labels.includes('追溯变量 b') && labels.includes('跟踪变量 b'), JSON.stringify(labels));
    assert.ok(labels.includes('展开下一步骤'), JSON.stringify(labels));
    assert.equal(labels.includes('展开变量 a 引用'), false, JSON.stringify(labels));
    assert.equal(C_FEATURES.length, 5);
    assert.equal(
      actions.find((action) => action.featureId === 'c.references.expand')?.featureLabel,
      '展开引用',
    );
  });

  test('功能表：unknown kind 按 refType 兜底', () => {
    const actions = buildFeatureActions(C_FEATURES, [
      { name: 'f', kind: 'unknown', refType: 'call' },
    ]);
    assert.ok(actions.some((action) => action.label === '展开函数 f 引用'), JSON.stringify(actions));
  });

  test('功能表：C++ 方法有对应功能', () => {
    assert.ok(featuresForSymbolKind(CPP_FEATURES, 'method').some((feature) => feature.id === 'cpp.references.expand'));
    assert.ok(featuresForSymbolKind(CPP_FEATURES, 'method').some((feature) => feature.id === 'cpp.references.internal'));
    assert.ok(featuresForSymbolKind(C_FEATURES, 'variable').some((feature) => feature.id === 'c.variable.tracePrevious'));
  });

  test('展开下一步骤：C 语言从分号后找下一句', async () => {
    const text = 'int x = 1;\nint y = 2;\n';
    const result = await runLanguageFeature('c', 'c.statement.expandNext', undefined, {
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

  test('功能返回值：没有 handler 时返回空 CodeLocation[]', async () => {
    assert.deepEqual(
      await runLanguageFeature('c', 'c.references.expand', { name: 'f', kind: 'function' }),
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

  test('L3 规则框架产出结构记录', () => {
    const result = analyzeNodes(
      lex('foo(bar)'),
      [
        {
          id: 'call',
          match: [
            { tokenKind: 'identifier', capture: 'callee' },
            { kind: 'group', open: '(', capture: 'args' },
          ],
          onMatch: (bindings, ctx) => ctx.sink.emitCall(bindings.callee as never),
        },
      ],
      { detail: 0 },
    );
    assert.equal(result.refs.length, 1);
    assert.equal(result.refs[0]?.refType, 'call');
    assert.equal(result.refs[0]?.confidence, CONFIDENCE.structure);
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
