import * as assert from 'node:assert/strict';
import { CONFIDENCE } from '../ncnote/code/confidence';
import { analyzeLine, analyzeLineWithMeta, supportsLanguage } from '../ncnote/code/engine';
import { analyzeCDeclaration, isCDeclarationStart } from '../ncnote/code/languages/c.declaration';
import { C_LOCAL_RULES } from '../ncnote/code/languages/c.local';
import { analyzeCPreprocessor, isCPreprocessorLine } from '../ncnote/code/languages/c.preprocessor';
import { classifyLocally } from '../ncnote/code/local';
import { mergeRefsByConfidence, mergeSemanticFacts } from '../ncnote/code/merge';
import { buildNodeTree } from '../ncnote/code/nodes';
import type { TokenNode } from '../ncnote/code/nodes';
import { addPending, createPendingTable, fillPending, pendingEmpty, pendingSize, takePending } from '../ncnote/code/pending';
import { createRefSink } from '../ncnote/code/refs';
import { analyzeNodes } from '../ncnote/code/ruleEngine';
import { findEnclosingScopes, hasFunctionScope } from '../ncnote/code/scope';
import { SYMBOL_KINDS, REF_KINDS } from '../ncnote/code/kinds';
import { tokenizeLine } from '../ncnote/code/tokenize';

const lex = (line: string): ReturnType<typeof tokenizeLine> =>
  tokenizeLine(line, {
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '"', close: '"' }],
    keywords: ['typedef', 'struct', 'int', 'function', 'return'],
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

  test('语言适配器已注册，硬编码规则已清空', () => {
    assert.ok(supportsLanguage('c'));
    assert.ok(supportsLanguage('typescript'));
    assert.deepEqual(analyzeLine('const x = foo(1);', 'typescript'), []);
    assert.deepEqual(analyzeLine('typedef struct { int a; } Anon;', 'c'), []);
  });

  test('不完整判断仍保留', () => {
    assert.equal(analyzeLineWithMeta('function f(a) {', 'typescript').incomplete, true);
    assert.equal(analyzeLineWithMeta('int main( {', 'c').incomplete, true);
    assert.equal(analyzeLineWithMeta('const x = 1;', 'typescript').incomplete, false);
  });

  test('L1 平衡组树', () => {
    const tree = buildNodeTree(lex('foo(bar, baz)'));
    assert.equal(tree.children.length, 2);
    assert.equal(tree.children[1].kind, 'group');
    assert.equal(tree.incomplete, false);
    assert.equal(buildNodeTree(lex('foo( {')).incomplete, true);
  });

  test('L2 直接产出 refs，置信度 0.9', () => {
    const tree = buildNodeTree(lex('foo(bar, baz)'));
    const result = classifyLocally(tree.children, [
      { id: 'callee', when: { nextGroupOpen: '(' }, set: { refType: 'call' } },
      {
        id: 'argument',
        when: { parentGroupOpen: '(', afterCommaOrOpen: true },
        set: { refType: 'argument' },
      },
    ]);
    assert.ok(result.refs.some((ref) => ref.name === 'foo' && ref.refType === 'call'));
    assert.ok(result.refs.some((ref) => ref.name === 'bar' && ref.refType === 'argument'));
    assert.ok(result.refs.every((ref) => ref.confidence === CONFIDENCE.local));
    assert.equal(result.fullyCovered, true);
  });

  test('L2 C 规则：groupOwner + 语义条件', () => {
    const tree = buildNodeTree(lex('f(x + 1, y);'));
    const result = classifyLocally(tree.children, C_LOCAL_RULES, {
      resolveSymbol: (node) =>
        node.token.value === 'f'
          ? { kind: 'function', isDeclaration: false }
          : undefined,
    });
    assert.ok(result.refs.some((ref) => ref.name === 'f' && ref.refType === 'call'));
    assert.ok(result.refs.some((ref) => ref.name === 'x' && ref.refType === 'operand'));
    assert.ok(result.refs.some((ref) => ref.name === 'y' && ref.refType === 'argument'));
    assert.ok(!result.refs.some((ref) => ref.name === 'x' && ref.refType === 'argument'));
  });

  test('L2 C 规则：声明位置产 declaration，不产 call/argument', () => {
    const tree = buildNodeTree(lex('int f(int x);'));
    const result = classifyLocally(tree.children, C_LOCAL_RULES, {
      resolveSymbol: (node) =>
        node.token.value === 'f'
          ? { kind: 'function', isDeclaration: true }
          : undefined,
    });
    assert.ok(result.refs.some((ref) => ref.name === 'f' && ref.refType === 'declaration'));
    assert.ok(result.refs.some((ref) => ref.name === 'x' && ref.refType === 'declaration'));
    assert.ok(!result.refs.some((ref) => ref.refType === 'call'));
    assert.ok(!result.refs.some((ref) => ref.refType === 'argument'));
  });

  test('L3 C 声明解析：函数指针/多声明符/类型引用', () => {
    const tree = buildNodeTree(lex('int (*fp)(int), x;'));
    const refs: Parameters<typeof createRefSink>[0] = [];
    const sink = createRefSink(refs);
    analyzeCDeclaration(tree.children, sink);
    assert.ok(refs.some((ref) => ref.name === 'fp' && ref.kind === 'variable'));
    assert.ok(refs.some((ref) => ref.name === 'x' && ref.kind === 'variable'));
    assert.equal(isCDeclarationStart(tree.children), true);
    assert.equal(isCDeclarationStart(buildNodeTree(lex('f(x);')).children), false);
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
  });

  test('C 常量声明', () => {
    const tree = buildNodeTree(lex('const int X = 1;'));
    const refs: Parameters<typeof createRefSink>[0] = [];
    analyzeCDeclaration(tree.children, createRefSink(refs));
    assert.ok(refs.some((ref) => ref.name === 'X' && ref.kind === 'constant'));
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

  test('C 字段：scope 规则识别 struct 内字段', () => {
    const documentText = ['struct S {', '  int x;', '};'].join('\n');
    const tree = buildNodeTree(lex('  int x;'));
    const result = classifyLocally(tree.children, C_LOCAL_RULES, {
      enclosingScopes: findEnclosingScopes(documentText, 1),
    });
    assert.ok(result.refs.some((ref) => ref.name === 'x' && ref.kind === 'field'));
  });

  test('C 成员访问：access + call', () => {
    const tree = buildNodeTree(lex('obj.method();'));
    const result = classifyLocally(tree.children, C_LOCAL_RULES, {
      resolveSymbol: (node) =>
        node.token.value === 'method'
          ? { kind: 'method', isDeclaration: false }
          : undefined,
    });
    assert.ok(result.refs.some((ref) => ref.name === 'method' && ref.refType === 'access'));
    assert.ok(result.refs.some((ref) => ref.name === 'method' && ref.refType === 'call'));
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

  test('语义事实合并：kind 来自语言服务，refType 保留', () => {
    const refs = [
      {
        name: 'foo',
        kind: 'unknown' as const,
        refType: 'call' as const,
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
    assert.equal(merged[0]?.refType, 'call');
    assert.equal(merged[0]?.confidence, 1);
    assert.equal(merged[0]?.source, 'semantic');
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

  test('同 refType 高置信记录保留，kind 可从低置信记录补全', () => {
    const refs = [
      { name: 'T', kind: 'unknown' as const, refType: 'declaration' as const, start: 0, end: 1, source: 'syntax' as const, confidence: 0.9 },
      { name: 'T', kind: 'typeAlias' as const, refType: 'declaration' as const, start: 0, end: 1, source: 'syntax' as const, confidence: 0.6 },
    ];
    const merged = mergeRefsByConfidence(refs);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]?.confidence, 0.9);
    assert.equal(merged[0]?.kind, 'typeAlias');
  });
});
