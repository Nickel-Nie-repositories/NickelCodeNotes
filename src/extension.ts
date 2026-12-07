import * as vscode from 'vscode';
import { AppearancePanel } from './ncnote/appearancePanel';
import { encodeBoardFile } from './ncnote/container';
import { serializeBoard } from './ncnote/format';
import { sampleBoard } from './ncnote/sample';
import { BOARD_VIEW_TYPE, BoardEditorProvider } from './ncnote/editorProvider';
import { copyCodeLocation } from './ncnote/codeLocation';
import { registerAnalyzeCurrentLine } from './ncnote/code/analyzeCurrentLineCommand';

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
    vscode.commands.registerCommand('nickelCodeNotes.copyCodeLocation', () => copyCodeLocation()),
  );

  // 调试命令：分析光标所在行（把结果打到 Output 面板）
  registerAnalyzeCurrentLine(context);
}

export function deactivate(): void {
  // 资源都挂在 context.subscriptions 上，这里不需要额外处理。
}

/** 命令：新建画板。直接写一个容器文件（文本段 + 二进制段），再用画板编辑器打开 */
async function newBoard(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const defaultUri = folder ? vscode.Uri.joinPath(folder.uri, '新建画板.ncnote') : undefined;

  const target = await vscode.window.showSaveDialog({
    defaultUri,
    saveLabel: '新建画板',
    filters: { 'NickelCodeNotes 画板': ['ncnote'] },
  });
  if (!target) {
    return;
  }

  // 新画板直接写一份示例内容，打开就能看到东西
  await vscode.workspace.fs.writeFile(target, encodeBoardFile(serializeBoard(sampleBoard())));
  await vscode.commands.executeCommand('vscode.openWith', target, BOARD_VIEW_TYPE);
}
