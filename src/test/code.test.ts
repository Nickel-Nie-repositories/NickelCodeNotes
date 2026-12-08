// 框架阶段：kinds / tokenizer / TS adapter
import * as assert from 'node:assert/strict';
import { analyzeLine, analyzeLineWithMeta, resolveUnit } from '../ncnote/code/engine';
import { SYMBOL_KINDS, REF_KINDS } from '../ncnote/code/kinds';

suite('code 分析框架', () => {
  test('全局类型表包含基本词', () => {
    assert.ok(SYMBOL_KINDS.includes('function'));
    assert.ok(SYMBOL_KINDS.includes('typeAlias'));
    assert.ok(REF_KINDS.includes('call'));
    assert.ok(REF_KINDS.includes('declaration'));
  });

  test('TS：变量声明 + 调用', () => {
    const refs = analyzeLine('const x = foo(1);', 'typescript');
    assert.ok(refs.some((ref) => ref.name === 'x' && ref.refType === 'declaration' && ref.kind === 'variable'));
    assert.ok(refs.some((ref) => ref.name === 'foo' && ref.refType === 'call'));
  });

  test('TS：函数声明不误判为调用', () => {
    const refs = analyzeLine('function parseBoard(text) {', 'typescript');
    assert.ok(refs.some((ref) => ref.name === 'parseBoard' && ref.kind === 'function'));
    assert.ok(!refs.some((ref) => ref.refType === 'call'));
  });

  test('TS：type 别名为 typeAlias', () => {
    const refs = analyzeLine('type Loc = { line: number };', 'typescript');
    assert.ok(refs.some((ref) => ref.name === 'Loc' && ref.kind === 'typeAlias'));
  });

  test('注释与字符串不参与识别', () => {
    assert.equal(analyzeLine('// foo()', 'typescript').length, 0);
    const refs = analyzeLine('const s = "(foo)";', 'typescript');
    assert.equal(refs.filter((ref) => ref.refType === 'call').length, 0);
  });

  test('可以只要引用', () => {
    const refs = analyzeLine('const x = foo(1);', 'typescript', { includeDeclarations: false });
    assert.ok(refs.every((ref) => ref.refType !== 'declaration'));
  });

  test('C：函数声明 / 参数 / 不完整', () => {
    const result = analyzeLineWithMeta('int main(int argc, char **argv) {', 'c');
    assert.ok(result.refs.some((ref) => ref.name === 'main' && ref.kind === 'function'));
    assert.ok(result.refs.some((ref) => ref.name === 'argc' && ref.kind === 'variable'));
    assert.equal(result.incomplete, true);
  });

  test('C：调用 / struct / typedef / 宏', () => {
    assert.ok(analyzeLine('foo(1);', 'c').some((ref) => ref.name === 'foo' && ref.refType === 'call'));
    assert.ok(analyzeLine('struct Point { int x; };', 'c').some((ref) => ref.name === 'Point' && ref.kind === 'struct'));
    assert.ok(analyzeLine('typedef struct Node Node;', 'c').some((ref) => ref.name === 'Node' && ref.kind === 'typeAlias'));
    assert.ok(analyzeLine('#define MAX 100', 'c').some((ref) => ref.name === 'MAX' && ref.kind === 'macro'));
  });

  test('未注册语言返回空', () => {
    assert.deepEqual(analyzeLine('foo()', 'python'), []);
  });

  test('不完整的行仍然能分析', () => {
    const fn = analyzeLineWithMeta('function foo(a) {', 'typescript');
    assert.ok(fn.refs.some((ref) => ref.name === 'foo' && ref.refType === 'declaration'));
    assert.equal(fn.incomplete, true);
    const ifLine = analyzeLineWithMeta('if (a > 0) {', 'typescript');
    assert.equal(ifLine.incomplete, true);
  });

  test('找闭合：多行调用与未闭合', () => {
    const text = [
      'const x = foo(',
      '  bar(1),',
      '  baz(2),',
      ');',
      'const y = 1;',
    ].join('\n');
    const unit = resolveUnit(text, 0, 'typescript');
    assert.ok(unit);
    assert.equal(unit.endLine, 3);
    assert.equal(unit.incomplete, false);

    const bad = resolveUnit('foo(\n  bar,\n  baz,', 0, 'typescript');
    assert.ok(bad);
    assert.equal(bad.incomplete, true);
  });
});
