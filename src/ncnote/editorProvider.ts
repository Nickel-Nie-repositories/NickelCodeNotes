import * as vscode from 'vscode';
import {
  boardBackground,
  noteStyles,
  noteVars,
  readAppearance,
  ropeStyleOptions,
  titleStyle,
} from './appearance';
import {
  DEFAULT_ROPE_ACCENT,
  DEFAULT_ROPE_COLOR,
  DEFAULT_ROPE_STYLE,
  DEFAULT_ROPE_WIDTH,
  MAX_ROPE_WIDTH,
  MIN_ROPE_WIDTH,
  ROPE_END_LABELS,
  ROPE_ENDS,
  ROPE_STYLES,
  createPin,
  expandClipboardPayload,
  buildLegendSample,
  DEFAULT_NOTE_WIDTH,
  normalizeCodeLink,
  rebuildGhostTrees,
  type BoardGhostArrow,
  normalizeInkStroke,
  parseBoard,
  unbindInkStroke,
  serializeBoard,
  upsertRope,
  type BoardIcon,
  type RopeEnd,
  type RopeStyle,
} from './format';
import { decodeBoardFile } from './container';
import { loadIcons } from './icons';
import { sampleBoard } from './sample';
import { BoardDocument, type WorkingDocument } from './boardDocument';
import { buildWebviewHtml } from './webview';
import { analyzeLineWithSemantics } from './code/semantic';
import { getLanguageAdapter, runLanguageFeature } from './code/languages';
import type { FeatureSymbol } from './code/features';
import { MENU_FEATURES, buildMenuActions } from './menuFeatures';
import { placeAvoiding, type PlacementNote } from './placement';
import { readNotePlacement } from './placementSettings';

/** 自定义编辑器的 id，必须与 package.json 的 contributes.customEditors[].viewType 一致 */
export const BOARD_VIEW_TYPE = 'nickelCodeNotes.board';

/**
 * 传给 MathJax 的配置：不自动排版（我们只在渲染便签时显式调 tex2svg），
 * 行内 `$...$`、块级 `$$...$$`，输出 SVG（矢量，缩放不糊，不需要字体文件）。
 *
 * fontCache 用 'none'：每个公式的 SVG 自带全部路径，不使用 <use> 引用。
 * 画板本身有 transform 缩放，而 <use> 引用外部字体缓存时，
 * 在缩放过的容器里会出现部分笔画错位（表现为根号的长横线飞到顶上）。
 *
 * enableAssistiveMml 关掉：MathJax 会额外塞一份 <math> 给读屏器，
 * 它是靠注入的样式表才藏起来的；样式没生效时就会看到「同一个公式两种字体」
 * （一份 SVG、一份 MathML）。画板里的公式用 aria-label 兜底就够了。
 */
const MATHJAX_CONFIG = `
window.MathJax = {
  tex: { inlineMath: [['$', '$']], displayMath: [['$$', '$$']], processEscapes: true },
  svg: { fontCache: 'none' },
  options: { enableMenu: false, enableAssistiveMml: false },
  startup: { typeset: false },
};`;

/**
 * `.ncnote` 的编辑器：文件本身是 JSON 文本，所以用 CustomTextEditorProvider。
 *
 * 选文本型的理由（见 README）：
 * - VS Code 的撤销/重做、脏标记、热退出、diff、搜索全部免费；
 * - 扩展侧不需要自己维护文档模型，`TextDocument` 就是模型。
 *
 * 文件是「文本段 + 二进制段」的容器（见 container.ts），
 * 图片不再 base64 存在文本里；页面仍然只看到内联好的 JSON。
 */
export class BoardEditorProvider implements vscode.CustomEditorProvider<BoardDocument> {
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

  /** 内置图标（media/icons/*.svg），第一次解析时读一次并缓存 */
  private icons: Record<string, BoardIcon> = {};
  private iconsLoaded = false;

  private async ensureIcons(): Promise<void> {
    if (this.iconsLoaded) {
      return;
    }
    this.iconsLoaded = true;
    try {
      this.icons = await loadIcons(this.context.extensionUri);
    } catch {
      this.icons = {};
    }
  }

  private readonly changeEmitter = new vscode.EventEmitter<
    vscode.CustomDocumentEditEvent<BoardDocument> | vscode.CustomDocumentContentChangeEvent<BoardDocument>
  >();
  readonly onDidChangeCustomDocument = this.changeEmitter.event;

  /** 打开文件：解容器，图片内联成 base64 供渲染用 */
  public async openCustomDocument(uri: vscode.Uri): Promise<BoardDocument> {
    const bytes = new Uint8Array(await vscode.workspace.fs.readFile(uri));
    const { text, legacy } = decodeBoardFile(bytes);
    const document = new BoardDocument(uri, text, legacy, async (data) => {
      await vscode.workspace.fs.writeFile(uri, data);
    });
    document.markSaved();
    return document;
  }

  /** 保存：内容在每次改写时已经落盘，这里只是兜底再写一次 */
  public async saveCustomDocument(document: BoardDocument): Promise<void> {
    await document.flush();
  }

  public async saveCustomDocumentAs(document: BoardDocument, destination: vscode.Uri): Promise<void> {
    await vscode.workspace.fs.writeFile(destination, document.getBytes());
    document.markSaved();
  }

  public async revertCustomDocument(document: BoardDocument): Promise<void> {
    const bytes = new Uint8Array(await vscode.workspace.fs.readFile(document.uri));
    document.resetText(decodeBoardFile(bytes).text);
  }

  /** 热退出时的备份：把当前字节写到扩展存储里 */
  public async backupCustomDocument(
    document: BoardDocument,
    _context: vscode.CustomDocumentBackupContext,
    _cancellation: vscode.CancellationToken,
  ): Promise<vscode.CustomDocumentBackup> {
    const folder = this.context.storageUri ?? this.context.globalStorageUri;
    await vscode.workspace.fs.createDirectory(folder);
    const backupUri = vscode.Uri.joinPath(folder, `backup-${Date.now()}.ncnote`);
    await vscode.workspace.fs.writeFile(backupUri, document.getBytes());
    return {
      id: backupUri.toString(),
      delete: async () => {
        await vscode.workspace.fs.delete(backupUri).then(
          () => undefined,
          () => undefined,
        );
      },
    };
  }

  public async resolveCustomEditor(
    document: BoardDocument,
    panel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    await this.ensureIcons();

    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    const iconUri = (name: string): string =>
      panel.webview
        .asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icons', 'ink', `${name}.svg`))
        .toString();

    panel.webview.html = buildWebviewHtml(this.context, panel.webview, {
      script: 'ncnote.js',
      styles: ['ncnote.css', 'ncnote-papers.css'],
      title: 'NickelCodeNotes',
      // MathJax：只做我们显式调用的 tex2svg，不扫描页面
      inlineScript: MATHJAX_CONFIG,
      preScripts: ['ncnote-render.js', 'mathjax/tex-svg.js'],
      body: /* html */ `
  <div id="viewport" tabindex="-1">
    <div id="world">
      <div id="ink-layer" class="ink-layer"></div>
      <div id="notes-layer"></div>
      <div id="ropes-layer"></div>
      <div id="ghost-arrow-layer" class="ghost-arrow-layer" hidden></div>
      <div id="highlight-layer" class="ink-layer ink-layer--highlight"></div>
      <div id="pins-layer"></div>
      <div id="ink-select-layer" class="ink-select-layer"></div>
    </div>
    <div id="rope-hint" class="rope-hint" hidden></div>
    <div id="rope-cursor" class="rope-cursor" hidden></div>
    <div id="title-layer"></div>
    <div id="title-tip" class="title-tip" hidden></div>
    <div id="marquee" class="marquee" hidden></div>
  </div>
  <div id="hud"></div>
  <div id="error" hidden></div>
  <div id="menu" class="menu" role="menu" hidden></div>
  <!-- 图例：左下角入口，与右下角手绘工具条对称 -->
  <div id="legend-bar" class="legend-bar">
    <button id="legend-entry" class="legend-entry" type="button" title="图例" style="--ink-icon:url('${iconUri('legend')}')"></button>
    <section id="legend-panel" class="legend-panel" hidden>
      <header class="legend-panel__head">
        <span class="legend-panel__title">图例</span>
        <button id="legend-collapse" class="legend-panel__collapse" type="button" title="收起">收起</button>
      </header>
      <div id="legend-list" class="legend-list"></div>
      <div id="legend-empty" class="legend-empty" hidden>还没有图例。选中对象后右键「加入图例」。</div>
    </section>
  </div>

  <div id="legend-dialog" class="dialog legend-dialog" role="dialog" aria-modal="true" hidden>
    <div class="dialog__backdrop" id="legend-dialog-backdrop"></div>
    <div class="dialog__card">
      <div class="dialog__title">加入图例</div>
      <label class="field">
        <span class="field__label">预览</span>
        <div id="legend-dialog-preview" class="legend-dialog__preview"></div>
      </label>
      <label class="field">
        <span class="field__label">名字</span>
        <input id="legend-dialog-name" type="text" maxlength="80" placeholder="例如：实线空心三角 = 继承" />
      </label>
      <label class="field">
        <span class="field__label">描述（悬停提示）</span>
        <input id="legend-dialog-description" type="text" maxlength="200" placeholder="可选" />
      </label>
      <div class="dialog__actions">
        <button id="legend-dialog-save" type="button" class="dialog__button dialog__button--primary">保存</button>
        <button id="legend-dialog-cancel" type="button" class="dialog__button">取消</button>
      </div>
    </div>
  </div>

  <!-- 手绘工具条：右下角入口，展开后选笔+调参 -->
  <div id="ink-bar" class="ink-bar">
    <div id="ink-panel" class="ink-panel" hidden>
      <div id="ink-tools" class="ink-tools">
        <button class="ink-tool" type="button" data-tool="pen" title="细笔" style="--ink-icon:url('${iconUri('pen')}')"></button>
        <button class="ink-tool" type="button" data-tool="marker" title="记号笔" style="--ink-icon:url('${iconUri('marker')}')"></button>
        <button class="ink-tool" type="button" data-tool="fountain" title="钢笔" style="--ink-icon:url('${iconUri('fountain')}')"></button>
        <button class="ink-tool" type="button" data-tool="highlighter" title="荧光笔" style="--ink-icon:url('${iconUri('highlighter')}')"></button>
        <button class="ink-tool" type="button" data-tool="eraser" title="橡皮" style="--ink-icon:url('${iconUri('eraser')}')"></button>
      </div>
      <div id="ink-params" class="ink-params" hidden>
        <div id="ink-sizes" class="ink-sizes">
          <button class="ink-size" type="button" data-size="2" title="细"><span></span></button>
          <button class="ink-size" type="button" data-size="5" title="中"><span></span></button>
          <button class="ink-size" type="button" data-size="10" title="粗"><span></span></button>
        </div>
        <div id="ink-colors" class="ink-colors">
          <label class="ink-color-custom" title="自定义颜色">
            <input id="ink-color-input" type="color" value="#2b2b2b" />
            <span class="ink-color-custom__icon" style="--ink-icon:url('${iconUri('palette')}')"></span>
          </label>
        </div>
        <button id="ink-done" class="ink-done" type="button" title="完成" style="--ink-icon:url('${iconUri('check')}')"></button>
      </div>
      <div id="ink-eraser-params" class="ink-eraser" hidden>
        <div class="ink-sizes ink-sizes--eraser">
          <button class="ink-eraser-size" type="button" data-size="8" title="小"><span></span></button>
          <button class="ink-eraser-size is-active" type="button" data-size="16" title="中"><span></span></button>
          <button class="ink-eraser-size" type="button" data-size="28" title="大"><span></span></button>
        </div>
        <button id="ink-eraser-done" class="ink-done" type="button" title="完成" style="--ink-icon:url('${iconUri('check')}')"></button>
      </div>
    </div>
    <button id="ink-entry" class="ink-entry" type="button" title="手绘工具" style="--ink-icon:url('${iconUri('pen')}')"></button>
  </div>

  <!-- 烟斗工具条：灯泡开关 + 图结构工具（暂不绑定功能） -->
  <div id="pipe-bar" class="pipe-bar">
    <div id="pipe-panel" class="pipe-panel" hidden>
      <div class="pipe-tools">
        <button class="pipe-tool pipe-tool--bulb" type="button" data-tool="bulb" title="灯泡" style="--pipe-icon:url('${iconUri('bulb')}')"></button>
        <button class="pipe-tool" type="button" data-tool="prune" title="剪枝" style="--pipe-icon:url('${iconUri('prune')}')"></button>
        <button class="pipe-tool" type="button" data-tool="cut" title="剪断" style="--pipe-icon:url('${iconUri('cut')}')"></button>
        <button class="pipe-tool" type="button" data-tool="collapse" title="塌缩" style="--pipe-icon:url('${iconUri('collapse')}')"></button>
        <button class="pipe-tool" type="button" data-tool="solidify" title="固化" style="--pipe-icon:url('${iconUri('solidify')}')"></button>
        <button class="pipe-tool" type="button" data-tool="reanalyzeAll" title="全部重新分析" style="--pipe-icon:url('${iconUri('reanalyze')}')"></button>
      </div>
    </div>
    <button id="pipe-entry" class="pipe-entry" type="button" title="烟斗工具" style="--pipe-icon:url('${iconUri('pipe')}')"></button>
  </div>

  <div id="dialog" class="dialog" hidden>
    <div id="dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <h2 id="dialog-title" class="dialog__title">编辑便签</h2>

      <label class="dialog__field" id="dialog-name-field" hidden>
        <span class="dialog__label" id="dialog-name-label">标题</span>
        <input id="dialog-name" class="dialog__input" type="text" spellcheck="false" />
      </label>

      <label class="dialog__field" id="dialog-text-field">
        <span class="dialog__label" id="dialog-text-label">内容</span>
        <textarea id="dialog-text" class="dialog__text" spellcheck="false"></textarea>
      </label>

      <label class="dialog__field" id="dialog-desc-field" hidden>
        <span class="dialog__label">简介</span>
        <textarea id="dialog-desc" class="dialog__text dialog__text--short" spellcheck="false"></textarea>
      </label>

      <div class="dialog__field" id="dialog-image-field" hidden>
        <span class="dialog__label">图片</span>
        <button type="button" id="dialog-image" class="dialog__image"></button>
      </div>

      <label class="dialog__field" id="dialog-photo-scale-field" hidden>
        <span class="dialog__label">图片大小</span>
        <select id="dialog-photo-scale" class="dialog__input">
          <option value="0.5">x0.5</option>
          <option value="1">x1（普通便签宽度）</option>
          <option value="1.5">x1.5</option>
          <option value="2">x2</option>
          <option value="3">x3</option>
        </select>
      </label>

      <div class="dialog__field" id="dialog-color-field" hidden>
        <span class="dialog__label">便签颜色</span>
        <input id="dialog-color" class="dialog__color" type="color" />
      </div>

      <div class="dialog__field" id="dialog-tags-field" hidden>
        <span class="dialog__label">附属标签</span>
        <button type="button" id="dialog-tags-edit" class="dialog__button">编辑标签</button>
      </div>

      <div class="dialog__field" id="dialog-code-field">
        <span class="dialog__label">代码链接</span>
        <div class="dialog__codelink">
          <span id="dialog-code-summary" class="dialog__codelink-summary">未设置</span>
          <button type="button" id="dialog-code-edit" class="dialog__button">编辑代码链接</button>
        </div>
      </div>

      <div id="dialog-tag-editor" hidden>
        <div class="tag-editor__list" id="tag-editor-list"></div>
        <button type="button" id="tag-editor-add" class="dialog__button tag-editor__add">+ 添加标签</button>
        <div class="dialog__actions">
          <button type="button" id="tag-editor-back" class="dialog__button">返回</button>
        </div>
      </div>

      <div class="dialog__actions" id="dialog-actions">
        <button id="dialog-reset" class="dialog__button" type="button">重置</button>
        <button id="dialog-save" class="dialog__button dialog__button--primary" type="button">提交</button>
      </div>
    </div>
  </div>

  <!-- 标签自己的小弹窗：只有文字和颜色 -->
  <div id="tag-dialog" class="dialog" hidden>
    <div id="tag-dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="tag-dialog-title">
      <h2 id="tag-dialog-title" class="dialog__title">编辑标签</h2>

      <label class="dialog__field">
        <span class="dialog__label">文字</span>
        <input id="tag-dialog-text" class="dialog__input" type="text" maxlength="40" spellcheck="false" />
      </label>

      <label class="dialog__field">
        <span class="dialog__label">颜色</span>
        <input id="tag-dialog-color" class="dialog__color" type="color" />
      </label>

      <div class="dialog__actions">
        <button id="tag-dialog-cancel" class="dialog__button" type="button">取消</button>
        <button id="tag-dialog-save" class="dialog__button dialog__button--primary" type="button">提交</button>
      </div>
    </div>
  </div>

  <!-- 绳子编辑：样式、主辅色、粗细、绳头/绳尾 -->
  <div id="code-link-dialog" class="dialog dialog--nested" hidden>
    <div id="code-link-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="code-link-title">
      <h2 id="code-link-title" class="dialog__title">代码链接</h2>
      <label class="dialog__field">
        <span class="dialog__label">文件:行号（例如 src/model.ts:42，也可以写 :42:8）</span>
        <input id="code-link-input" class="dialog__input" type="text" spellcheck="false" placeholder="src/model.ts:42" />
      </label>
      <div class="dialog__actions">
        <button id="code-link-save" class="dialog__button dialog__button--primary" type="button">保存</button>
        <button id="code-link-clear" class="dialog__button" type="button">清除</button>
        <button id="code-link-cancel" class="dialog__button" type="button">取消</button>
      </div>
    </div>
  </div>

  <!-- 全部重新分析二次确认 -->
  <div id="confirm-dialog" class="dialog" hidden>
    <div id="confirm-dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
      <h2 id="confirm-dialog-title" class="dialog__title">全部重新分析</h2>
      <p id="confirm-dialog-message" class="confirm-dialog__message"></p>
      <div class="dialog__actions">
        <button id="confirm-dialog-ok" class="dialog__button dialog__button--primary" type="button">确定</button>
        <button id="confirm-dialog-cancel" class="dialog__button" type="button">取消</button>
      </div>
    </div>
  </div>

  <!-- 语法结果（调试用）：显示单行分析 refs -->
  <div id="syntax-dialog" class="dialog dialog--nested" hidden>
    <div id="syntax-dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="syntax-dialog-title">
      <h2 id="syntax-dialog-title" class="dialog__title">语法结果</h2>
      <pre id="syntax-dialog-output" class="syntax-dialog__output"></pre>
      <div class="dialog__actions">
        <button id="syntax-dialog-close" class="dialog__button dialog__button--primary" type="button">关闭</button>
      </div>
    </div>
  </div>

  <div id="rope-dialog" class="dialog" hidden>    <div id="rope-dialog-backdrop" class="dialog__backdrop"></div>
    <div class="dialog__card" role="dialog" aria-modal="true" aria-labelledby="rope-dialog-title">
      <h2 id="rope-dialog-title" class="dialog__title">编辑绳子</h2>

      <label class="dialog__field">
        <span class="dialog__label">主色</span>
        <input id="rope-dialog-color" class="dialog__color" type="color" />
      </label>

      <label class="dialog__field">
        <span class="dialog__label">辅色</span>
        <input id="rope-dialog-accent" class="dialog__color" type="color" />
      </label>

      <label class="dialog__field">
        <span class="dialog__label">类型</span>
        <select id="rope-dialog-style" class="dialog__input">
          ${ropeStyleOptions()
            .map((option) => `<option value="${option.value}">${option.label}</option>`)
            .join('\n          ')}
        </select>
      </label>

      <label class="dialog__field">
        <span class="dialog__label">粗细</span>
        <input id="rope-dialog-width" class="dialog__range" type="range" min="1" max="40" step="1" />
        <span id="rope-dialog-width-value" class="dialog__hint">5</span>
      </label>

      <label class="dialog__field">
        <span class="dialog__label">绳头</span>
        <select id="rope-dialog-head" class="dialog__input">
          ${ropeEndOptions()}
        </select>
      </label>

      <label class="dialog__field">
        <span class="dialog__label">绳尾</span>
        <select id="rope-dialog-tail" class="dialog__input">
          ${ropeEndOptions()}
        </select>
      </label>

      <div class="dialog__actions">
        <button id="rope-dialog-cancel" class="dialog__button" type="button">取消</button>
        <button id="rope-dialog-save" class="dialog__button dialog__button--primary" type="button">提交</button>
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
      // 每张便签的 class 由页面按 kind 从 styles 里拼，装饰不再全局下发
      const decoration: string[] = [];
      const vars = noteVars(appearance);
      // PNG 纹理要换成 webview 能加载的 URI（页面拿不到扩展目录）
      const background = boardBackground(appearance, (file) =>
        panel.webview
          .asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'textures', file))
          .toString(),
      );
      const title = titleStyle(appearance);
      // 每种便签各自的纸张与图钉
      const styles = noteStyles(appearance);
      // 内置图标 + 文件内嵌图标（文件里的优先，便于逐板覆盖）
      const icons: Record<string, BoardIcon> = result.ok
        ? { ...this.icons, ...result.board.icons }
        : { ...this.icons };

      if (result.ok) {
        void panel.webview.postMessage({
          type: 'render',
          name,
          decoration,
          vars,
          styles,
          // 公式输入语法：现在只有 LaTeX；以后接 UnicodeMath 在这里加一档
          math: { input: 'latex' },
          // 便签动效强度：low / mid / high（high 暂时等同 mid）
          motion: { level: String(appearance.motionLevel ?? 'low') },
          background,
          title,
          icons,
          tag: {
            width: Number(appearance.tagLength) || 88,
            height: Number(appearance.tagThickness) || 22,
            gap: Number.isFinite(Number(appearance.tagGap)) ? Number(appearance.tagGap) : 6,
            shape: String(appearance.tagShape ?? 'round'),
          },
          barePin: appearance.barePinStyle,
          rope: {
            style: appearance.ropeStyle,
            color: appearance.ropeColor,
            accent: appearance.ropeAccent,
            width: appearance.ropeWidth,
            physics: appearance.ropePhysics,
          },
          selection: {
            note: appearance.noteSelectionStyle,
            rope: appearance.ropeSelectionStyle,
            pin: appearance.pinSelectionStyle,
          },
          ink: {
            colors: [
              appearance.inkColor1,
              appearance.inkColor2,
              appearance.inkColor3,
              appearance.inkColor4,
              appearance.inkColor5,
              appearance.inkColor6,
            ],
          },
          arrow: {
            style: appearance.arrowStyle,
            color: appearance.arrowColor,
            accent: appearance.arrowAccent,
            width: appearance.arrowWidth,
            head: appearance.arrowHead,
            tail: appearance.arrowTail,
          },
          ghostArrow: {
            color: appearance.ghostArrowColor,
            width: appearance.ghostArrowWidth,
          },
          braid: {
            curve: appearance.ropeCurve,
            sag: appearance.ropeSag,
            rough: appearance.ropeRough,
            shadow: appearance.ropeShadow,
          },
          ribbon: {
            curve: appearance.ribbonCurve,
            sag: appearance.ribbonSag,
            gloss: appearance.ribbonGloss,
            twist: appearance.ribbonTwist,
            shadow: appearance.ribbonShadow,
          },
          chain: {
            curve: appearance.chainCurve,
            sag: appearance.chainSag,
            shadow: appearance.chainShadow,
          },
          cable: {
            curve: appearance.cableCurve,
            sag: appearance.cableSag,
            gloss: appearance.cableGloss,
            shadow: appearance.cableShadow,
          },
          twisted: {
            curve: appearance.twistedCurve,
            sag: appearance.twistedSag,
            pitch: appearance.twistedPitch,
            shadow: appearance.twistedShadow,
          },
          tape: {
            curve: appearance.tapeCurve,
            sag: appearance.tapeSag,
            gloss: appearance.tapeGloss,
            shadow: appearance.tapeShadow,
          },
          line: {
            curve: appearance.lineCurve,
            sag: appearance.lineSag,
            dash: appearance.lineDash,
          },
          duo: {
            curve: appearance.duoCurve,
            sag: appearance.duoSag,
            period: appearance.duoPeriod,
            slant: appearance.duoSlant,
          },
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
          styles,
          // 公式输入语法：现在只有 LaTeX；以后接 UnicodeMath 在这里加一档
          math: { input: 'latex' },
          // 便签动效强度：low / mid / high（high 暂时等同 mid）
          motion: { level: String(appearance.motionLevel ?? 'low') },
          background,
          title,
          icons,
          tag: {
            width: Number(appearance.tagLength) || 88,
            height: Number(appearance.tagThickness) || 22,
            gap: Number.isFinite(Number(appearance.tagGap)) ? Number(appearance.tagGap) : 6,
            shape: String(appearance.tagShape ?? 'round'),
          },
          barePin: appearance.barePinStyle,
          rope: {
            style: appearance.ropeStyle,
            color: appearance.ropeColor,
            accent: appearance.ropeAccent,
            width: appearance.ropeWidth,
            physics: appearance.ropePhysics,
          },
          selection: {
            note: appearance.noteSelectionStyle,
            rope: appearance.ropeSelectionStyle,
            pin: appearance.pinSelectionStyle,
          },
          arrow: {
            style: appearance.arrowStyle,
            color: appearance.arrowColor,
            accent: appearance.arrowAccent,
            width: appearance.arrowWidth,
            head: appearance.arrowHead,
            tail: appearance.arrowTail,
          },
          ghostArrow: {
            color: appearance.ghostArrowColor,
            width: appearance.ghostArrowWidth,
          },
          braid: {
            curve: appearance.ropeCurve,
            sag: appearance.ropeSag,
            rough: appearance.ropeRough,
            shadow: appearance.ropeShadow,
          },
          ribbon: {
            curve: appearance.ribbonCurve,
            sag: appearance.ribbonSag,
            gloss: appearance.ribbonGloss,
            twist: appearance.ribbonTwist,
            shadow: appearance.ribbonShadow,
          },
          chain: {
            curve: appearance.chainCurve,
            sag: appearance.chainSag,
            shadow: appearance.chainShadow,
          },
          cable: {
            curve: appearance.cableCurve,
            sag: appearance.cableSag,
            gloss: appearance.cableGloss,
            shadow: appearance.cableShadow,
          },
          twisted: {
            curve: appearance.twistedCurve,
            sag: appearance.twistedSag,
            pitch: appearance.twistedPitch,
            shadow: appearance.twistedShadow,
          },
          tape: {
            curve: appearance.tapeCurve,
            sag: appearance.tapeSag,
            gloss: appearance.tapeGloss,
            shadow: appearance.tapeShadow,
          },
          line: {
            curve: appearance.lineCurve,
            sag: appearance.lineSag,
            dash: appearance.lineDash,
          },
          duo: {
            curve: appearance.duoCurve,
            sag: appearance.duoSag,
            period: appearance.duoPeriod,
            slant: appearance.duoSlant,
          },
          board: undefined,
          warnings: [],
          error: result.error,
        });
      }
    };

    // 每次编辑：告诉 VS Code 有一步可撤销的改动，并把新内容推给页面。
    // 真正的落盘在 saveCustomDocument（Ctrl+S / 自动保存）里。
    const writeListener = document.onDidWrite(() => {
      this.changeEmitter.fire({
        document,
        label: '编辑画板',
        undo: () => {
          if (document.undoText() !== null) {
            push();
          }
        },
        redo: () => {
          if (document.redoText() !== null) {
            push();
          }
        },
      });
      push();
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
        items?: unknown;
        rope?: unknown;
        kind?: unknown;
        url?: unknown;
        title?: unknown;
        caption?: unknown;
        image?: unknown;
        tags?: unknown;
        noteId?: unknown;
        tagId?: unknown;
        color?: unknown;
        tint?: unknown;
        payload?: unknown;
        at?: unknown;
        photoScale?: unknown;
        codeLink?: unknown;
        stroke?: unknown;
        noteIds?: unknown;
        ink?: unknown;
        name?: unknown;
        collapsed?: unknown;
      }) => {
        if (message?.type === 'ready') {
          push();
          return;
        }

        // 拖动松手：整组坐标一起提交（便签和图钉混排也只算一个撤销步）
        if (message?.type === 'moveItems') {
          void moveItems(document, message.items);
          return;
        }

        // 弹窗提交：改写一条便签的文本（允许空字符串）
        if (message?.type === 'setText') {
          void updateNote(document, message.id, {
            text: message.text,
            title: message.title,
            caption: message.caption,
            tags: message.tags,
            tint: message.tint,
            photoScale: message.photoScale,
            codeLink: message.codeLink,
          });
          return;
        }

        // 弹窗提交：改写整页标题与简介（允许空字符串）
        if (message?.type === 'setTitle') {
          void updateTitle(document, message.text, message.description);
          return;
        }

        // 画布右键：新建一张空便签
        if (message?.type === 'addNote') {
          void addNote(document, message.id, message.x, message.y, message.kind);
          return;
        }

        // 画布右键：新建一颗裸图钉
        if (message?.type === 'addPin') {
          void addPin(document, message.id, message.x, message.y);
          return;
        }

        // 画布右键：依次点两个图钉后创建绳子
        if (message?.type === 'addRope') {
          void addRope(document, message.rope);
          return;
        }

        // 右键删除（支持多选，便签与图钉混排也只算一个撤销步）
        if (message?.type === 'deleteItems') {
          void deleteItems(document, message.ids);
          return;
        }

        // 剪枝：从一条幽灵箭头开始删掉整棵生成分支
        if (message?.type === 'pruneGhostArrow') {
          void pruneGhostArrow(document, panel, message.id);
          return;
        }

        // 剪断：只删除幽灵箭头，让生成树分成两棵
        if (message?.type === 'cutGhostArrow') {
          void cutGhostArrow(document, panel, message.id);
          return;
        }

        // 固化：删除幽灵箭头，在原位置放一条普通箭头
        if (message?.type === 'solidifyGhostArrow') {
          void solidifyGhostArrow(
            document,
            panel,
            message.id,
            (message as { from?: unknown }).from,
            (message as { to?: unknown }).to,
          );
          return;
        }

        // 塌缩：删除便签，把父节点和子节点接起来
        if (message?.type === 'collapseGhostNote') {
          void collapseGhostNote(document, panel, message.id);
          return;
        }

        // 标题栏右键：跳到 VS Code 里本扩展的设置页
        if (message?.type === 'openSettings') {
          void openSettings(this.context.extension.id);
          return;
        }

        // 新建箭头：两根图钉 + 一条带端头的绳子
        if (message?.type === 'addArrow') {
          void addArrow(document, message);
          return;
        }

        // 复制选中对象：载荷只存在扩展侧，跨文件粘贴也用它
        if (message?.type === 'copy') {
          storeClipboard(message.payload);
          return;
        }

        // 从剪贴板 HTML 段粘过来的板内容（跨窗口/跨机器的复制）
        if (message?.type === 'pastePayload') {
          void pasteExternalPayload(document, panel, message.payload, message.at);
          return;
        }

        // 跳到便签的代码链接
        if (message?.type === 'openCodeLink') {
          void openCodeLink(document, panel, message.id);
          return;
        }

        // 重新分析便签指向的代码行
        if (message?.type === 'reanalyzeNote') {
          void reanalyzeNote(document, panel, message.id);
          return;
        }

        // 全部重新分析
        if (message?.type === 'reanalyzeAllNotes') {
          void reanalyzeAllNotes(document, panel);
          return;
        }

        // 执行便签右键里的菜单功能
        if (message?.type === 'runNoteFeature') {
          const featureMessage = message as {
            menuId?: unknown;
            symbol?: unknown;
            layout?: unknown;
          };
          void runNoteFeature(
            document,
            panel,
            message.id,
            featureMessage.menuId,
            featureMessage.symbol,
            featureMessage.layout,
          );
          return;
        }

        // 图例：加入 / 删除 / 折叠状态
        if (message?.type === 'addLegendItem') {
          void addLegendItem(document, message.name, message.description, message.ids);
          return;
        }
        if (message?.type === 'removeLegendItem') {
          void removeLegendItem(document, message.id);
          return;
        }
        if (message?.type === 'setLegendCollapsed') {
          void setLegendCollapsed(document, message.collapsed);
          return;
        }

        // 便签/图钉 + 笔迹一起移动（一次写盘）
        if (message?.type === 'moveSelection') {
          void moveSelection(document, message.items, message.ink, message.noteIds);
          return;
        }

        // 手绘：整组平移
        if (message?.type === 'moveInk') {
          void moveInk(document, message.items, message.noteIds);
          return;
        }

        // 手绘：新增一条笔画 / 删除若干条
        if (message?.type === 'addInk') {
          void addInkStroke(document, message.stroke);
          return;
        }
        if (message?.type === 'deleteInk') {
          void removeInkStrokes(document, message.ids);
          return;
        }

        // 从系统剪贴板粘图片：直接建一张图片便签接住
        if (message?.type === 'pasteImageNote') {
          void addImageNote(document, panel, message);
          return;
        }

        // 粘贴：按当前鼠标位置落点，重新编号后写回文件
        if (message?.type === 'paste') {
          void pasteClipboard(document, panel, message.at);
          return;
        }

        // 绳子编辑：样式、主辅色、粗细、绳头/绳尾
        if (message?.type === 'setRope') {
          void setRope(document, message);
          return;
        }

        // 标签自己的小弹窗：只改文字和颜色
        if (message?.type === 'setTag') {
          void setTag(document, message.noteId, message.tagId, message.text, message.color);
          return;
        }

        // 便签里的链接：只放行 http/https/mailto，其余忽略
        if (message?.type === 'openLink') {
          const url = String((message as { url?: unknown }).url ?? '');
          if (/^(?:https?:|mailto:)/i.test(url)) {
            void vscode.env.openExternal(vscode.Uri.parse(url));
          }
          return;
        }

        // 图片便签：打开系统文件对话框挑图，读成 data URL 送回页面去压缩
        if (message?.type === 'pickImage') {
          void pickImage(panel, message.id);
          return;
        }

        // 页面压缩完的图片：显示版本 + 原图一起写进便签
        if (message?.type === 'setImage') {
          const id = typeof message.id === 'string' ? message.id : '';
          const display =
            message.image && typeof message.image === 'object'
              ? { ...(message.image as Record<string, unknown>) }
              : null;
          const origin = pendingOriginals.get(id);
          if (display && origin) {
            display.full = {
              mime: origin.mime,
              width: display.width,
              height: display.height,
              data: origin.base64,
            };
            pendingOriginals.delete(id);
          }
          void updateNote(document, message.id, { image: display });
        }
      },
    );

    panel.onDidDispose(() => {
      writeListener.dispose();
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
async function seed(document: BoardDocument): Promise<void> {
  await document.write(serializeBoard(sampleBoard()), '示例内容');
}

/**
 * 改写文档里某一条便签的字段，然后整份替换一次。
 *
 * 刻意直接改原始 JSON（而不是 parseBoard 的结构），这样不会顺手把用户手写的
 * 缺省字段补全、也不会重排内容。整份替换一次 = 一个撤销步。
 */
export async function updateNote(
  document: BoardDocument,
  id: unknown,
  patch: {
    x?: unknown;
    y?: unknown;
    text?: unknown;
    title?: unknown;
    caption?: unknown;
    image?: unknown;
    tags?: unknown;
    tint?: unknown;
    photoScale?: unknown;
    codeLink?: unknown;
  },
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

  // 表格便签的标题：空字符串就删掉这个字段，文件保持干净
  if (typeof patch.title === 'string') {
    const title = patch.title.trim();
    if (title && target.title !== title) {
      target.title = title;
      changed = true;
    } else if (!title && target.title !== undefined) {
      delete target.title;
      changed = true;
    }
  }

  // 图片便签的说明文字
  if (typeof patch.caption === 'string') {
    const caption = patch.caption.trim();
    if (caption && target.caption !== caption) {
      target.caption = caption;
      changed = true;
    } else if (!caption && target.caption !== undefined) {
      delete target.caption;
      changed = true;
    }
  }

  // 图片：只接受形状完整的对象
  if (patch.image !== undefined) {
    const image = normalizeImage(patch.image);
    if (image) {
      target.image = image;
      changed = true;
    }
  }

  // 图片便签的显示倍数：只改 image.scale，不动图片数据
  if (typeof patch.photoScale === 'number' && Number.isFinite(patch.photoScale)) {
    const image = target.image;
    if (image && typeof image === 'object' && !Array.isArray(image)) {
      const scale = Math.min(3, Math.max(0.5, Math.round(patch.photoScale * 10) / 10));
      if ((image as { scale?: unknown }).scale !== scale) {
        (image as Record<string, unknown>).scale = scale;
        changed = true;
      }
    }
  }

  // 附属标签：整份替换，空数组就删掉字段
  if (patch.tags !== undefined) {
    const tags = normalizeTags(patch.tags);
    if (tags) {
      const next = JSON.stringify(tags);
      if (JSON.stringify(target.tags ?? []) !== next) {
        if (tags.length > 0) {
          target.tags = tags;
        } else {
          delete target.tags;
        }
        changed = true;
      }
    }
  }

  // 便签纸色：合法 hex 就存，空字符串表示回到预设色
  // 代码链接：undefined 表示这次不改，null 表示清除，其余按输入收敛，语言由插件补
  if (patch.codeLink !== undefined) {
    const rawLink = patch.codeLink;
    if (rawLink === null) {
      if (target.codeLink !== undefined) {
        delete target.codeLink;
        changed = true;
      }
    } else {
      const link = normalizeCodeLink(rawLink);
      if (link) {
        link.language = languageForPath(link.path);
        target.codeLink = link;
        changed = true;
      }
    }
  }

  if (patch.tint !== undefined) {
    const next =
      typeof patch.tint === 'string' && /^#[0-9a-f]{6}$/i.test(patch.tint)
        ? patch.tint.toLowerCase()
        : '';
    if ((target.tint ?? '') !== next) {
      if (next) {
        target.tint = next;
      } else {
        delete target.tint;
      }
      changed = true;
    }
  }

  if (!changed) {
    return;
  }

  await document.write(
    `${JSON.stringify(raw, null, 2)}\n`,
    '编辑便签',
  );
}

/** 单个标签的小改动：文字与颜色 */
async function setTag(
  document: BoardDocument,
  noteId: unknown,
  tagId: unknown,
  text: unknown,
  color: unknown,
): Promise<void> {
  if (typeof noteId !== 'string' || typeof tagId !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  const record = raw as { notes?: unknown };
  if (!Array.isArray(record.notes)) {
    return;
  }

  const note = record.notes.find(
    (candidate): candidate is { tags?: unknown[] } =>
      candidate !== null && typeof candidate === 'object' && (candidate as { id?: unknown }).id === noteId,
  );
  if (!note || !Array.isArray(note.tags)) {
    return;
  }

  const tag = note.tags.find(
    (candidate): candidate is { text?: unknown; color?: unknown } =>
      candidate !== null &&
      typeof candidate === 'object' &&
      (candidate as { id?: unknown }).id === tagId,
  );
  if (!tag) {
    return;
  }

  let changed = false;

  if (typeof text === 'string') {
    const next = text.trim().slice(0, 40);
    if (tag.text !== next) {
      tag.text = next;
      changed = true;
    }
  }

  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
    const next = color.toLowerCase();
    if (tag.color !== next) {
      tag.color = next;
      changed = true;
    }
  }

  if (!changed) {
    return;
  }

  // 文字被清空：这条标签就没有意义了，整条删掉
  if (!tag.text) {
    note.tags = note.tags.filter((candidate) => candidate !== tag);
  }

  await document.write(
    `${JSON.stringify(raw, null, 2)}\n`,
    '编辑标签',
  );
}

/** 新建箭头：一次写入两根图钉和它们之间的绳子，保证原子性 */
async function addArrow(document: BoardDocument, message: Record<string, unknown>): Promise<void> {
  const pins = message.pins;
  const rope = message.rope;
  if (!Array.isArray(pins) || pins.length !== 2 || !rope || typeof rope !== 'object') {
    return;
  }

  const parsedPins: Array<{ id: string; x: number; y: number }> = [];
  for (const pin of pins) {
    if (!pin || typeof pin !== 'object') {
      return;
    }
    const record = pin as { id?: unknown; x?: unknown; y?: unknown };
    if (typeof record.id !== 'string' || typeof record.x !== 'number' || typeof record.y !== 'number') {
      return;
    }
    parsedPins.push({ id: record.id, x: record.x, y: record.y });
  }

  const spec = rope as Record<string, unknown>;
  if (typeof spec.id !== 'string' || !spec.id) {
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
  const notes = Array.isArray(record.notes) ? record.notes : [];
  const existingPins = Array.isArray(record.pins) ? record.pins : [];
  const existingRopes = Array.isArray(record.ropes) ? record.ropes : [];

  const hex = /^#[0-9a-f]{6}$/i;
  const style = typeof spec.style === 'string' && ROPE_STYLES.includes(spec.style as RopeStyle)
    ? (spec.style as RopeStyle)
    : DEFAULT_ROPE_STYLE;
  const end = (value: unknown): RopeEnd =>
    typeof value === 'string' && ROPE_ENDS.includes(value as RopeEnd) ? (value as RopeEnd) : 'none';
  const width = Math.round(
    Math.min(MAX_ROPE_WIDTH, Math.max(MIN_ROPE_WIDTH, typeof spec.width === 'number' ? spec.width : DEFAULT_ROPE_WIDTH)),
  );

  record.notes = notes;
  record.pins = [
    ...existingPins,
    ...parsedPins.map((pin) => ({ id: pin.id, x: round1(pin.x), y: round1(pin.y) })),
  ];
  record.ropes = [
    ...existingRopes,
    {
      id: spec.id,
      from: { kind: 'pin', id: parsedPins[0].id },
      to: { kind: 'pin', id: parsedPins[1].id },
      style,
      color: typeof spec.color === 'string' && hex.test(spec.color) ? spec.color.toLowerCase() : DEFAULT_ROPE_COLOR,
      accent: typeof spec.accent === 'string' && hex.test(spec.accent) ? spec.accent.toLowerCase() : DEFAULT_ROPE_ACCENT,
      width,
      head: end(spec.head),
      tail: end(spec.tail),
    },
  ];

  await replaceRaw(document, record);
}

/** 板内复制的内容：便签 / 裸图钉 / 绳子（原始 JSON 对象，粘贴时重编号） */
interface ClipboardPayload {
  notes: Array<Record<string, unknown>>;
  pins: Array<Record<string, unknown>>;
  ropes: Array<Record<string, unknown>>;
  ink: Array<Record<string, unknown>>;
}

/** 同一扩展宿主内共享，所以可以跨 .ncnote 文件粘贴 */
let clipboardPayload: ClipboardPayload | null = null;

/** 选图时的原图字节：等页面压完显示版本后一起写进便签 */
const pendingOriginals = new Map<string, { mime: string; base64: string }>();

/** 一次最多复制的对象数，避免误选整板后卡住 */
const MAX_CLIPBOARD_ITEMS = 200;

/** 编辑一条绳子：只允许白名单里的样式与合法颜色 */
async function setRope(document: BoardDocument, message: Record<string, unknown>): Promise<void> {
  const id = message.id;
  if (typeof id !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  const record = raw as { ropes?: unknown };
  if (!Array.isArray(record.ropes)) {
    return;
  }

  const rope = record.ropes.find(
    (candidate): candidate is Record<string, unknown> =>
      candidate !== null && typeof candidate === 'object' && (candidate as { id?: unknown }).id === id,
  );
  if (!rope) {
    return;
  }

  let changed = false;
  const hex = /^#[0-9a-f]{6}$/i;

  if (typeof message.color === 'string' && hex.test(message.color)) {
    const next = message.color.toLowerCase();
    if (rope.color !== next) {
      rope.color = next;
      changed = true;
    }
  }
  if (typeof message.accent === 'string' && hex.test(message.accent)) {
    const next = message.accent.toLowerCase();
    if (rope.accent !== next) {
      rope.accent = next;
      changed = true;
    }
  }
  if (typeof message.style === 'string' && ROPE_STYLES.includes(message.style as RopeStyle)) {
    if (rope.style !== message.style) {
      rope.style = message.style;
      changed = true;
    }
  }
  if (typeof message.width === 'number' && Number.isFinite(message.width)) {
    const next = Math.round(Math.min(MAX_ROPE_WIDTH, Math.max(MIN_ROPE_WIDTH, message.width)));
    if (rope.width !== next) {
      rope.width = next;
      changed = true;
    }
  }
  for (const end of ['head', 'tail'] as const) {
    const value = message[end];
    if (typeof value === 'string' && ROPE_ENDS.includes(value as RopeEnd) && rope[end] !== value) {
      rope[end] = value;
      changed = true;
    }
  }

  if (!changed) {
    return;
  }

  await document.write(
    `${JSON.stringify(raw, null, 2)}\n`,
    '编辑绳子',
  );
}

/** 绳头/绳尾下拉的选项 */
function ropeEndOptions(): string {
  return ROPE_ENDS.map(
    (value) => `          <option value="${value}">${ROPE_END_LABELS[value]}</option>`,
  ).join('\n');
}

/** 把任意输入收敛成一份可用的复制载荷；不合法就返回 null */
function sanitizeClipboardPayload(raw: unknown): ClipboardPayload | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const notes = Array.isArray(record.notes) ? record.notes : [];
  const pins = Array.isArray(record.pins) ? record.pins : [];
  const ropes = Array.isArray(record.ropes) ? record.ropes : [];
  const ink = Array.isArray(record.ink) ? record.ink : [];
  const total = notes.length + pins.length + ropes.length + ink.length;
  if (total === 0) {
    return null;
  }
  if (total > MAX_CLIPBOARD_ITEMS) {
    return null;
  }
  const keep = (item: unknown): item is Record<string, unknown> =>
    Boolean(item) && typeof item === 'object' && !Array.isArray(item);
  return {
    notes: notes.filter(keep),
    pins: pins.filter(keep),
    ropes: ropes.filter(keep),
    ink: ink.filter(keep),
  };
}

/** 保存一份复制载荷（只接受数组，且限制数量） */
function storeClipboard(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    clipboardPayload = null;
    return;
  }

  clipboardPayload = sanitizeClipboardPayload(raw);
}

/** 粘贴：复制一份、重新编号、按落点偏移，再写回文件 */
async function pasteClipboard(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  at: unknown,
): Promise<void> {
  const clip = clipboardPayload;
  if (!clip) {
    void panel.webview.postMessage({ type: 'pasteEmpty' });
    return;
  }

  await insertClipboardPayload(document, panel, clip, at);
}

/** 从剪贴板 HTML 段拿到的载荷（可能来自另一个窗口/机器） */
async function pasteExternalPayload(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  raw: unknown,
  at: unknown,
): Promise<void> {
  const clip = sanitizeClipboardPayload(raw);
  if (!clip) {
    void panel.webview.postMessage({ type: 'pasteEmpty' });
    return;
  }
  await insertClipboardPayload(document, panel, clip, at);
}

/** 真正插入：重编号、偏移、重连绳子、写回文件 */
export async function insertClipboardPayload(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  clip: ClipboardPayload,
  at: unknown,
): Promise<void> {

  const randomId = (): string => {
    const value = globalThis.crypto?.randomUUID?.();
    if (typeof value === 'string') {
      return value;
    }
    return `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  };

  // 只复制了一条绳子：交给页面进入结绳模式，样式沿用被复制的那条
  if (clip.notes.length === 0 && clip.pins.length === 0 && clip.ink.length === 0) {
    const rope = clip.ropes[0];
    if (!rope) {
      void panel.webview.postMessage({ type: 'pasteEmpty' });
      return;
    }
    void panel.webview.postMessage({
      type: 'pasteRopeTemplate',
      rope: {
        style: typeof rope.style === 'string' ? rope.style : DEFAULT_ROPE_STYLE,
        color: typeof rope.color === 'string' ? rope.color : DEFAULT_ROPE_COLOR,
        accent: typeof rope.accent === 'string' ? rope.accent : DEFAULT_ROPE_ACCENT,
        width: typeof rope.width === 'number' ? rope.width : DEFAULT_ROPE_WIDTH,
        head: typeof rope.head === 'string' ? rope.head : 'none',
        tail: typeof rope.tail === 'string' ? rope.tail : 'none',
      },
    });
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
  const existingNotes = Array.isArray(record.notes) ? record.notes : [];
  const existingPins = Array.isArray(record.pins) ? record.pins : [];
  const existingRopes = Array.isArray(record.ropes) ? record.ropes : [];

  const atPoint =
    at &&
    typeof at === 'object' &&
    typeof (at as { x?: unknown }).x === 'number' &&
    typeof (at as { y?: unknown }).y === 'number'
      ? { x: (at as { x: number }).x, y: (at as { y: number }).y }
      : null;

  // 重编号 + 偏移 + 重连绳子，纯函数在 format.ts 里
  const expanded = expandClipboardPayload(clip, atPoint, randomId);
  const newNotes = expanded.notes;
  const newPins = expanded.pins;
  const newRopes = expanded.ropes;
  const newInk = expanded.ink;
  const existingInk = Array.isArray((record as { ink?: unknown }).ink)
    ? ((record as { ink: Array<Record<string, unknown>> }).ink)
    : [];

  record.notes = [...existingNotes, ...newNotes];
  record.pins = [...existingPins, ...newPins];
  record.ropes = [...existingRopes, ...newRopes];
  if (newInk.length > 0) {
    record.ink = [...existingInk, ...newInk];
  }

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '粘贴');

  void panel.webview.postMessage({
    type: 'pasted',
    ids: [
      ...newNotes.map((note) => note.id as string),
      ...newPins.map((pin) => pin.id as string),
      ...newInk.map((stroke) => stroke.id as string),
    ],
    noteCount: newNotes.length,
    ropeCount: newRopes.length,
    inkCount: newInk.length,
  });
}

/** 从剪贴板图片新建一张图片便签 */
async function addImageNote(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  message: Record<string, unknown>,
): Promise<void> {
  const id = message.id;
  const x = message.x;
  const y = message.y;
  if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') {
    return;
  }

  const image = normalizeImage(message.image);
  if (!image) {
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
  const notes = Array.isArray(record.notes) ? record.notes : [];

  record.notes = [
    ...notes,
    {
      id,
      x: round1(x),
      y: round1(y),
      w: 220,
      color: 'yellow',
      tint: '',
      text: '',
      kind: 'photo',
      image,
    },
  ];

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '粘贴图片');

  void panel.webview.postMessage({ type: 'pasted', ids: [id], noteCount: 1, ropeCount: 0 });
}

type BoardInkStrokeLike = {
  id?: string;
  points?: number[];
  noteId?: string;
  [key: string]: unknown;
};

/** 便签/图钉 + 手绘笔画一起移动：一次写盘，避免两次渲染造成闪烁 */
export async function moveSelection(
  document: BoardDocument,
  items: unknown,
  inkItems: unknown,
  movedNoteIds?: unknown,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }

  const record = parsed as Record<string, unknown>;
  let changed = false;

  // 便签 / 图钉：直接写新坐标
  const positions = new Map<string, { x: number; y: number }>();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const { id, x, y } = item as { id?: unknown; x?: unknown; y?: unknown };
      if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') {
        continue;
      }
      positions.set(id, { x: round1(x), y: round1(y) });
    }
  }
  if (positions.size > 0) {
    const apply = (list: unknown): void => {
      if (!Array.isArray(list)) {
        return;
      }
      for (const entry of list) {
        if (!entry || typeof entry !== 'object') {
          continue;
        }
        const target = positions.get(String((entry as { id?: unknown }).id));
        if (!target) {
          continue;
        }
        const holder = entry as { x?: unknown; y?: unknown };
        if (holder.x !== target.x || holder.y !== target.y) {
          holder.x = target.x;
          holder.y = target.y;
          changed = true;
        }
      }
    };
    apply(record.notes);
    apply(record.pins);
  }

  // 笔迹：按 id 平移（绑定的便签如果也在这次移动里，就跳过，让它跟着便签）
  const movedNotes = new Set(
    Array.isArray(movedNoteIds) ? movedNoteIds.filter((id): id is string => typeof id === 'string') : [],
  );
  const deltas = new Map<string, { dx: number; dy: number }>();
  if (Array.isArray(inkItems)) {
    for (const item of inkItems) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const { id, dx, dy } = item as { id?: unknown; dx?: unknown; dy?: unknown };
      if (typeof id !== 'string' || typeof dx !== 'number' || typeof dy !== 'number') {
        continue;
      }
      deltas.set(id, { dx, dy });
    }
  }

  if (deltas.size > 0 && Array.isArray(record.ink)) {
    const notePositions = new Map<string, { x: number; y: number }>();
    if (Array.isArray(record.notes)) {
      for (const note of record.notes) {
        if (!note || typeof note !== 'object') {
          continue;
        }
        const value = note as { id?: unknown; x?: unknown; y?: unknown };
        if (typeof value.id === 'string') {
          notePositions.set(value.id, {
            x: typeof value.x === 'number' ? value.x : 0,
            y: typeof value.y === 'number' ? value.y : 0,
          });
        }
      }
    }

    const list = record.ink as unknown[];
    for (let index = 0; index < list.length; index += 1) {
      const stroke = list[index];
      if (!stroke || typeof stroke !== 'object') {
        continue;
      }
      const item = stroke as { id?: unknown; points?: unknown; noteId?: unknown };
      const delta = typeof item.id === 'string' ? deltas.get(item.id) : undefined;
      if (!delta || !Array.isArray(item.points)) {
        continue;
      }
      if (typeof item.noteId === 'string' && movedNotes.has(item.noteId)) {
        continue;
      }
      let working = item as unknown as BoardInkStrokeLike;
      if (typeof item.noteId === 'string') {
        const note = notePositions.get(item.noteId) ?? null;
        working = unbindInkStroke(working as never, note) as unknown as BoardInkStrokeLike;
      }
      const points = working.points ?? [];
      list[index] = {
        ...working,
        points: points.map((value, pointIndex) =>
          Math.round(((typeof value === 'number' ? value : 0) + (pointIndex % 2 === 0 ? delta.dx : delta.dy)) * 10) / 10,
        ),
      } as Record<string, unknown>;
      changed = true;
    }
  }

  if (!changed) {
    return;
  }

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '移动');
}

/** 按 id 平移若干条笔画（单独拖笔迹时用） */
export async function moveInk(document: BoardDocument, items: unknown, movedNoteIds?: unknown): Promise<void> {
  if (!Array.isArray(items)) {
    return;
  }

  // 同一次拖动里也移动了的便签：绑在它们身上的荧光笔保持绑定（相对坐标天然跟随）
  const movedNotes = new Set(
    Array.isArray(movedNoteIds) ? movedNoteIds.filter((id): id is string => typeof id === 'string') : [],
  );
  const deltas = new Map<string, { dx: number; dy: number }>();
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const { id, dx, dy } = item as { id?: unknown; dx?: unknown; dy?: unknown };
    if (typeof id !== 'string' || typeof dx !== 'number' || typeof dy !== 'number') {
      continue;
    }
    deltas.set(id, { dx, dy });
  }
  if (deltas.size === 0) {
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }

  const record = parsed as Record<string, unknown>;

  // 便签位置：绑定的荧光笔要先换成世界坐标再平移
  const notePositions = new Map<string, { x: number; y: number }>();
  if (Array.isArray(record.notes)) {
    for (const note of record.notes) {
      if (!note || typeof note !== 'object') {
        continue;
      }
      const item = note as { id?: unknown; x?: unknown; y?: unknown };
      if (typeof item.id === 'string') {
        notePositions.set(item.id, {
          x: typeof item.x === 'number' ? item.x : 0,
          y: typeof item.y === 'number' ? item.y : 0,
        });
      }
    }
  }

  const list = Array.isArray(record.ink) ? record.ink : [];
  let changed = false;
  for (let index = 0; index < list.length; index += 1) {
    const stroke = list[index];
    if (!stroke || typeof stroke !== 'object') {
      continue;
    }
    const item = stroke as { id?: unknown; points?: unknown; noteId?: unknown };
    const delta = typeof item.id === 'string' ? deltas.get(item.id) : undefined;
    if (!delta || !Array.isArray(item.points)) {
      continue;
    }

    // 绑定的便签这次也在一起动：不处理，让它跟着便签走
    if (typeof item.noteId === 'string' && movedNotes.has(item.noteId)) {
      continue;
    }

    // 被单独拖动的荧光笔：从便签上解绑（否则会变成"跟着便签跑"的远程绑定）
    let working = item as unknown as BoardInkStrokeLike;
    if (typeof item.noteId === 'string') {
      const note = notePositions.get(item.noteId) ?? null;
      working = unbindInkStroke(working as never, note) as unknown as BoardInkStrokeLike;
      list[index] = working as unknown as Record<string, unknown>;
    }

    const points = working.points ?? [];
    list[index] = {
      ...working,
      points: points.map((value, pointIndex) =>
        Math.round(((typeof value === 'number' ? value : 0) + (pointIndex % 2 === 0 ? delta.dx : delta.dy)) * 10) / 10,
      ),
    } as Record<string, unknown>;
    changed = true;
  }
  if (!changed) {
    return;
  }

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '移动手绘');
}

/** 图例：把当前选择保存成一条条目 */
export async function addLegendItem(
  document: BoardDocument,
  name: unknown,
  description: unknown,
  ids: unknown,
): Promise<void> {
  if (!Array.isArray(ids)) {
    return;
  }
  const wanted = ids.filter((id): id is string => typeof id === 'string');
  if (wanted.length === 0) {
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }

  const record = parsed as Record<string, unknown>;
  const sample = buildLegendSample(
    {
      notes: Array.isArray(record.notes) ? (record.notes as Array<Record<string, unknown>>) : [],
      pins: Array.isArray(record.pins) ? (record.pins as Array<Record<string, unknown>>) : [],
      ropes: Array.isArray(record.ropes) ? (record.ropes as Array<Record<string, unknown>>) : [],
      ink: Array.isArray(record.ink) ? (record.ink as Array<Record<string, unknown>>) : [],
    },
    wanted,
  );
  if (!sample) {
    return;
  }

  const legend =
    record.legend && typeof record.legend === 'object'
      ? (record.legend as { collapsed?: unknown; items?: unknown })
      : { collapsed: false, items: [] };
  const items = Array.isArray(legend.items) ? (legend.items as Array<Record<string, unknown>>) : [];
  items.push({
    id: `legend-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : '示例',
    description: typeof description === 'string' ? description.slice(0, 200) : '',
    sample,
  });
  record.legend = { collapsed: legend.collapsed === true, items };

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '加入图例');
}

/** 图例：删除条目 */
async function removeLegendItem(document: BoardDocument, id: unknown): Promise<void> {
  if (typeof id !== 'string') {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }
  const record = parsed as Record<string, unknown>;
  const legend = record.legend as { collapsed?: unknown; items?: unknown } | undefined;
  if (!legend || !Array.isArray(legend.items)) {
    return;
  }
  const kept = legend.items.filter(
    (item) => !(item && typeof item === 'object' && (item as { id?: unknown }).id === id),
  );
  if (kept.length === legend.items.length) {
    return;
  }
  record.legend = { collapsed: legend.collapsed === true, items: kept };
  await document.write(`${JSON.stringify(record, null, 2)}\n`, '删除图例条目');
}

/** 图例：记住展开/折叠 */
async function setLegendCollapsed(document: BoardDocument, collapsed: unknown): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }
  const record = parsed as Record<string, unknown>;
  const legend = record.legend as { collapsed?: unknown; items?: unknown } | undefined;
  const next = collapsed === true;
  if (legend && legend.collapsed === next) {
    return;
  }
  record.legend = {
    collapsed: next,
    items: legend && Array.isArray(legend.items) ? legend.items : [],
  };
  await document.write(`${JSON.stringify(record, null, 2)}\n`, '图例展开状态');
}

/** 常见扩展名 → 语言 id（只用于展示和后续分析，不保证完整） */
const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  jsx: 'javascriptreact',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  json: 'json',
  jsonc: 'jsonc',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  vue: 'vue',
  svelte: 'svelte',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  lua: 'lua',
  dart: 'dart',
  scala: 'scala',
};

function languageForPath(path: string): string {
  const trimmed = path.split(/[?#]/)[0] ?? path;
  const dot = trimmed.lastIndexOf('.');
  const ext = dot >= 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
  return LANGUAGE_BY_EXT[ext] ?? '';
}

/** 判断用户输入的路径是不是绝对路径（兼容 Windows 盘符与 POSIX） */
function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\');
}

/**
 * 代码链接的路径解析：把同一段文本依次当作
 * ① 相对画板文件 ② 相对项目根（多根工作区会试所有根，也支持"文件夹名/..."）③ 绝对路径
 * 哪个能打开就用哪个。
 */
async function resolveCodePath(
  document: BoardDocument,
  rawPath: string,
): Promise<vscode.TextDocument | null> {
  const normalized = rawPath.replace(/\\/g, '/');
  const candidates: vscode.Uri[] = [];
  const push = (uri: vscode.Uri): void => {
    if (!candidates.some((item) => item.toString() === uri.toString())) {
      candidates.push(uri);
    }
  };

  if (!isAbsolutePath(normalized)) {
    // ① 相对画板文件
    push(vscode.Uri.joinPath(document.uri, '..', normalized));

    // ② 相对项目根（多根工作区逐个试；"文件夹名/路径"会先剥掉前缀）
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const prefix = folder.name + '/';
      if (normalized.startsWith(prefix)) {
        push(vscode.Uri.joinPath(folder.uri, normalized.slice(prefix.length)));
      }
      push(vscode.Uri.joinPath(folder.uri, normalized));
    }
  }

  // ③ 绝对路径
  if (isAbsolutePath(normalized)) {
    push(vscode.Uri.file(normalized));
  }

  for (const candidate of candidates) {
    try {
      return await vscode.workspace.openTextDocument(candidate);
    } catch {
      // 试下一个
    }
  }
  return null;
}

/** 重新分析便签代码链接指向的单行，把 refs 和功能菜单回传给 webview */
export async function reanalyzeNote(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  id: unknown,
  silent = false,
): Promise<void> {
  const toast = (text: string): void => {
    if (!silent) {
      void panel.webview.postMessage({ type: 'toast', text });
    }
  };

  if (typeof id !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    toast('画板内容不是合法 JSON，暂时不能分析');
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const notes = Array.isArray((raw as { notes?: unknown }).notes)
    ? ((raw as { notes: Array<Record<string, unknown>> }).notes)
    : [];
  const note = notes.find((item) => item && typeof item === 'object' && item.id === id);
  if (!note) {
    toast('找不到这张便签（可能已经删除）');
    return;
  }
  const link = normalizeCodeLink((note as { codeLink?: unknown }).codeLink);
  if (!link) {
    toast('这张便签还没有代码链接');
    return;
  }

  const textDocument = await resolveCodePath(document, link.path);
  if (!textDocument) {
    toast('打不开 ' + link.path + '：相对画板、相对项目根、绝对路径都没有找到这个文件');
    return;
  }

  const lineIndex = Math.max(0, Math.min(textDocument.lineCount - 1, link.line - 1));
  const lineText = textDocument.lineAt(lineIndex).text;
  try {
    const analysis = await analyzeLineWithSemantics(
      textDocument,
      lineIndex,
      textDocument.languageId,
    );
    const adapter = getLanguageAdapter(textDocument.languageId);
    const actions = adapter ? buildMenuActions(adapter.features, analysis.refs) : [];
    void panel.webview.postMessage({
      type: 'noteAnalysis',
      id,
      path: link.path,
      line: lineIndex + 1,
      language: textDocument.languageId,
      lineText,
      refs: analysis.refs,
      incomplete: analysis.incomplete,
      actions,
      silent,
    });
  } catch (error) {
    toast('分析失败：' + String(error));
  }
}

/** 对所有带 codeLink 的便签各做一次单行分析 */
export async function reanalyzeAllNotes(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    void panel.webview.postMessage({ type: 'toast', text: '画板内容不是合法 JSON' });
    return;
  }
  const notes = Array.isArray((raw as { notes?: unknown })?.notes)
    ? ((raw as { notes: Array<Record<string, unknown>> }).notes)
    : [];
  const ids: string[] = [];
  for (const note of notes) {
    if (!note || typeof note !== 'object' || typeof note.id !== 'string') {
      continue;
    }
    if (normalizeCodeLink((note as { codeLink?: unknown }).codeLink)) {
      ids.push(note.id);
    }
  }

  if (ids.length === 0) {
    void panel.webview.postMessage({
      type: 'toast',
      text: '没有带代码链接的便签',
    });
    return;
  }

  for (const id of ids) {
    await reanalyzeNote(document, panel, id, true);
  }
  void panel.webview.postMessage({
    type: 'toast',
    text: `已重新分析 ${ids.length} 张便签`,
  });
}

/** 执行便签右键菜单：provider 负责反复调语言功能、算位置、写板 */
export async function runNoteFeature(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  id: unknown,
  menuId: unknown,
  symbolRaw: unknown,
  layoutRaw?: unknown,
): Promise<void> {
  if (typeof id !== 'string' || typeof menuId !== 'string') {
    return;
  }
  const menu = MENU_FEATURES.find((item) => item.id === menuId);
  if (!menu) {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const notes = Array.isArray((raw as { notes?: unknown }).notes)
    ? ((raw as { notes: Array<Record<string, unknown>> }).notes)
    : [];
  const note = notes.find((item) => item && typeof item === 'object' && item.id === id);
  if (!note) {
    return;
  }
  const link = normalizeCodeLink((note as { codeLink?: unknown }).codeLink);
  if (!link) {
    return;
  }

  const sourceDocument = await resolveCodePath(document, link.path);
  if (!sourceDocument) {
    return;
  }
  const adapter = getLanguageAdapter(sourceDocument.languageId);
  const languageFeature = adapter?.features.find(
    (feature) => feature.id === menu.languageFeature,
  );
  if (!languageFeature) {
    return;
  }

  const symbol =
    symbolRaw && typeof symbolRaw === 'object'
      ? (symbolRaw as FeatureSymbol)
      : undefined;
  if (menu.scope === 'symbol' && !symbol) {
    return;
  }

  const sourceLocation = {
    path: link.path,
    line: link.line,
    column: link.column,
    language: sourceDocument.languageId,
  };
  const firstLocations = await runLanguageFeature(
    sourceDocument.languageId,
    menu.languageFeature,
    symbol,
    {
      documentUri: sourceDocument.uri.toString(),
      location: sourceLocation,
      text: sourceDocument.getText(),
    },
  );

  if (firstLocations.length === 0) {
    return;
  }

  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.notes)) {
    record.notes = [];
  }
  if (!Array.isArray(record.ghostArrows)) {
    record.ghostArrows = [];
  }
  const boardNotes = record.notes as Array<Record<string, unknown>>;
  const boardArrows = record.ghostArrows as Array<Record<string, unknown>>;
  const settings = readNotePlacement();

  // 优先用 webview 实测的便签矩形；没有就按模型坐标 + 估高兜底
  const layout = new Map<string, PlacementNote>();
  if (Array.isArray(layoutRaw)) {
    for (const item of layoutRaw) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const rect = item as {
        id?: unknown;
        x?: unknown;
        y?: unknown;
        w?: unknown;
        h?: unknown;
      };
      if (
        typeof rect.id !== 'string' ||
        typeof rect.x !== 'number' ||
        typeof rect.y !== 'number' ||
        typeof rect.w !== 'number' ||
        typeof rect.h !== 'number' ||
        !Number.isFinite(rect.x) ||
        !Number.isFinite(rect.y) ||
        !Number.isFinite(rect.w) ||
        !Number.isFinite(rect.h) ||
        rect.h <= 0
      ) {
        continue;
      }
      layout.set(rect.id, {
        id: rect.id,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
      });
    }
  }
  for (const boardNote of boardNotes) {
    const noteId = typeof boardNote.id === 'string' ? boardNote.id : '';
    if (!noteId || layout.has(noteId)) {
      continue;
    }
    layout.set(noteId, {
      id: noteId,
      x: Number(boardNote.x) || 0,
      y: Number(boardNote.y) || 0,
      w: Number(boardNote.w) || DEFAULT_NOTE_WIDTH,
      h: 160,
    });
  }

  const parentOf = new Map<string, string>();
  const ambiguousParents = new Set<string>();
  for (const arrow of boardArrows) {
    const from = typeof arrow.from === 'string' ? arrow.from : '';
    const to = typeof arrow.to === 'string' ? arrow.to : '';
    if (!from || !to) {
      continue;
    }
    const previous = parentOf.get(to);
    if (previous && previous !== from) {
      ambiguousParents.add(to);
    } else {
      parentOf.set(to, from);
    }
  }
  // 多入度时没有唯一的“父便签”，方向选择回退默认向下
  for (const ambiguous of ambiguousParents) {
    parentOf.delete(ambiguous);
  }

  const queue: Array<{ location: (typeof firstLocations)[number]; parentId: string }> =
    firstLocations.map((location) => ({ location, parentId: id }));
  const visited = new Set<string>();
  const createdIds: string[] = [];
  const documentCache = new Map<string, vscode.TextDocument>([[link.path, sourceDocument]]);
  const maxNotes = 64;

  while (queue.length > 0 && createdIds.length < maxNotes) {
    const item = queue.shift();
    if (!item) {
      break;
    }
    const location = item.location;
    const key = `${location.path}:${location.line}:${location.column}`;
    if (visited.has(key)) {
      continue;
    }
    visited.add(key);

    const locationPath = location.path || link.path;
    let targetDocument = documentCache.get(locationPath);
    if (!targetDocument) {
      targetDocument = (await resolveCodePath(document, locationPath)) ?? undefined;
      if (targetDocument) {
        documentCache.set(locationPath, targetDocument);
      }
    }
    if (!targetDocument) {
      continue;
    }

    const lineIndex = Math.max(
      0,
      Math.min(targetDocument.lineCount - 1, location.line - 1),
    );
    const lineText = targetDocument.lineAt(lineIndex).text;
    const parentRect =
      layout.get(item.parentId) ??
      layout.get(id) ?? {
        id: item.parentId,
        x: Number(note.x) || 0,
        y: Number(note.y) || 0,
        w: Number(note.w) || DEFAULT_NOTE_WIDTH,
        h: 160,
      };
    const position = placeAvoiding(
      parentRect,
      { w: DEFAULT_NOTE_WIDTH, h: 160 },
      settings.processDirection,
      settings.spacing,
      [...layout.values()],
      parentOf,
    );
    const newId =
      globalThis.crypto?.randomUUID?.() ??
      `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    boardNotes.push({
      id: newId,
      x: round1(position.x),
      y: round1(position.y),
      w: DEFAULT_NOTE_WIDTH,
      color: typeof note.color === 'string' ? note.color : 'yellow',
      tint: '',
      text: lineText,
      title: '',
      caption: '',
      tags: [],
      codeLink: {
        path: locationPath,
        line: location.line,
        column: location.column,
        language: location.language || targetDocument.languageId,
        symbol: '',
        symbols: [],
      },
    });

    const ghostArrowId =
      globalThis.crypto?.randomUUID?.() ??
      `ghost-arrow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    boardArrows.push({
      id: ghostArrowId,
      from: item.parentId,
      to: newId,
      shape: 'straight',
    });
    createdIds.push(newId);
    layout.set(newId, {
      id: newId,
      x: position.x,
      y: position.y,
      w: DEFAULT_NOTE_WIDTH,
      h: 160,
    });
    parentOf.set(newId, item.parentId);

    if (menu.repeat) {
      const nextLocations = await runLanguageFeature(
        targetDocument.languageId,
        menu.languageFeature,
        symbol,
        {
          documentUri: targetDocument.uri.toString(),
          location: {
            path: locationPath,
            line: location.line,
            column: location.column,
            language: targetDocument.languageId,
          },
          text: targetDocument.getText(),
        },
      );
      for (const next of nextLocations) {
        queue.push({ location: next, parentId: newId });
      }
    }
  }

  if (createdIds.length === 0) {
    return;
  }

  const treeNoteIds = new Set(
    boardNotes
      .map((itemNote) => (typeof itemNote.id === 'string' ? itemNote.id : ''))
      .filter(Boolean),
  );
  const ghostTrees = rebuildGhostTrees(
    boardArrows as unknown as BoardGhostArrow[],
    treeNoteIds,
  );
  if (ghostTrees.length > 0) {
    record.ghostTrees = ghostTrees;
  } else {
    delete record.ghostTrees;
  }

  await replaceRaw(document, record);
  void panel.webview.postMessage({
    type: 'toast',
    text: `已生成 ${createdIds.length} 张便签和幽灵箭头`,
  });
  for (const newId of createdIds) {
    await reanalyzeNote(document, panel, newId);
  }
}

/** 画板里的代码链接能不能跳（不能跳就用 toast 告诉用户） */
export async function openCodeLink(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  id: unknown,
): Promise<void> {
  const toast = (text: string): void => {
    void panel.webview.postMessage({ type: 'toast', text });
  };

  if (typeof id !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    toast('画板内容不是合法 JSON，暂时不能跳转');
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const notes = Array.isArray((raw as { notes?: unknown }).notes)
    ? ((raw as { notes: Array<Record<string, unknown>> }).notes)
    : [];
  const note = notes.find((item) => item && typeof item === 'object' && item.id === id);
  if (!note) {
    toast('找不到这张便签（可能已经删除）');
    return;
  }
  const link = normalizeCodeLink((note as { codeLink?: unknown }).codeLink);
  if (!link) {
    toast('这张便签还没有代码链接');
    return;
  }

  const textDocument = await resolveCodePath(document, link.path);
  if (!textDocument) {
    toast('打不开 ' + link.path + '：相对画板、相对项目根、绝对路径都没有找到这个文件');
    return;
  }

  if (link.line > textDocument.lineCount) {
    toast(`${link.path} 只有 ${textDocument.lineCount} 行，找不到第 ${link.line} 行`);
    return;
  }

  const lineIndex = Math.max(0, Math.min(link.line - 1, textDocument.lineCount - 1));
  const lineText = textDocument.lineAt(lineIndex).text;
  const columnIndex = Math.max(0, Math.min(link.column - 1, lineText.length));
  const position = new vscode.Position(lineIndex, columnIndex);
  const selection = new vscode.Selection(position, position);

  // 打开方式：split = 旁边分屏（半个窗口）；tab = 当前组里新开标签页（占满窗口）
  const openMode = vscode.workspace
    .getConfiguration('nickelCodeNotes')
    .get<string>('codeLink.openMode', 'split');
  const beside = openMode !== 'tab';
  const editor = await vscode.window.showTextDocument(textDocument, {
    selection,
    viewColumn: beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
    preserveFocus: false,
    // 分屏用预览页签，反复跳转不会堆一地；占满窗口时开普通页签，避免把画板顶掉
    preview: beside,
  });
  editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);

  const decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
  });
  editor.setDecorations(decoration, [textDocument.lineAt(lineIndex).range]);
  setTimeout(() => {
    editor.setDecorations(decoration, []);
    decoration.dispose();
  }, 1600);
}

/** 手绘：追加一条笔画 */
async function addInkStroke(document: BoardDocument, raw: unknown): Promise<void> {
  const stroke = normalizeInkStroke(raw);
  if (!stroke) {
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }

  const record = parsed as Record<string, unknown>;
  const list = Array.isArray(record.ink) ? record.ink : [];
  record.ink = [...list, stroke];

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '手绘');
}

/** 手绘：删除若干条笔画（橡皮） */
async function removeInkStrokes(document: BoardDocument, ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || ids.length === 0) {
    return;
  }
  const wanted = new Set(ids.filter((id): id is string => typeof id === 'string'));
  if (wanted.size === 0) {
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return;
  }

  const record = parsed as Record<string, unknown>;
  const list = Array.isArray(record.ink) ? record.ink : [];
  const kept = list.filter((item) => {
    if (!item || typeof item !== 'object') {
      return true;
    }
    const id = (item as { id?: unknown }).id;
    return !(typeof id === 'string' && wanted.has(id));
  });
  if (kept.length === list.length) {
    return;
  }
  record.ink = kept;

  await document.write(`${JSON.stringify(record, null, 2)}\n`, '擦除手绘');
}

/** 坐标保留一位小数：拖拽时像素级精度没意义，也避免浮点噪声写进文件 */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 图片数据的形状校验：不完整就当没有 */
function normalizeImage(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as {
    mime?: unknown;
    width?: unknown;
    height?: unknown;
    data?: unknown;
    full?: unknown;
  };

  if (
    typeof raw.data !== 'string' ||
    !raw.data ||
    typeof raw.mime !== 'string' ||
    !/^image\/(?:png|jpeg|webp)$/.test(raw.mime) ||
    typeof raw.width !== 'number' ||
    typeof raw.height !== 'number' ||
    !(raw.width > 0) ||
    !(raw.height > 0)
  ) {
    return undefined;
  }

  const image: Record<string, unknown> = {
    mime: raw.mime,
    width: Math.round(raw.width),
    height: Math.round(raw.height),
    data: raw.data,
  };

  const full = raw.full as { mime?: unknown; width?: unknown; height?: unknown; data?: unknown } | undefined;
  if (
    full &&
    typeof full.data === 'string' &&
    full.data &&
    typeof full.width === 'number' &&
    full.width > 0 &&
    typeof full.height === 'number' &&
    full.height > 0
  ) {
    image.full = {
      mime:
        typeof full.mime === 'string' && /^image\/(?:png|jpeg|webp)$/.test(full.mime)
          ? full.mime
          : raw.mime,
      width: Math.round(full.width),
      height: Math.round(full.height),
      data: full.data,
    };
  }

  return image;
}

/** 附属标签的形状校验；不是数组就返回 undefined（表示这次不改） */
function normalizeTags(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const tags: Record<string, unknown>[] = [];
  for (const raw of value) {
    if (tags.length >= 12) {
      break;
    }
    if (raw === null || typeof raw !== 'object') {
      continue;
    }

    const tag = raw as { id?: unknown; text?: unknown; color?: unknown; side?: unknown };
    if (typeof tag.text !== 'string' || !tag.text.trim()) {
      continue;
    }

    const side = tag.side === 'left' || tag.side === 'bottom' ? tag.side : 'right';
    const color =
      typeof tag.color === 'string' && /^#[0-9a-f]{6}$/i.test(tag.color) ? tag.color : '#d9d4c5';

    tags.push({
      id: typeof tag.id === 'string' && tag.id ? tag.id : `tag-${tags.length + 1}`,
      text: tag.text.trim().slice(0, 40),
      color,
      side,
      kind: 'label',
    });
  }

  return tags;
}

/** 单张源图的体积上限：再大就会让 webview 解码卡死 */
const MAX_SOURCE_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * 打开系统文件对话框选一张图片，读成 data URL 交给页面。
 * 压缩在页面里用 canvas 做（扩展侧没有图像编解码，也不想引依赖）。
 */
async function pickImage(panel: vscode.WebviewPanel, id: unknown): Promise<void> {
  if (typeof id !== 'string') {
    return;
  }

  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    openLabel: '用作便签图片',
    filters: { 图片: ['png', 'jpg', 'jpeg', 'webp'] },
  });

  if (!picked || picked.length === 0) {
    void panel.webview.postMessage({ type: 'imagePicked', id, ok: false });
    return;
  }

  const bytes = await vscode.workspace.fs.readFile(picked[0]);
  if (bytes.byteLength > MAX_SOURCE_IMAGE_BYTES) {
    void vscode.window.showErrorMessage('图片太大（超过 25MB），请先压缩后再试。');
    void panel.webview.postMessage({ type: 'imagePicked', id, ok: false });
    return;
  }

  const file = picked[0].fsPath.toLowerCase();
  const mime = file.endsWith('.png')
    ? 'image/png'
    : file.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';

  const base64 = Buffer.from(bytes).toString('base64');
  // 原图进文件的二进制段；页面只负责算出显示用的压缩版本
  pendingOriginals.set(id, { mime, base64 });
  void panel.webview.postMessage({ type: 'imagePicked', id, ok: true, dataUrl: `data:${mime};base64,${base64}` });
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
async function replaceRaw(document: BoardDocument, raw: object): Promise<void> {
  await document.write(`${JSON.stringify(raw, null, 2)}\n`, '编辑便签板');
}

/**
 * 画布右键新建便签。id 由页面生成并随消息带过来，
 * 这样页面能在下一次渲染后立刻定位到新元素（用于自动打开编辑弹窗）。
 */
async function addNote(
  document: BoardDocument,
  id: unknown,
  x: unknown,
  y: unknown,
  kind?: unknown,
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

  const isTable = kind === 'table';
  const isPhoto = kind === 'photo';
  const isTodo = kind === 'todo';
  const isAnnotation = kind === 'annotation';
  const isShader = kind === 'shader';
  // 待办 / 注释便签和普通便签同构，只是换 kind，好让它们单独取纸张/图钉
  const template = isTable
    ? '| 列 1 | 列 2 |\n| --- | --- |\n|  |  |\n'
    : isTodo
      ? '- [ ] 第一项\n- [ ] 第二项\n'
      : isShader
        ? 'void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n  vec2 uv = fragCoord / iResolution.xy;\n  vec3 col = 0.5 + 0.5 * cos(iTime + uv.xyx + vec3(0.0, 2.0, 4.0));\n  fragColor = vec4(col, 1.0);\n}\n'
        : '';

  notes.push({
    id,
    x: round1(x),
    y: round1(y),
    w: 220,
    color: 'yellow',
    text: template,
    ...(isTable ? { kind: 'table' } : {}),
    ...(isPhoto ? { kind: 'photo' } : {}),
    ...(isTodo ? { kind: 'todo' } : {}),
    ...(isAnnotation ? { kind: 'annotation' } : {}),
    ...(isShader ? { kind: 'shader' } : {}),
  });
  await replaceRaw(document, record);
}

/**
 * 整组提交坐标：便签和图钉统一按 id 匹配，只改命中的那些。
 * 一次 replaceRaw = 一个撤销步，所以整组拖动和单张拖动一样只占一步。
 */
async function moveItems(document: BoardDocument, items: unknown): Promise<void> {
  if (!Array.isArray(items)) {
    return;
  }

  const wanted = new Map<string, { x: number; y: number }>();
  for (const item of items) {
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

  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as { notes?: unknown; pins?: unknown };
  let changed = false;

  const apply = (list: unknown): void => {
    if (!Array.isArray(list)) {
      return;
    }
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') {
        continue;
      }
      const target = wanted.get(String((entry as { id?: unknown }).id));
      if (!target) {
        continue;
      }
      const holder = entry as { x?: unknown; y?: unknown };
      if (holder.x !== target.x || holder.y !== target.y) {
        holder.x = target.x;
        holder.y = target.y;
        changed = true;
      }
    }
  };

  apply(record.notes);
  apply(record.pins);

  if (changed) {
    await replaceRaw(document, raw);
  }
}

/** 批量删除便签与图钉（右键「全部删除」） */
export async function deleteItems(document: BoardDocument, ids: unknown): Promise<void> {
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

  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as {
    notes?: unknown;
    pins?: unknown;
    ropes?: unknown;
    ink?: unknown;
    ghostArrows?: unknown;
    ghostTrees?: unknown;
  };
  let changed = false;

  // 记下被删便签的位置：绑定的荧光笔要换成世界坐标后留在原地
  const removedNotes = new Map<string, { x: number; y: number }>();
  if (Array.isArray(record.notes)) {
    for (const note of record.notes) {
      if (!note || typeof note !== 'object') {
        continue;
      }
      const item = note as { id?: unknown; x?: unknown; y?: unknown };
      if (typeof item.id === 'string' && wanted.has(item.id)) {
        removedNotes.set(item.id, {
          x: typeof item.x === 'number' ? item.x : 0,
          y: typeof item.y === 'number' ? item.y : 0,
        });
      }
    }
  }

  const keep = (list: unknown): unknown[] | undefined => {
    if (!Array.isArray(list)) {
      return undefined;
    }
    const kept = list.filter(
      (entry) => !(entry !== null && typeof entry === 'object' && wanted.has(String((entry as { id?: unknown }).id))),
    );
    if (kept.length !== list.length) {
      changed = true;
    }
    return kept;
  };

  const notes = keep(record.notes);
  const pins = keep(record.pins);
  const ropes = keep(record.ropes);

  // 幽灵箭头依附于便签：端点被删后箭头必须一起删，然后重算生成森林
  let ghostArrows: BoardGhostArrow[] | null = null;
  if (Array.isArray(record.ghostArrows)) {
    const kept = record.ghostArrows.filter((entry) => {
      if (!entry || typeof entry !== 'object') {
        return false;
      }
      const arrow = entry as { from?: unknown; to?: unknown };
      return !(
        typeof arrow.from === 'string' &&
        wanted.has(arrow.from)
      ) && !(
        typeof arrow.to === 'string' &&
        wanted.has(arrow.to)
      );
    }) as BoardGhostArrow[];
    if (kept.length !== record.ghostArrows.length) {
      changed = true;
    }
    ghostArrows = kept;
  }

  // 手绘笔画：先算出保留列表，再统一决定要不要写回
  let ink = Array.isArray(record.ink) ? (record.ink as Array<Record<string, unknown>>) : null;
  if (ink) {
    const kept = ink.filter(
      (entry) =>
        !(entry !== null && typeof entry === 'object' && wanted.has(String((entry as { id?: unknown }).id))),
    );
    if (kept.length !== ink.length) {
      changed = true;
      ink = kept;
    }

    // 荧光笔解绑：坐标从「相对便签」换成「世界坐标」，留在原地
    if (removedNotes.size > 0) {
      for (const stroke of ink) {
        if (!stroke || typeof stroke !== 'object') {
          continue;
        }
        const item = stroke as { noteId?: unknown; points?: unknown };
        if (typeof item.noteId !== 'string') {
          continue;
        }
        const origin = removedNotes.get(item.noteId);
        if (!origin || !Array.isArray(item.points)) {
          continue;
        }
        item.points = item.points.map((value, index) =>
          Math.round(((typeof value === 'number' ? value : 0) + (index % 2 === 0 ? origin.x : origin.y)) * 10) / 10,
        );
        delete item.noteId;
        changed = true;
      }
    }
  }

  if (!changed) {
    return;
  }

  if (notes) {
    record.notes = notes;
  }
  if (pins) {
    record.pins = pins;
  }
  if (ropes) {
    record.ropes = ropes;
  }
  if (ink) {
    record.ink = ink;
  }

  if (ghostArrows) {
    const currentNotes = Array.isArray(record.notes) ? record.notes : [];
    const remainingNoteIds = new Set(
      currentNotes
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map((entry) => (typeof entry.id === 'string' ? entry.id : ''))
        .filter(Boolean),
    );
    const keptArrows = ghostArrows.filter(
      (arrow) => remainingNoteIds.has(arrow.from) && remainingNoteIds.has(arrow.to),
    );
    if (keptArrows.length !== ghostArrows.length) {
      changed = true;
    }
    if (keptArrows.length > 0) {
      record.ghostArrows = keptArrows;
      const trees = rebuildGhostTrees(keptArrows, remainingNoteIds);
      if (trees.length > 0) {
        record.ghostTrees = trees;
      } else {
        delete record.ghostTrees;
      }
    } else {
      delete record.ghostArrows;
      delete record.ghostTrees;
    }
  } else if (record.ghostTrees !== undefined) {
    delete record.ghostTrees;
  }

  await replaceRaw(document, record);
}

/**
 * 按生成方向剪枝：点击的箭头 from 保留，to 及其所有后代便签/箭头删除。
 * 删除后重新计算生成森林；断开的子树会自动成为新的树。
 */
export async function pruneGhostArrow(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  arrowId: unknown,
): Promise<void> {
  if (typeof arrowId !== 'string') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as {
    notes?: unknown;
    ghostArrows?: unknown;
    ghostTrees?: unknown;
  };
  if (!Array.isArray(record.notes) || !Array.isArray(record.ghostArrows)) {
    return;
  }

  const arrows = record.ghostArrows as BoardGhostArrow[];
  const clicked = arrows.find((arrow) => arrow.id === arrowId);
  if (!clicked) {
    return;
  }

  const outgoing = new Map<string, BoardGhostArrow[]>();
  for (const arrow of arrows) {
    const list = outgoing.get(arrow.from);
    if (list) {
      list.push(arrow);
    } else {
      outgoing.set(arrow.from, [arrow]);
    }
  }

  const branchNotes = new Set<string>();
  const branchArrows = new Set<string>([clicked.id]);
  const stack = [clicked.to];
  while (stack.length > 0) {
    const noteId = stack.pop() as string;
    if (branchNotes.has(noteId)) {
      continue;
    }
    branchNotes.add(noteId);
    for (const arrow of outgoing.get(noteId) ?? []) {
      branchArrows.add(arrow.id);
      if (!branchNotes.has(arrow.to)) {
        stack.push(arrow.to);
      }
    }
  }

  const notes = record.notes as Array<Record<string, unknown>>;
  const keptNotes = notes.filter(
    (note) => !(note && typeof note === 'object' && branchNotes.has(String(note.id))),
  );
  const keptArrows = arrows.filter(
    (arrow) =>
      !branchArrows.has(arrow.id) &&
      !branchNotes.has(arrow.from) &&
      !branchNotes.has(arrow.to),
  );

  record.notes = keptNotes;
  if (keptArrows.length > 0) {
    record.ghostArrows = keptArrows;
    const noteIds = new Set(
      keptNotes
        .map((note) => (note && typeof note === 'object' && typeof note.id === 'string' ? note.id : ''))
        .filter(Boolean),
    );
    record.ghostTrees = rebuildGhostTrees(keptArrows, noteIds);
  } else {
    delete record.ghostArrows;
    delete record.ghostTrees;
  }

  await replaceRaw(document, record);
  void panel.webview.postMessage({
    type: 'toast',
    text: `已剪枝：删除 ${branchNotes.size} 张便签`,
  });
}

/** 删除一条幽灵箭头并重算生成森林；返回是否真的删掉了 */
function detachGhostArrow(record: Record<string, unknown>, arrowId: string): boolean {
  if (!Array.isArray(record.ghostArrows)) {
    return false;
  }
  const arrows = record.ghostArrows as BoardGhostArrow[];
  const kept = arrows.filter((arrow) => arrow.id !== arrowId);
  if (kept.length === arrows.length) {
    return false;
  }

  if (kept.length > 0) {
    record.ghostArrows = kept;
    const notes = Array.isArray(record.notes)
      ? (record.notes as Array<Record<string, unknown>>)
      : [];
    const noteIds = new Set(
      notes
        .map((note) => (typeof note.id === 'string' ? note.id : ''))
        .filter(Boolean),
    );
    const trees = rebuildGhostTrees(kept, noteIds);
    if (trees.length > 0) {
      record.ghostTrees = trees;
    } else {
      delete record.ghostTrees;
    }
  } else {
    delete record.ghostArrows;
    delete record.ghostTrees;
  }
  return true;
}

/** 塌缩：删除便签，用父节点/子节点重新连接；歧义时只提示不写板 */
export async function collapseGhostNote(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  noteId: unknown,
): Promise<void> {
  if (typeof noteId !== 'string') {
    return;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.notes) || !Array.isArray(record.ghostArrows)) {
    return;
  }
  const notes = record.notes as Array<Record<string, unknown>>;
  if (!notes.some((note) => note && typeof note === 'object' && note.id === noteId)) {
    return;
  }

  const arrows = record.ghostArrows as BoardGhostArrow[];
  const incoming = arrows.filter((arrow) => arrow.to === noteId);
  const outgoing = arrows.filter((arrow) => arrow.from === noteId);

  const toast = (text: string): void => {
    void panel.webview.postMessage({ type: 'toast', text });
  };

  // 只有两侧都分叉时才无法无歧义地选择连接对象；单父/单子都允许
  if (incoming.length > 1 && outgoing.length > 1) {
    toast('无法塌缩：该便签的父节点和子节点都不止一个');
    return;
  }
  if (incoming.length === 0 && outgoing.length > 1) {
    toast('无法塌缩：该根便签有多个子节点，移除后树会分裂');
    return;
  }

  const parentIds = incoming.map((arrow) => arrow.from);
  const keptArrows = arrows.filter(
    (arrow) => arrow.from !== noteId && arrow.to !== noteId,
  );
  if (parentIds.length > 0) {
    const existing = new Set(
      keptArrows.map((arrow) => `${arrow.from}\u0000${arrow.to}`),
    );
    for (const parentId of parentIds) {
      for (const child of outgoing) {
        const key = `${parentId}\u0000${child.to}`;
        if (existing.has(key)) {
          continue;
        }
        existing.add(key);
        keptArrows.push({
          id:
            globalThis.crypto?.randomUUID?.() ??
            `ghost-arrow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          from: parentId,
          to: child.to,
          shape: child.shape ?? 'straight',
        });
      }
    }
  }

  record.notes = notes.filter((note) => !(note && typeof note === 'object' && note.id === noteId));
  if (keptArrows.length > 0) {
    record.ghostArrows = keptArrows;
    const keptNoteIds = new Set(
      (record.notes as Array<Record<string, unknown>>)
        .map((note) => (note && typeof note === 'object' && typeof note.id === 'string' ? note.id : ''))
        .filter(Boolean),
    );
    record.ghostTrees = rebuildGhostTrees(keptArrows, keptNoteIds);
  } else {
    delete record.ghostArrows;
    delete record.ghostTrees;
  }

  await replaceRaw(document, record);
  toast('已塌缩便签');
}

/** 剪断：只删幽灵箭头，便签保留；森林自动分裂 */
export async function cutGhostArrow(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  arrowId: unknown,
): Promise<void> {
  if (typeof arrowId !== 'string') {
    return;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as Record<string, unknown>;
  if (!detachGhostArrow(record, arrowId)) {
    return;
  }
  await replaceRaw(document, record);
  void panel.webview.postMessage({ type: 'toast', text: '已剪断幽灵箭头' });
}

function numberPoint(value: unknown): { x: number; y: number } | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const point = value as { x?: unknown; y?: unknown };
  if (typeof point.x !== 'number' || typeof point.y !== 'number') {
    return null;
  }
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return null;
  }
  return { x: point.x, y: point.y };
}

function validHex(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}

/** 固化：删幽灵箭头，在原端点建裸图钉并放一条普通箭头 */
export async function solidifyGhostArrow(
  document: BoardDocument,
  panel: vscode.WebviewPanel,
  arrowId: unknown,
  fromRaw: unknown,
  toRaw: unknown,
): Promise<void> {
  if (typeof arrowId !== 'string') {
    return;
  }
  const from = numberPoint(fromRaw);
  const to = numberPoint(toRaw);
  if (!from || !to) {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }
  if (typeof raw !== 'object' || raw === null) {
    return;
  }

  const record = raw as Record<string, unknown>;
  if (!detachGhostArrow(record, arrowId)) {
    return;
  }

  const appearance = readAppearance();
  const clipRope = clipboardPayload?.ropes[0] ?? {};
  const style = ROPE_STYLES.includes(clipRope.style as RopeStyle)
    ? (clipRope.style as RopeStyle)
    : ROPE_STYLES.includes(appearance.arrowStyle as RopeStyle)
      ? (appearance.arrowStyle as RopeStyle)
      : DEFAULT_ROPE_STYLE;
  const color =
    validHex(clipRope.color) ??
    validHex(appearance.arrowColor) ??
    DEFAULT_ROPE_COLOR;
  const accent =
    validHex(clipRope.accent) ??
    validHex(appearance.arrowAccent) ??
    DEFAULT_ROPE_ACCENT;
  const width = Math.round(
    Math.min(
      MAX_ROPE_WIDTH,
      Math.max(
        MIN_ROPE_WIDTH,
        typeof clipRope.width === 'number' && Number.isFinite(clipRope.width)
          ? clipRope.width
          : typeof appearance.arrowWidth === 'number'
            ? appearance.arrowWidth
            : DEFAULT_ROPE_WIDTH,
      ),
    ),
  );
  const head = ROPE_ENDS.includes(clipRope.head as RopeEnd)
    ? (clipRope.head as RopeEnd)
    : ROPE_ENDS.includes(appearance.arrowHead as RopeEnd)
      ? (appearance.arrowHead as RopeEnd)
      : 'none';
  const tail = ROPE_ENDS.includes(clipRope.tail as RopeEnd)
    ? (clipRope.tail as RopeEnd)
    : ROPE_ENDS.includes(appearance.arrowTail as RopeEnd)
      ? (appearance.arrowTail as RopeEnd)
      : 'none';

  const fromPin = createPin(from);
  const toPin = createPin(to);
  if (!Array.isArray(record.pins)) {
    record.pins = [];
  }
  if (!Array.isArray(record.ropes)) {
    record.ropes = [];
  }
  const pins = record.pins as Array<Record<string, unknown>>;
  const ropes = record.ropes as Array<Record<string, unknown>>;
  pins.push({ id: fromPin.id, x: fromPin.x, y: fromPin.y });
  pins.push({ id: toPin.id, x: toPin.x, y: toPin.y });
  ropes.push({
    id:
      globalThis.crypto?.randomUUID?.() ??
      `rope-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    from: { kind: 'pin', id: fromPin.id },
    to: { kind: 'pin', id: toPin.id },
    style,
    color,
    accent,
    width,
    head,
    tail,
  });

  await replaceRaw(document, record);
  void panel.webview.postMessage({ type: 'toast', text: '已固化幽灵箭头' });
}

/**
 * 新建一条绳子。两端都必须是图钉：`pin` 是裸图钉，`note` 是便签顶部那颗（伪图钉）。
 * 样式等字段由页面按「绳子（默认）」设置填好带过来。
 * 同一对图钉之间只保留一条——新的覆盖旧的。
 */
async function addRope(document: BoardDocument, value: unknown): Promise<void> {
  if (value === null || typeof value !== 'object') {
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(document.getText());
  } catch {
    return;
  }

  const rope = value as Record<string, unknown>;
  if (!upsertRope(raw, rope)) {
    return;
  }

  await replaceRaw(document, raw as object);
}

/** 画布右键新建裸图钉（用来挂绳子） */
async function addPin(
  document: BoardDocument,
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
  if (record.pins !== undefined && !Array.isArray(record.pins)) {
    return;
  }
  if (!Array.isArray(record.pins)) {
    record.pins = [];
  }

  const pins = record.pins as Array<Record<string, unknown>>;
  if (pins.some((pin) => pin !== null && typeof pin === 'object' && pin.id === id)) {
    return;
  }

  pins.push({ id, x: round1(x), y: round1(y) });
  await replaceRaw(document, record);
}

/** 改写整页标题与简介；空字符串表示删掉对应字段 */
async function updateTitle(
  document: BoardDocument,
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

  await document.write(
    `${JSON.stringify(record, null, 2)}\n`,
    '编辑标题',
  );
}