import * as vscode from 'vscode';

/**
 * 把"当前编辑器位置"格式化成可粘贴进画板的字符串。
 * - 工作区内：相对项目根（多根工作区带"文件夹名/"前缀）
 * - 工作区外：绝对路径
 * - includeColumn 打开时带列号
 */
export function formatCodeLocation(
  uri: vscode.Uri,
  position: vscode.Position,
  includeColumn: boolean,
): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  const raw = folder ? vscode.workspace.asRelativePath(uri, true) : uri.fsPath;
  const path = String(raw).replace(/\\/g, '/');
  const line = position.line + 1;
  return includeColumn ? `${path}:${line}:${position.character + 1}` : `${path}:${line}`;
}

/** 命令：复制当前光标位置（或选区起点）为"路径:行号" */
export async function copyCodeLocation(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  if (editor.document.uri.scheme === 'untitled') {
    void vscode.window.showWarningMessage('先保存文件，再复制位置');
    return;
  }

  const includeColumn = vscode.workspace
    .getConfiguration('nickelCodeNotes')
    .get<boolean>('codeLink.includeColumn', false);
  const text = formatCodeLocation(editor.document.uri, editor.selection.active, includeColumn);
  await vscode.env.clipboard.writeText(text);
  void vscode.window.showInformationMessage(`已复制 ${text}`);
}
