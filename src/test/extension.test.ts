import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {
  APPEARANCE_GROUPS,
  DEFAULT_APPEARANCE,
  isAppearanceKey,
  noteClasses,
} from '../ncnote/appearance';

suite('扩展骨架', () => {
  test('扩展能被找到并成功激活', async () => {
    const extension = vscode.extensions.all.find(
      (candidate) => candidate.packageJSON.name === 'nickel-code-notes',
    );
    assert.ok(extension, '没有找到 nickel-code-notes 扩展');

    if (!extension.isActive) {
      await extension.activate();
    }

    assert.equal(extension.isActive, true);
  });

  test('注册了画板相关命令', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of ['nickelCodeNotes.newBoard', 'nickelCodeNotes.openAppearancePanel']) {
      assert.ok(commands.includes(id), `缺少 ${id} 命令`);
    }
  });

  test('声明了 *.ncnote 的自定义编辑器', () => {
    const extension = vscode.extensions.all.find(
      (candidate) => candidate.packageJSON.name === 'nickel-code-notes',
    );
    assert.ok(extension);

    const editors = extension.packageJSON.contributes?.customEditors ?? [];
    const board = editors.find((editor: { viewType: string }) => editor.viewType === 'nickelCodeNotes.board');
    assert.ok(board, '没有声明 nickelCodeNotes.board');
    assert.equal(board.selector[0].filenamePattern, '*.ncnote');
  });
});

suite('外观设置', () => {
  test('六个设置组齐备且顺序稳定', () => {
    assert.deepEqual(
      APPEARANCE_GROUPS.map((group) => group.key),
      ['pinStyle', 'pinPosition', 'noteShadow', 'noteRotate', 'noteFold', 'notePress'],
    );
  });

  test('每个组的默认值都在自己的选项里', () => {
    for (const group of APPEARANCE_GROUPS) {
      const values = group.options.map((option) => option.value);
      assert.ok(values.includes(group.default), `${group.key} 的默认值不在选项里`);
      assert.equal(DEFAULT_APPEARANCE[group.key], group.default, `${group.key} 的默认值不一致`);
    }
  });

  test('选项值与配置键都不重复', () => {
    const configs = new Set<string>();
    for (const group of APPEARANCE_GROUPS) {
      assert.ok(!configs.has(group.config), `配置键重复：${group.config}`);
      configs.add(group.config);

      const values = group.options.map((option) => option.value);
      assert.equal(new Set(values).size, values.length, `${group.key} 的选项值重复`);
    }
  });

  test('默认外观对应的 CSS class 完整', () => {
    assert.deepEqual(noteClasses(DEFAULT_APPEARANCE), [
      'note--pin-pin',
      'note--pos-center',
      'note--shadow-double',
      'note--rotate-slight',
      'note--fold-none',
      'note--press-on',
    ]);
  });

  test('键名白名单', () => {
    assert.equal(isAppearanceKey('pinStyle'), true);
    assert.equal(isAppearanceKey('noteFold'), true);
    assert.equal(isAppearanceKey('somethingElse'), false);
    assert.equal(isAppearanceKey(undefined), false);
  });
});
