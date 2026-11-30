import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';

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

  test('注册了新建画板命令', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('nickelCodeNotes.newBoard'), '缺少 nickelCodeNotes.newBoard 命令');
  });
});
