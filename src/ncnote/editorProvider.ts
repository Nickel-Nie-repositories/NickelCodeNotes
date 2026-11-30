import * as vscode from 'vscode';
import { noteClasses, readAppearance } from './appearance';
import { parseBoard, serializeBoard } from './format';
import { sampleBoard } from './sample';
import { buildWebviewHtml } from './webview';

/** 自定义编辑器的 id，必须与 package.json 的 contributes.customEditors[].viewType 一致 */
export const BOARD_VIEW_TYPE = 'nickelCodeNotes.board';

/**
 * `.ncnote` 的编辑器：文件本身是 JSON 文本，所以用 CustomTextEditorProvider。
 *
 * 选文本型的理由（见 README）：
 * - VS Code 的撤销/重做、脏标记、热退出、diff、搜索全部免费；
 * - 扩展侧不需要自己维护文档模型，`TextDocument` 就是模型。
 *
 * 阶段 1 只做渲染：文件变了就重新解析并推给页面，页面不理解格式。
 */
export class BoardEditorProvider implements vscode.CustomTextEditorProvider {
  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new BoardEditorProvider(context);
    return vscode.window.registerCustomEditorProvider(BOARD_VIEW_TYPE, provider, {
      // 画板没有页面内状态需要保温，省内存
      webviewOptions: { retainContextWhenHidden: false },
      // 只读渲染对同一文档开多个编辑器是安全的
      supportsMultipleEditorsPerDocument: true,
    });
  }

  constructor(private readonly context: vscode.ExtensionContext) {}

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    panel.webview.html = buildWebviewHtml(this.context, panel.webview, {
      script: 'ncnote.js',
      styles: ['ncnote.css'],
      title: 'NickelCodeNotes',
      body: /* html */ `
  <div id="viewport">
    <div id="world"></div>
  </div>
  <div id="hud"></div>
  <div id="error" hidden></div>`,
    });

    // 把当前文档内容解析后推给页面。解析放在扩展侧，
    // 好处是页面永远收到「已经校验过、补全过默认值」的数据。
    const push = (): void => {
      const name = vscode.workspace.asRelativePath(document.uri, false);
      const result = parseBoard(document.getText());
      // 装饰 class 由扩展侧算好，页面只负责贴到元素上
      const decoration = noteClasses(readAppearance());

      if (result.ok) {
        void panel.webview.postMessage({
          type: 'render',
          name,
          decoration,
          board: result.board,
          warnings: result.warnings,
          error: undefined,
        });
      } else {
        void panel.webview.postMessage({
          type: 'render',
          name,
          decoration,
          board: undefined,
          warnings: [],
          error: result.error,
        });
      }
    };

    // 文本文件被别处修改（包括撤销/重做）时同步刷新
    const documentListener = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() === document.uri.toString()) {
        push();
      }
    });

    // 外观设置变化时，已打开的画板立刻跟着变，不用重开
    const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('nickelCodeNotes.pin')) {
        push();
      }
    });

    // 页面脚本加载完成前的消息会丢，所以由页面发 ready 再推数据
    const messageListener = panel.webview.onDidReceiveMessage((message: { type?: string }) => {
      if (message?.type === 'ready') {
        push();
      }
    });

    panel.onDidDispose(() => {
      documentListener.dispose();
      configListener.dispose();
      messageListener.dispose();
    });

    // 通过「新建画板」命令打开的空文件：写入示例内容。
    // 只对 untitled 文档这么做，避免往已有的空文件里塞东西。
    if (document.uri.scheme === 'untitled' && document.getText().trim() === '') {
      await seed(document);
    }
  }
}

/** 把示例内容写进新建的 untitled 文档（会触发 change 事件，进而刷新页面） */
async function seed(document: vscode.TextDocument): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(0, 0, document.lineCount, 0),
    serializeBoard(sampleBoard()),
  );
  await vscode.workspace.applyEdit(edit);
}
