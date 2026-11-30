import * as vscode from 'vscode';
import { AppearancePanel } from './ncnote/appearancePanel';
import { BOARD_VIEW_TYPE, BoardEditorProvider } from './ncnote/editorProvider';

/**
 * 插件入口。
 *
 * 阶段 1 做三件事：
 * 1. 把 `.ncnote` 文件接管成「画板」自定义编辑器；
 * 2. 提供「新建画板」命令；
 * 3. 提供「画板外观」面板（图钉风格 / 图钉位置）。
 */
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    BoardEditorProvider.register(context),
    vscode.commands.registerCommand('nickelCodeNotes.newBoard', () => newBoard()),
    vscode.commands.registerCommand('nickelCodeNotes.openAppearancePanel', () =>
      AppearancePanel.show(context),
    ),
  );
}

export function deactivate(): void {
  // 资源都挂在 context.subscriptions 上，这里不需要额外处理。
}

/** 命令：在当前工作区新建一个空画板（用 untitled 打开，保存时才落盘） */
async function newBoard(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showWarningMessage('请先打开一个文件夹，再新建画板。');
    return;
  }

  const uri = vscode.Uri.joinPath(folder.uri, 'board.ncnote').with({ scheme: 'untitled' });
  await vscode.commands.executeCommand('vscode.openWith', uri, BOARD_VIEW_TYPE);
}
