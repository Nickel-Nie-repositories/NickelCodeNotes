import * as vscode from 'vscode';
import { boardBackground, noteClasses, noteVars, readAppearance, titleStyle } from './appearance';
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
  <div id="viewport" tabindex="-1">
    <div id="world">
      <div id="notes-layer"></div>
    </div>
    <div id="title-layer"></div>
    <div id="title-tip" class="title-tip" hidden></div>
    <div id="marquee" class="marquee" hidden></div>
  </div>
  <div id="hud"></div>
  <div id="error" hidden></div>
  <div id="menu" class="menu" role="menu" hidden></div>
  <div id="dialog" class="dialog" hidden>
    <div id="dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <h2 id="dialog-title" class="dialog__title">编辑便签</h2>

      <label class="dialog__field" id="dialog-name-field" hidden>
        <span class="dialog__label">标题</span>
        <input id="dialog-name" class="dialog__input" type="text" spellcheck="false" />
      </label>

      <label class="dialog__field" id="dialog-text-field">
        <span class="dialog__label">内容</span>
        <textarea id="dialog-text" class="dialog__text" spellcheck="false"></textarea>
      </label>

      <label class="dialog__field" id="dialog-desc-field" hidden>
        <span class="dialog__label">简介</span>
        <textarea id="dialog-desc" class="dialog__text dialog__text--short" spellcheck="false"></textarea>
      </label>

      <div class="dialog__actions">
        <button id="dialog-reset" class="dialog__button" type="button">重置</button>
        <button id="dialog-save" class="dialog__button dialog__button--primary" type="button">提交</button>
      </div>
    </div>
  </div>`,
    });

    // 把当前文档内容解析后推给页面。解析放在扩展侧，
    // 好处是页面永远收到「已经校验过、补全过默认值」的数据。
    const push = (): void => {
      const name = vscode.workspace.asRelativePath(document.uri, false);
      const result = parseBoard(document.getText());
      // 装饰 class、CSS 变量、背景都由扩展侧算好，页面只负责贴上去
      const appearance = readAppearance();
      const decoration = noteClasses(appearance);
      const vars = noteVars(appearance);
      const background = boardBackground(appearance);
      const title = titleStyle(appearance);

      if (result.ok) {
        void panel.webview.postMessage({
          type: 'render',
          name,
          decoration,
          vars,
          background,
          title,
          board: result.board,
          warnings: result.warnings,
          error: undefined,
        });
      } else {
        void panel.webview.postMessage({
          type: 'render',
          name,
          decoration,
          vars,
          background,
          title,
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
      // 整节都算：pin / note / background / title 任何一项都影响渲染
      if (event.affectsConfiguration('nickelCodeNotes')) {
        push();
      }
    });

    // 页面脚本加载完成前的消息会丢，所以由页面发 ready 再推数据
    const messageListener = panel.webview.onDidReceiveMessage(
      (message: {
        type?: string;
        id?: unknown;
        x?: unknown;
        y?: unknown;
        text?: unknown;
        description?: unknown;
        notes?: unknown;
        ids?: unknown;
      }) => {
        if (message?.type === 'ready') {
          push();
          return;
        }

        // 拖动便签松手：整组坐标一起提交（一次编辑 = 一个撤销步）
        if (message?.type === 'moveNotes') {
          void moveNotes(document, message.notes);
          return;
        }

        // 弹窗提交：改写一条便签的文本（允许空字符串）
        if (message?.type === 'setText') {
          void updateNote(document, message.id, { text: message.text });
          return;
        }

        // 弹窗提交：改写整页标题与简介（允许空字符串）
        if (message?.type === 'setTitle') {
          void updateTitle(document, message.text, message.description);
          return;
        }

        // 画布右键：新建一张空便签
        if (message?.type === 'addNote') {
          void addNote(document, message.id, message.x, message.y);
          return;
        }

        // 便签右键：删除（支持多选，一次删完算一步撤销）
        if (message?.type === 'deleteNotes') {
          void deleteNotes(document, message.ids);
          return;
        }

        // 标题栏右键：跳到 VS Code 里本扩展的设置页
        if (message?.type === 'openSettings') {
          void openSettings(this.context.extension.id);
        }
      },
    );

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

/**
 * 改写文档里某一条便签的字段，然后整份替换一次。
 *
 * 刻意直接改原始 JSON（而不是 parseBoard 的结构），这样不会顺手把用户手写的
 * 缺省字段补全、也不会重排内容。整份替换一次 = 一个撤销步。
 */
async function updateNote(
  document: vscode.TextDocument,
  id: unknown,
  patch: { x?: unknown; y?: unknown; text?: unknown },
): Promise<void> {
  if (typeof id !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return; // 文件当前不是合法 JSON，交给界面上的错误提示去处理
  }

  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { notes?: unknown }).notes)) {
    return;
  }

  const notes = (raw as { notes: Array<Record<string, unknown>> }).notes;
  const target = notes.find((note) => note !== null && typeof note === 'object' && note.id === id);
  if (!target) {
    return;
  }

  let changed = false;

  if (typeof patch.x === 'number' && typeof patch.y === 'number') {
    const x = round1(patch.x);
    const y = round1(patch.y);
    if (target.x !== x || target.y !== y) {
      target.x = x;
      target.y = y;
      changed = true;
    }
  }

  if (typeof patch.text === 'string' && target.text !== patch.text) {
    target.text = patch.text;
    changed = true;
  }

  if (!changed) {
    return;
  }

  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(0, 0, document.lineCount, 0),
    `${JSON.stringify(raw, null, 2)}\n`,
  );
  await vscode.workspace.applyEdit(edit);
}

/** 坐标保留一位小数：拖拽时像素级精度没意义，也避免浮点噪声写进文件 */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 打开 VS Code 设置里的「本扩展」那一页。
 * 用 `@ext:<publisher.name>` 当搜索词，设置页会自动过滤到本扩展；
 * 万一该命令不可用，退回自己的外观面板。
 */
async function openSettings(extensionId: string): Promise<void> {
  try {
    await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${extensionId}`);
  } catch {
    await vscode.commands.executeCommand('nickelCodeNotes.openAppearancePanel');
  }
}

/** 把整份 JSON 写回文档：一次替换 = 一个撤销步 */
async function replaceRaw(document: vscode.TextDocument, raw: object): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(0, 0, document.lineCount, 0),
    `${JSON.stringify(raw, null, 2)}\n`,
  );
  await vscode.workspace.applyEdit(edit);
}

/**
 * 画布右键新建便签。id 由页面生成并随消息带过来，
 * 这样页面能在下一次渲染后立刻定位到新元素（用于自动打开编辑弹窗）。
 */
async function addNote(
  document: vscode.TextDocument,
  id: unknown,
  x: unknown,
  y: unknown,
): Promise<void> {
  if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return;
  }

  const record = raw as Record<string, unknown>;
  if (record.notes !== undefined && !Array.isArray(record.notes)) {
    return;
  }
  if (!Array.isArray(record.notes)) {
    record.notes = [];
  }

  const notes = record.notes as Array<Record<string, unknown>>;
  if (notes.some((note) => note !== null && typeof note === 'object' && note.id === id)) {
    return;
  }

  notes.push({ id, x: round1(x), y: round1(y), w: 220, color: 'yellow', text: '' });
  await replaceRaw(document, record);
}

/**
 * 整组提交便签坐标：只改动传入的那几张，其余字段保持原样。
 * 一次 replaceRaw = 一个撤销步，所以整组拖动和单张拖动一样只占一步。
 */
async function moveNotes(document: vscode.TextDocument, moves: unknown): Promise<void> {
  if (!Array.isArray(moves)) {
    return;
  }

  const wanted = new Map<string, { x: number; y: number }>();
  for (const item of moves) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const { id, x, y } = item as { id?: unknown; x?: unknown; y?: unknown };
    if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') {
      continue;
    }
    wanted.set(id, { x: round1(x), y: round1(y) });
  }

  if (wanted.size === 0) {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { notes?: unknown }).notes)) {
    return;
  }

  const notes = (raw as { notes: Array<Record<string, unknown>> }).notes;
  let changed = false;

  for (const note of notes) {
    if (note === null || typeof note !== 'object') {
      continue;
    }
    const target = wanted.get(String(note.id));
    if (!target) {
      continue;
    }
    if (note.x !== target.x || note.y !== target.y) {
      note.x = target.x;
      note.y = target.y;
      changed = true;
    }
  }

  if (changed) {
    await replaceRaw(document, raw);
  }
}

/** 批量删除便签（右键「全部删除」） */
async function deleteNotes(document: vscode.TextDocument, ids: unknown): Promise<void> {
  if (!Array.isArray(ids)) {
    return;
  }

  const wanted = new Set(ids.filter((id): id is string => typeof id === 'string'));
  if (wanted.size === 0) {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { notes?: unknown }).notes)) {
    return;
  }

  const record = raw as { notes: Array<Record<string, unknown>> };
  const kept = record.notes.filter(
    (note) => !(note !== null && typeof note === 'object' && wanted.has(String(note.id))),
  );
  if (kept.length === record.notes.length) {
    return;
  }

  record.notes = kept;
  await replaceRaw(document, record);
}

/** 改写整页标题与简介；空字符串表示删掉对应字段 */
async function updateTitle(
  document: vscode.TextDocument,
  text: unknown,
  description: unknown,
): Promise<void> {
  if (typeof text !== 'string' || typeof description !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return;
  }

  const record = raw as Record<string, unknown>;
  const currentTitle = typeof record.title === 'string' ? record.title : '';
  const currentDescription = typeof record.description === 'string' ? record.description : '';
  if (currentTitle === text && currentDescription === description) {
    return;
  }

  if (text === '') {
    delete record.title;
  } else {
    record.title = text;
  }

  if (description === '') {
    delete record.description;
  } else {
    record.description = description;
  }

  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(0, 0, document.lineCount, 0),
    `${JSON.stringify(record, null, 2)}\n`,
  );
  await vscode.workspace.applyEdit(edit);
}
