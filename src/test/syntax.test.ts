import * as assert from 'node:assert/strict';
import { buildNodeTree } from '../ncnote/code/nodes';
import type { Node, TokenNode } from '../ncnote/code/nodes';
import { parseGrammar } from '../ncnote/code/ruleEngine';
import type { GrammarDefinition, GrammarParseResult, GrammarAstNode } from '../ncnote/code/ruleEngine';
import { createNodeView, splitTokenRuns, viewNext, viewStart } from '../ncnote/code/syntax/nodeView';
import { tokenizeLine } from '../ncnote/code/tokenize';

const nodes = (line: string): Node[] => buildNodeTree(tokenizeLine(line)).children;

const token = (line: string, value: string): TokenNode => {
  const found = nodes(line).find(
    (node): node is TokenNode => node.kind === 'token' && node.token.value === value,
  );
  assert.ok(found, `找不到 token ${value}`);
  return found;
};

suite('syntax 契约', () => {
  test('节点视图拆分 >> 并保留原序列下标和 span', () => {
    const source = nodes('A<B<C>>(x)');
    const splitIndex = source.findIndex(
      (node) => node.kind === 'token' && node.token.value === '>>',
    );
    assert.ok(splitIndex >= 0);

    const view = createNodeView(source, (node) => splitTokenRuns(node, '>'));
    assert.equal(view.originalLength, source.length);
    assert.equal(view.nodes.length, source.length + 1);

    const firstPiece = viewStart(view, splitIndex);
    const secondPiece = firstPiece + 1;
    assert.equal(view.origin[firstPiece], splitIndex);
    assert.equal(view.origin[secondPiece], splitIndex);
    assert.equal(view.origin[secondPiece + 1], splitIndex + 1);

    const first = view.nodes[firstPiece];
    const second = view.nodes[secondPiece];
    assert.equal(first?.kind === 'token' ? first.token.value : '', '>');
    assert.equal(second?.kind === 'token' ? second.token.value : '', '>');
    assert.equal(first?.start, 5);
    assert.equal(first?.end, 6);
    assert.equal(second?.start, 6);
    assert.equal(second?.end, 7);

    // 停在拆分 token 中间时，原序列里这个 token 视为尚未消费
    assert.equal(viewNext(view, firstPiece), splitIndex);
    assert.equal(viewNext(view, secondPiece + 1), splitIndex + 1);
    // 视图末尾回到原序列长度
    assert.equal(viewNext(view, view.nodes.length), source.length);
  });

  test('只拆分完全由 unit 组成的 token', () => {
    const gt = token('A<B<C>>', '>>');
    const pieces = splitTokenRuns(gt, '>');
    assert.equal(pieces?.length, 2);

    assert.equal(splitTokenRuns(token('a >= b', '>='), '>'), null);
    assert.equal(splitTokenRuns(token('a >>= b', '>>='), '>'), null);
    assert.equal(splitTokenRuns(token('a > b', '>'), '>'), null);

    const view = createNodeView(nodes('a > b'), (node) => splitTokenRuns(node, '>'));
    assert.equal(view.nodes.length, 3);
  });

  test('文法 capture 写入 fields，规则节点携带字段', () => {
    const grammar: GrammarDefinition = {
      rules: {
        call: {
          kind: 'sequence',
          parts: [
            { kind: 'token', tokenKind: 'identifier', capture: 'callee' },
            {
              kind: 'group',
              open: '(',
              children: { kind: 'expression', mode: 'opaque' },
            },
          ],
        },
      },
    };
    const result = parseGrammar(grammar, 'call', nodes('foo(bar)'));
    assert.ok(result);
    if (!result) {
      return;
    }
    assert.equal(result.value.rule, 'call');
    const callee = result.value.fields?.callee;
    assert.ok(callee && !Array.isArray(callee));
    assert.equal(callee?.kind, 'token');
    assert.equal(callee?.value, 'foo');
  });

  test('同一次 parse 内按 rule@index 复用结果', () => {
    let calls = 0;
    const grammar: GrammarDefinition = {
      rules: {
        start: {
          kind: 'choice',
          alternatives: [
            {
              kind: 'sequence',
              parts: [
                { kind: 'reference', rule: 'probe' },
                { kind: 'token', value: '!' },
              ],
            },
            {
              kind: 'sequence',
              parts: [
                { kind: 'reference', rule: 'probe' },
                { kind: 'token', value: '+' },
              ],
            },
          ],
        },
        probe: { kind: 'expression', minDetail: 0 },
      },
    };

    const parsed: GrammarParseResult<GrammarAstNode> | null = parseGrammar(
      grammar,
      'start',
      nodes('a + b'),
      {
        detail: 1,
        parseExpression: (_nodes, index) => {
          const first = _nodes[index];
          if (!first) {
            return null;
          }
          calls += 1;
          return {
            value: {
              id: 'probe-expression',
              kind: 'expression',
              start: first.start,
              end: first.end,
              children: [],
              value: 'a',
            },
            next: index + 1,
          };
        },
      },
    );

    assert.ok(parsed);
    assert.equal(calls, 1);
  });
});
