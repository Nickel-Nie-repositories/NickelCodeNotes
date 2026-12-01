import * as assert from 'node:assert/strict';
import {
  DEFAULT_NOTE_WIDTH,
  FORMAT_VERSION,
  MAX_ZOOM,
  MIN_ZOOM,
  emptyBoard,
  parseBoard,
  serializeBoard,
} from '../ncnote/format';
import { sampleBoard } from '../ncnote/sample';

suite('parseBoard', () => {
  test('空文本视为空板', () => {
    const result = parseBoard('   \n  ');
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.board.notes.length, 0);
    assert.equal(result.board.version, FORMAT_VERSION);
    assert.deepEqual(result.board.camera, { x: 0, y: 0, zoom: 1 });
    assert.equal(result.warnings.length, 0);
  });

  test('解析合法文件', () => {
    const text = JSON.stringify({
      version: 1,
      camera: { x: 10, y: 20, zoom: 2 },
      notes: [{ id: 'n1', x: 5, y: 6, w: 300, color: 'blue', text: '你好' }],
    });

    const result = parseBoard(text);
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.board.camera, { x: 10, y: 20, zoom: 2 });
    assert.equal(result.board.notes.length, 1);
    assert.equal(result.board.notes[0].text, '你好');
    assert.equal(result.board.notes[0].color, 'blue');
  });

  test('缺省的字段被补全', () => {
    const result = parseBoard(JSON.stringify({ notes: [{ x: 1, y: 2, text: '缺字段' }] }));
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    const note = result.board.notes[0];
    assert.equal(note.w, DEFAULT_NOTE_WIDTH);
    assert.equal(note.color, 'yellow');
    assert.equal(typeof note.id, 'string');
    assert.ok(note.id.length > 0);
  });

  test('坏 JSON 返回错误而不是抛异常', () => {
    const result = parseBoard('{ "notes": [');
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.ok(result.error.includes('JSON'));
  });

  test('顶层不是对象时报错', () => {
    assert.equal(parseBoard('[1, 2, 3]').ok, false);
  });

  test('notes 不是数组时报错', () => {
    assert.equal(parseBoard('{ "notes": 42 }').ok, false);
  });

  test('坐标无效的便签被跳过并产生警告', () => {
    const result = parseBoard(
      JSON.stringify({
        notes: [
          { x: 1, y: 2, text: '正常' },
          { text: '没有坐标' },
          { x: 'a', y: 2, text: '坐标类型错' },
        ],
      }),
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.board.notes.length, 1);
    assert.equal(result.board.notes[0].text, '正常');
    assert.equal(result.warnings.length, 2);
  });

  test('zoom 被夹紧到合法区间', () => {
    const tooBig = parseBoard('{ "camera": { "zoom": 999 } }');
    assert.equal(tooBig.ok, true);
    if (!tooBig.ok) {
      return;
    }
    assert.equal(tooBig.board.camera.zoom, MAX_ZOOM);

    const tooSmall = parseBoard('{ "camera": { "zoom": 0.0001 } }');
    assert.equal(tooSmall.ok, true);
    if (!tooSmall.ok) {
      return;
    }
    assert.equal(tooSmall.board.camera.zoom, MIN_ZOOM);
  });

  test('未知颜色回退为 yellow', () => {
    const result = parseBoard(JSON.stringify({ notes: [{ x: 0, y: 0, text: 'x', color: 'chartreuse' }] }));
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.board.notes[0].color, 'yellow');
  });

  test('序列化后再解析能还原', () => {
    const board = sampleBoard();
    const result = parseBoard(serializeBoard(board));
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.board, board);
    assert.equal(result.warnings.length, 0);
  });

  test('标题会被解析，缺失时为空字符串', () => {
    const withTitle = parseBoard(JSON.stringify({ title: '我的笔记页', notes: [] }));
    assert.equal(withTitle.ok, true);
    if (!withTitle.ok) {
      return;
    }
    assert.equal(withTitle.board.title, '我的笔记页');

    const withoutTitle = parseBoard('{ "notes": [] }');
    assert.equal(withoutTitle.ok, true);
    if (!withoutTitle.ok) {
      return;
    }
    assert.equal(withoutTitle.board.title, '');
    assert.equal(withoutTitle.board.description, '');
  });

  test('简介会被解析并随标题一起往返', () => {
    const text = JSON.stringify({ title: 'T', description: '一段简介', notes: [] });
    const parsed = parseBoard(text);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) {
      return;
    }
    assert.equal(parsed.board.description, '一段简介');

    const round = parseBoard(serializeBoard(parsed.board));
    assert.equal(round.ok, true);
    if (!round.ok) {
      return;
    }
    assert.deepEqual(round.board, parsed.board);
  });

  test('空标题与空简介不写进序列化结果', () => {
    const text = serializeBoard(emptyBoard());
    assert.equal(text.includes('title'), false);
    assert.equal(text.includes('description'), false);
  });

  test('emptyBoard 是合法的空板', () => {
    const board = emptyBoard();
    assert.deepEqual(board.notes, []);
    assert.deepEqual(board.ropes, []);
    assert.equal(parseBoard(serializeBoard(board)).ok, true);
  });

  test('绳子会被解析，缺省样式与粗细回退到默认值', () => {
    const result = parseBoard(
      JSON.stringify({
        notes: [{ id: 'n1', x: 0, y: 0 }],
        pins: [{ id: 'p1', x: 10, y: 20 }],
        ropes: [{ id: 'r1', from: { kind: 'note', id: 'n1' }, to: { kind: 'pin', id: 'p1' } }],
      }),
    );

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.board.ropes.length, 1);
    const rope = result.board.ropes[0];
    assert.deepEqual(rope.from, { kind: 'note', id: 'n1' });
    assert.deepEqual(rope.to, { kind: 'pin', id: 'p1' });
    assert.equal(rope.style, 'braid');
    assert.equal(rope.width, 5);
    assert.match(rope.color, /^#[0-9a-f]{6}$/i);
  });

  test('绳子端点不合法会被跳过并警告', () => {
    const result = parseBoard(
      JSON.stringify({
        ropes: [{ from: { kind: 'point', id: 'a' }, to: { kind: 'pin', id: 'b' } }],
      }),
    );

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.board.ropes.length, 0);
    assert.ok(result.warnings.length > 0);
  });

  test('绳子之外的顶层字段缺省为空数组', () => {
    const result = parseBoard('{ "notes": [] }');
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.board.pins, []);
    assert.deepEqual(result.board.ropes, []);
  });
});
