import * as assert from 'node:assert/strict';
import { CONFIDENCE } from '../ncnote/code/confidence';
import { analyzeLine, analyzeLineWithMeta, supportsLanguage } from '../ncnote/code/engine';
import { classifyLocally } from '../ncnote/code/local';
import { mergeRefsByConfidence, mergeSemanticFacts } from '../ncnote/code/merge';
import { buildNodeTree } from '../ncnote/code/nodes';
import { analyzeNodes } from '../ncnote/code/ruleEngine';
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
});
