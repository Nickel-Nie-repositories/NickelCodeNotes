import * as vscode from 'vscode';
import {
  APPEARANCE_CONTROLS,
  boardBackground,
  isAppearanceKey,
  readAppearance,
  titleStyle,
  writeAppearance,
} from './appearance';
import { buildWebviewHtml } from './webview';

const PANEL_VIEW_TYPE = 'nickelCodeNotes.appearance';

/**
 * 「画板外观」面板：编辑器区域里的一个常驻网页，单例。
 *
 * 面板本身不存状态，每次收到配置变化就重新渲染；
 * 用户点击 → 写回 settings.json → onDidChangeConfiguration → 重渲染 + 画板刷新。
 */
export class AppearancePanel {
  private static current: AppearancePanel | undefined;

  /** 打开面板；已经打开时就把它显示到前台 */
  public static show(context: vscode.ExtensionContext): void {
    if (AppearancePanel.current) {
      AppearancePanel.current.panel.reveal(vscode.ViewColumn.Active);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      PANEL_VIEW_TYPE,
      'NickelCodeNotes 外观',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
      },
    );

    AppearancePanel.current = new AppearancePanel(context, panel);
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
  ) {
    panel.webview.html = buildWebviewHtml(context, panel.webview, {
      script: 'appearance.js',
      styles: ['appearance.css'],
      title: 'NickelCodeNotes 外观',
      body: /* html */ `
  <main>
    <header class="page-header">
      <h1>画板外观</h1>
      <p>下面的选择会立刻应用到所有已打开的 .ncnote 画板。</p>
    </header>
    <div class="preview" id="preview">
      <div id="preview-note" class="preview-note"><span class="preview-note__grip"></span>这是一张示例便签</div>
    </div>
    <div id="fields" class="fields"></div>
    <footer id="summary" class="summary"></footer>
  </main>`,
    });

    const messageListener = panel.webview.onDidReceiveMessage((message: unknown) => {
      void this.onMessage(message);
    });

    // 用户在原生设置页或 settings.json 里改值时，面板也要跟着变
    const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('nickelCodeNotes.pin')) {
        this.pushState();
      }
    });

    panel.onDidDispose(() => {
      messageListener.dispose();
      configListener.dispose();
      AppearancePanel.current = undefined;
    });
  }

  private pushState(): void {
    const values = readAppearance();
    void this.panel.webview.postMessage({
      type: 'state',
      controls: APPEARANCE_CONTROLS,
      values,
      background: boardBackground(values),
      title: titleStyle(values),
    });
  }

  private async onMessage(message: unknown): Promise<void> {
    if (typeof message !== 'object' || message === null) {
      return;
    }

    const { type, key, value } = message as { type?: string; key?: unknown; value?: unknown };

    // 页面脚本加载完成前的消息会丢，所以等它发 ready 再推初始状态
    if (type === 'ready') {
      this.pushState();
      return;
    }

    if (!isAppearanceKey(key)) {
      return;
    }

    if (type === 'set' && (typeof value === 'string' || typeof value === 'number')) {
      await writeAppearance(key, value);
      this.pushState();
      return;
    }

    if (type === 'reset') {
      await writeAppearance(key, undefined);
      this.pushState();
    }
  }
}
