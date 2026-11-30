import * as vscode from 'vscode';

export interface WebviewPageOptions {
  /** media/ 下的脚本文件名 */
  script: string;
  /** media/ 下的样式文件名，按数组顺序加载 */
  styles: string[];
  /** <body> 内部的 HTML */
  body: string;
  title?: string;
}

/**
 * 生成 webview 的 HTML 外壳。
 * 统一处理三件容易漏的事：CSP、nonce、asWebviewUri。
 */
export function buildWebviewHtml(
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
  options: WebviewPageOptions,
): string {
  const mediaUri = (file: string): vscode.Uri =>
    webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', file));

  const nonce = createNonce();
  const styles = options.styles
    .map((file) => `  <link rel="stylesheet" href="${mediaUri(file)}" />`)
    .join('\n');

  return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
${styles}
  <title>${options.title ?? 'NickelCodeNotes'}</title>
</head>
<body>
${options.body}
  <script nonce="${nonce}" src="${mediaUri(options.script)}"></script>
</body>
</html>`;
}

function createNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
