import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {
  APPEARANCE_CONTROLS,
  DEFAULT_APPEARANCE,
  isAppearanceKey,
  noteClasses,
  noteVars,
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
  test('设置项顺序稳定', () => {
    assert.deepEqual(
      APPEARANCE_CONTROLS.map((control) => control.key),
      ['pinStyle', 'pinPosition', 'noteTextOffset', 'noteShadow', 'noteRotate', 'noteFold', 'notePress'],
    );
  });

  test('枚举项默认值在选项里，数值项默认值在区间内', () => {
    for (const control of APPEARANCE_CONTROLS) {
      if (control.kind === 'select') {
        const values = control.options.map((option) => option.value);
        assert.ok(values.includes(control.default), `${control.key} 的默认值不在选项里`);
      } else {
        assert.ok(
          control.default >= control.min && control.default <= control.max,
          `${control.key} 的默认值超出区间`,
        );
      }
      assert.equal(DEFAULT_APPEARANCE[control.key], control.default);
    }
  });

  test('选项值与配置键都不重复', () => {
    const configs = new Set<string>();
    for (const control of APPEARANCE_CONTROLS) {
      assert.ok(!configs.has(control.config), `配置键重复：${control.config}`);
      configs.add(control.config);

      if (control.kind === 'select') {
        const values = control.options.map((option) => option.value);
        assert.equal(new Set(values).size, values.length, `${control.key} 的选项值重复`);
      }
    }
  });

  test('默认外观对应的 class 完整', () => {
    assert.deepEqual(noteClasses(DEFAULT_APPEARANCE), [
      'note--pin-pin',
      'note--pos-center',
      'note--shadow-double',
      'note--rotate-slight',
      'note--fold-none',
      'note--press-on',
    ]);
  });

  test('默认外观对应的 CSS 变量完整', () => {
    assert.deepEqual(noteVars(DEFAULT_APPEARANCE), { '--text-offset': '14px' });
  });

  test('键名白名单', () => {
    assert.equal(isAppearanceKey('pinStyle'), true);
    assert.equal(isAppearanceKey('noteTextOffset'), true);
    assert.equal(isAppearanceKey('somethingElse'), false);
    assert.equal(isAppearanceKey(undefined), false);
  });
});
