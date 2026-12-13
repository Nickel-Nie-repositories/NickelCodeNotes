// @ts-check
/**
 * 画板页面。
 *
 * 职责分成两块：
 * 1. 渲染：把扩展侧推来的 board 画成 DOM；
 * 2. 相机：平移、缩放、聚焦。相机是**纯视图状态**，只存在这个页面里，
 *    不往扩展侧回传（每帧发消息既浪费，也会让文件变脏）。
 *
 * 坐标约定：screen = world * zoom + pan，且 transform-origin 是 0 0。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  /** 共享渲染模块（media/ncnote-render.js），绳子几何/图元都来自它 */
  const RenderKit = window.NcNoteRender;

  const viewportEl = /** @type {HTMLElement} */ (document.getElementById('viewport'));
  const worldEl = /** @type {HTMLElement} */ (document.getElementById('world'));
  // 兜底：如果页面外壳是旧版（没有这两个层），退回到 world，至少不会整页崩掉
  const titleLayerEl = /** @type {HTMLElement} */ (
    document.getElementById('title-layer') ?? worldEl
  );
  const notesLayerEl = /** @type {HTMLElement} */ (
    document.getElementById('notes-layer') ?? worldEl
  );
  // 裸图钉单独一层，放在便签之上
  const pinsLayerEl = /** @type {HTMLElement} */ (
    document.getElementById('pins-layer') ?? worldEl
  );
  // 绳子层：每条绳子各自一个正好包住它的 <svg>，避免 SVG 视口裁剪。旧外壳里是 <svg>，替换掉
  const ropesLayerEl = /** @type {HTMLElement} */ (
    (() => {
      const existing = document.getElementById('ropes-layer');
      if (existing && existing.tagName.toLowerCase() !== 'svg') {
        return existing;
      }
      existing?.remove();
      const div = document.createElement('div');
      div.id = 'ropes-layer';
      worldEl.appendChild(div);
      return div;
    })()
  );
  const ghostArrowLayerEl = /** @type {HTMLElement | null} */ (
    document.getElementById('ghost-arrow-layer')
  );
  const ropeHintEl = /** @type {HTMLElement} */ (    document.getElementById('rope-hint') ??
      (() => {
        const div = document.createElement('div');
        div.className = 'rope-hint';
        div.hidden = true;
        document.body.appendChild(div);
        return div;
      })()
  );
  const ropeCursorEl = /** @type {HTMLElement} */ (
    document.getElementById('rope-cursor') ??
      (() => {
        const div = document.createElement('div');
        div.className = 'rope-cursor';
        div.hidden = true;
        viewportEl.appendChild(div);
        return div;
      })()
  );
  const hudEl = /** @type {HTMLElement} */ (document.getElementById('hud'));
  const errorEl = /** @type {HTMLElement} */ (document.getElementById('error'));
  const dialogEl = /** @type {HTMLElement} */ (document.getElementById('dialog'));
  const backdropEl = /** @type {HTMLElement} */ (document.getElementById('dialog-backdrop'));
  const dialogHeadingEl = /** @type {HTMLElement} */ (document.getElementById('dialog-title'));
  const dialogNameField = /** @type {HTMLElement} */ (document.getElementById('dialog-name-field'));
  const dialogNameLabelEl = /** @type {HTMLElement} */ (document.getElementById('dialog-name-label'));
  const dialogNameEl = /** @type {HTMLInputElement} */ (document.getElementById('dialog-name'));
  const dialogTextField = /** @type {HTMLElement} */ (document.getElementById('dialog-text-field'));
  const dialogTextLabelEl = /** @type {HTMLElement} */ (document.getElementById('dialog-text-label'));
  const dialogTextEl = /** @type {HTMLTextAreaElement} */ (document.getElementById('dialog-text'));
  const dialogDescField = /** @type {HTMLElement} */ (document.getElementById('dialog-desc-field'));
  const dialogDescEl = /** @type {HTMLTextAreaElement} */ (document.getElementById('dialog-desc'));
  const dialogImageField = /** @type {HTMLElement} */ (document.getElementById('dialog-image-field'));
  const dialogPhotoScaleField = /** @type {HTMLElement} */ (document.getElementById('dialog-photo-scale-field'));
  const dialogPhotoScaleEl = /** @type {HTMLSelectElement} */ (document.getElementById('dialog-photo-scale'));
  const dialogImage = /** @type {HTMLElement} */ (document.getElementById('dialog-image'));
  const dialogTagsField = /** @type {HTMLElement} */ (document.getElementById('dialog-tags-field'));
  const dialogColorField = /** @type {HTMLElement} */ (document.getElementById('dialog-color-field'));
  const dialogColorEl = /** @type {HTMLInputElement} */ (document.getElementById('dialog-color'));
  const dialogCodeField = /** @type {HTMLElement} */ (document.getElementById('dialog-code-field'));
  const dialogCodeSummary = /** @type {HTMLElement} */ (document.getElementById('dialog-code-summary'));
  const dialogCodeEditEl = /** @type {HTMLElement} */ (document.getElementById('dialog-code-edit'));
  const codeLinkDialogEl = /** @type {HTMLElement} */ (document.getElementById('code-link-dialog'));
  const codeLinkInputEl = /** @type {HTMLInputElement} */ (document.getElementById('code-link-input'));
  const codeLinkSaveEl = /** @type {HTMLElement} */ (document.getElementById('code-link-save'));
  const codeLinkClearEl = /** @type {HTMLElement} */ (document.getElementById('code-link-clear'));
  const codeLinkCancelEl = /** @type {HTMLElement} */ (document.getElementById('code-link-cancel'));
  const codeLinkBackdropEl = /** @type {HTMLElement} */ (document.getElementById('code-link-backdrop'));
const syntaxDialogEl = /** @type {HTMLElement} */ (document.getElementById('syntax-dialog'));
const syntaxDialogOutputEl = /** @type {HTMLElement} */ (document.getElementById('syntax-dialog-output'));
const syntaxDialogCloseEl = /** @type {HTMLElement} */ (document.getElementById('syntax-dialog-close'));
const syntaxDialogBackdropEl = /** @type {HTMLElement} */ (document.getElementById('syntax-dialog-backdrop'));
const confirmDialogEl = /** @type {HTMLElement} */ (document.getElementById('confirm-dialog'));
const confirmDialogMessageEl = /** @type {HTMLElement} */ (document.getElementById('confirm-dialog-message'));
const confirmDialogOkEl = /** @type {HTMLElement} */ (document.getElementById('confirm-dialog-ok'));
const confirmDialogCancelEl = /** @type {HTMLElement} */ (document.getElementById('confirm-dialog-cancel'));
const confirmDialogBackdropEl = /** @type {HTMLElement} */ (document.getElementById('confirm-dialog-backdrop'));
  const tagDialogEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog'));
  const tagDialogBackdropEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-backdrop'));
  const tagDialogTextEl = /** @type {HTMLInputElement} */ (document.getElementById('tag-dialog-text'));
  const tagDialogColorEl = /** @type {HTMLInputElement} */ (document.getElementById('tag-dialog-color'));
  const tagDialogSaveEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-save'));
  const tagDialogCancelEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-cancel'));
  const inkLayerEl = /** @type {HTMLElement} */ (document.getElementById('ink-layer'));
  const highlightLayerEl = /** @type {HTMLElement} */ (document.getElementById('highlight-layer'));
  const inkSelectLayerEl = /** @type {HTMLElement} */ (document.getElementById('ink-select-layer'));
  const inkBarEl = /** @type {HTMLElement} */ (document.getElementById('ink-bar'));
  const inkEntryEl = /** @type {HTMLElement} */ (document.getElementById('ink-entry'));
  const inkPanelEl = /** @type {HTMLElement} */ (document.getElementById('ink-panel'));
  const pipeEntryEl = /** @type {HTMLElement} */ (document.getElementById('pipe-entry'));
  const pipePanelEl = /** @type {HTMLElement} */ (document.getElementById('pipe-panel'));
  const inkToolsEl = /** @type {HTMLElement} */ (document.getElementById('ink-tools'));
  const inkParamsEl = /** @type {HTMLElement} */ (document.getElementById('ink-params'));
  const inkEraserParamsEl = /** @type {HTMLElement} */ (document.getElementById('ink-eraser-params'));
  const inkDoneEl = /** @type {HTMLElement} */ (document.getElementById('ink-done'));
  const inkEraserDoneEl = /** @type {HTMLElement} */ (document.getElementById('ink-eraser-done'));
  const inkColorInputEl = /** @type {HTMLInputElement} */ (document.getElementById('ink-color-input'));

  const legendEntryEl = document.getElementById('legend-entry');
  const legendPanelEl = document.getElementById('legend-panel');
  const legendListEl = document.getElementById('legend-list');
  const legendEmptyEl = document.getElementById('legend-empty');
  const legendCollapseEl = document.getElementById('legend-collapse');
  const legendDialogEl = document.getElementById('legend-dialog');
  const legendDialogPreviewEl = document.getElementById('legend-dialog-preview');
  const legendDialogNameEl = /** @type {HTMLInputElement} */ (document.getElementById('legend-dialog-name'));
  const legendDialogDescriptionEl = /** @type {HTMLInputElement} */ (document.getElementById('legend-dialog-description'));
  const legendDialogSaveEl = document.getElementById('legend-dialog-save');
  const legendDialogCancelEl = document.getElementById('legend-dialog-cancel');

  const ropeDialogEl = /** @type {HTMLElement} */ (document.getElementById('rope-dialog'));
  const ropeDialogBackdropEl = /** @type {HTMLElement} */ (document.getElementById('rope-dialog-backdrop'));
  const ropeDialogColorEl = /** @type {HTMLInputElement} */ (document.getElementById('rope-dialog-color'));
  const ropeDialogAccentEl = /** @type {HTMLInputElement} */ (document.getElementById('rope-dialog-accent'));
  const ropeDialogStyleEl = /** @type {HTMLSelectElement} */ (document.getElementById('rope-dialog-style'));
  const ropeDialogWidthEl = /** @type {HTMLInputElement} */ (document.getElementById('rope-dialog-width'));
  const ropeDialogWidthValueEl = /** @type {HTMLElement} */ (document.getElementById('rope-dialog-width-value'));
  const ropeDialogHeadEl = /** @type {HTMLSelectElement} */ (document.getElementById('rope-dialog-head'));
  const ropeDialogTailEl = /** @type {HTMLSelectElement} */ (document.getElementById('rope-dialog-tail'));
  const ropeDialogSaveEl = /** @type {HTMLElement} */ (document.getElementById('rope-dialog-save'));
  const ropeDialogCancelEl = /** @type {HTMLElement} */ (document.getElementById('rope-dialog-cancel'));
  const dialogTagsEditEl = /** @type {HTMLElement} */ (document.getElementById('dialog-tags-edit'));
  const dialogTagEditorEl = /** @type {HTMLElement} */ (document.getElementById('dialog-tag-editor'));
  const tagEditorListEl = /** @type {HTMLElement} */ (document.getElementById('tag-editor-list'));
  const tagEditorAddEl = /** @type {HTMLElement} */ (document.getElementById('tag-editor-add'));
  const tagEditorBackEl = /** @type {HTMLElement} */ (document.getElementById('tag-editor-back'));
  const dialogActionsEl = /** @type {HTMLElement} */ (document.getElementById('dialog-actions'));
  const dialogSaveEl = /** @type {HTMLElement} */ (document.getElementById('dialog-save'));
  const dialogResetEl = /** @type {HTMLElement} */ (document.getElementById('dialog-reset'));
  const tipEl = /** @type {HTMLElement} */ (document.getElementById('title-tip'));
  const menuEl = /** @type {HTMLElement} */ (document.getElementById('menu'));
  const marqueeEl = /** @type {HTMLElement} */ (document.getElementById('marquee'));

  /** 网格间距与纹理周期的兜底值（设置里读到之前先用它） */
  const DEFAULT_GRID_CELL = 32;
  const DEFAULT_TEXTURE_SIZE = 16;
  /** 纹理在屏幕上的尺寸范围：太小会摩尔纹，太大就没有质感了 */
  const TEXTURE_MIN = 24;
  const TEXTURE_MAX = 200;
  /** 缩放范围 */
  const MIN_ZOOM = 0.1;
  const MAX_ZOOM = 8;
  /** 触发边缘自动位移的距离（屏幕像素） */
  const EDGE = 56;
  /** 边缘自动位移的最大速度（屏幕像素/秒） */
  const EDGE_SPEED = 900;
  /** 按下后移动超过这个距离就不算「单击」 */
  const CLICK_SLOP = 5;
  /** 拖拽提交门槛：小于它视为手抖，不写文件 */
  const MOVE_SLOP = 2;
  /** 框选矩形小于这个尺寸就当作没在框选（避免单击空白时闪一下） */
  const MARQUEE_MIN = 4;
  /** 单击后延迟聚焦：把这段时间留给可能到来的第二击，避免双击时画面先滑一下 */
  const FOCUS_DELAY = 240;
  /** 双击判定窗口：两次点击的间隔与位移 */
  const DOUBLE_MS = 350;
  const DOUBLE_SLOP = 6;
  /** 悬停多久后冒出标题简介 */
  const TIP_DELAY = 260;

  /** @type {{x:number,y:number,zoom:number}} */
  let camera = { x: 0, y: 0, zoom: 1 };
  /** 相机是否已经从文件初始化过（之后的 render 不能覆盖用户的视角） */
  let cameraReady = false;

  let boardName = '';
  let noteCount = 0;
  let warningCount = 0;
  /** @type {any} 标题栏样式（不含文字） */
  let titleStyle = null;
  let titleText = '';
  let titleDescription = '';
  /** 当前选中的便签 id 集合（纯视图状态，不写进文件） */
  let selectedIds = new Set();
  /** 裸图钉当前样式：round / thumbtack */
  let barePinStyle = 'round';
  /** 新建绳子时用的默认外观（来自「绳子（默认）」这组设置） */
  let ropeDefaults = { style: 'braid', color: '#b98b5e', accent: '#7a5232', width: 5, physics: 'spring' };
  /** 各对象可用的选中效果（与外观面板的枚举一致） */
  const NOTE_SELECTION_STYLES = ['ring', 'dash', 'brackets', 'pulse', 'march', 'sketch', 'scan', 'flow', 'focus'];
  const LINE_SELECTION_STYLES = ['ring', 'pulse', 'scan', 'flow'];
  /** 当前的选中效果样式 */
  let noteSelectionStyle = 'ring';
  let ropeSelectionStyle = 'ring';
  let pinSelectionStyle = 'ring';
  /** 右键「新建箭头」用的默认值（来自「默认箭头」这组设置） */
  let arrowDefaults = {
    style: 'line',
    color: '#d24b4b',
    accent: '#4a8ad2',
    width: 8,
    head: 'triangleFill',
    tail: 'chevron',
  };
  /** 幽灵箭头的全局颜色/宽度（来自设置，不在外观面板） */
  let ghostArrowDefaults = { color: '#8b5cf6', width: 10 };
  /** 灯泡是否打开：控制幽灵箭头可见/可交互 */
  let ghostArrowsVisible = false;
  /** 绳头/绳尾可用的箭头形状（与 format.ts 的白名单保持一致） */
  const ROPE_ENDS = RenderKit.ROPE_ENDS;
  /** 编织麻绳的形状参数（来自「编织麻绳」这组设置） */
  let braidSettings = { curve: 'catenary', sag: 45, rough: 35 };
  /** 条带的形状与光泽（来自「条带」这组设置） */
  let ribbonSettings = { curve: 'catenary', sag: 45, gloss: 45, twist: 45 };
  /** 锁链的下垂形状（来自「锁链」这组设置） */
  let chainSettings = { curve: 'catenary', sag: 45 };
  /** 线缆：光滑圆柱 + 表面高光 */
  let cableSettings = { curve: 'catenary', sag: 45, gloss: 55 };
  /** 双绞线：半透明外壳 + 两股缠绕 */
  let twistedSettings = { curve: 'catenary', sag: 45, pitch: 55 };
  /** 彩带：金属光泽的带子 + 辅色缠绕 */
  let tapeSettings = { curve: 'catenary', sag: 45, gloss: 55 };
  /** 简单线（单色）：下垂 + 虚线疏密 */
  let lineSettings = { curve: 'catenary', sag: 45, dash: 45 };
  /** 双色线：下垂 + 交替周期 + 分段倾斜 */
  let duoSettings = { curve: 'catenary', sag: 45, period: 45, slant: 0 };
  /** 绳子模式：null 表示不在模式里；否则记录已经点选的第一个端点 */
  let ropeMode = null;
  /** 粘贴「绳子」时沿用的样式；下一次结绳用完即清 */
  let ropeTemplate = null;
  /** 扩展宿主是否支持 addRope（老宿主不会下发 rope 默认值）——null 表示还不知道 */
  let hostSupportsRope = null;
  /** 刚发出去、等回执的绳子 id */
  let pendingRopeId = null;
  let pendingRopeTimer = null;
  let toastTimer = null;
  /** 刚新建、等着渲染后选中的对象 id */
  let pendingSelectId = null;
  /** @type {{color:string,image:string,gridCell:number,textureSize:number} | null} */
  let background = null;

  /** @type {number | null} */
  let animation = null;
  /** @type {{pointerId:number, kind:'pan'|'note'|'drag'|'title', lastX:number, lastY:number, moved:number, noteEl:HTMLElement|null, titleEl:HTMLElement|null, grabX:number, grabY:number} | null} */
  let drag = null;
  /** 指针在屏幕上的位置，边缘位移需要它在没有 pointermove 时也持续可用 */
  let pointer = { x: 0, y: 0 };

  /** @type {number} */
  let edgeFrame = 0;
  let edgeLast = 0;

  /** 延迟聚焦的定时器 */
  /** @type {ReturnType<typeof setTimeout> | null} */
  let focusTimer = null;
  /** 上一次「单击」：用于自己维护的双击判定 */
  /** @type {{el: HTMLElement, at: number, x: number, y: number} | null} */
  let lastClick = null;

  /** 弹窗状态 */
  let dialogOpen = false;

/** 便签的“单行分析结果”缓存：noteId → { refs, lineText, ... } */
const noteAnalyses = new Map();
/** 分析完成时生成的功能菜单：noteId → FeatureAction[] */
const noteFeatureActions = new Map();
let pendingSyntaxNoteId = null;
let confirmAction = null;
  /** @type {{kind:'note', el:HTMLElement} | {kind:'title'} | null} */
  let dialogTarget = null;
  /** 右键菜单是否打开 */
  let menuOpen = false;
  /** 新建便签后等待下一次渲染出现的 id（用于自动打开编辑弹窗） */
  let pendingEditId = null;
  /** 拖拽松手后的回弹：只对新渲染出来的元素播一次 */
  let pendingSettle = null;
  /** 元素 → 原始文本；元素每次重渲染会换新，所以随渲染重建 */
  const noteTexts = new WeakMap();

  // ---------- 相机 ----------

  function applyCamera() {
    // 自愈：一旦某个坐标变成 NaN（例如历史 bug 留下的脏值），
    // 非法 CSS 会被浏览器整条丢弃，画面就会「只动一半」，所以先兜底
    if (
      !Number.isFinite(camera.x) ||
      !Number.isFinite(camera.y) ||
      !Number.isFinite(camera.zoom) ||
      camera.zoom <= 0
    ) {
      camera = { x: 0, y: 0, zoom: 1 };
    }

    worldEl.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
    // 供「候选点」之类的界面元素抵消缩放，保持屏幕尺寸恒定
    worldEl.style.setProperty('--cam-zoom', String(camera.zoom));
    updateBackgroundGeometry();
    updatePhotoLod();
  }

  /**
   * 背景是两层瓦片：网格与纹理。
   * 两层都锚在世界坐标里（原点 = 相机位移），网格尺寸随缩放；
   * 纹理的屏幕尺寸夹在 24–200px，缩得很小或放得很大时都不至于糊成一片。
   */
  function updateBackgroundGeometry() {
    const zoom = camera.zoom;
    const cell = (background?.gridCell ?? DEFAULT_GRID_CELL) * zoom;
    const rawTexture = (background?.textureSize ?? DEFAULT_TEXTURE_SIZE) * zoom;
    const texture = Math.min(Math.max(rawTexture, TEXTURE_MIN), TEXTURE_MAX);

    viewportEl.style.backgroundSize = `${cell}px ${cell}px, ${texture}px ${texture}px`;
    viewportEl.style.backgroundPosition = `${camera.x}px ${camera.y}px, ${camera.x}px ${camera.y}px`;
  }

  /** 底色与两层瓦片由扩展侧算好（含网格 SVG），这里只负责贴上去 */
  function applyBackground(next) {
    if (!next) {
      return;
    }
    background = next;
    viewportEl.style.backgroundColor = next.color;
    viewportEl.style.backgroundImage = next.image;
    updateBackgroundGeometry();
  }

  function updateHud() {
    const zoom = Math.round(camera.zoom * 100);
    hudEl.textContent =
      `${boardName} · ${noteCount} 条便签 · ${zoom}%` + (warningCount ? ` · ${warningCount} 个警告` : '');
  }

  function cancelAnimation() {
    if (animation !== null) {
      cancelAnimationFrame(animation);
      animation = null;
    }
  }

  /** 平滑地把相机移到目标位置 */
  function animateCamera(target, duration = 260) {
    cancelAnimation();
    const from = { ...camera };
    const start = performance.now();

    const step = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const k = 1 - Math.pow(1 - t, 3); // easeOutCubic
      camera = {
        x: from.x + (target.x - from.x) * k,
        y: from.y + (target.y - from.y) * k,
        zoom: from.zoom + (target.zoom - from.zoom) * k,
      };
      applyCamera();
      animation = t < 1 ? requestAnimationFrame(step) : null;
    };

    animation = requestAnimationFrame(step);
  }

  // ---------- 渲染 ----------

  // ---------- Markdown（子集） ----------
  //
  // 只认这一套语法：**粗** *斜* `代码` ~~删除~~ # 标题、- 列表 / 1. 列表、
  // > 引用、---、[文字](链接)、| 表格 |。
  // 全程用 createElement / createTextNode 构建，不碰 innerHTML：
  // 用户写进来的 <script> 之类天然是文本，不需要额外的消毒步骤。

  /** 每种便签各自的外观（纸、图钉、位置、阴影、倾斜、卷边、压痕、字体） */
  let noteStyles = {
    text: { paper: 'note', pin: 'pin', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
    table: { paper: 'note', pin: 'pin', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
    photo: { paper: 'photo', pin: 'tape', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
    todo: { paper: 'note', pin: 'pin', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
    annotation: { paper: 'note', pin: 'pin', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
    shader: { paper: 'note', pin: 'pin', pos: 'center', shadow: 'double', rotate: 'slight', press: 'on', font: 'board' },
  };

  /** 附属标签的尺寸（来自「标签」这组设置） */
  let tagWidth = 88;
  let tagHeight = 22;
  let tagGap = 6;
  let tagShape = 'round';
  /** 每次渲染后要重新摆放的标签层 */
  let tagLayers = [];

  /** 图标表：内置的来自扩展侧的 media/icons，文件内嵌的会被合并进来 */
  let iconMap = {};

  /** 语法：`:` + 纯字母 + `:`，例如 :pin: */
  const ICON_SYNTAX = /^:([A-Za-z]+):/;

  /** 把一个图标渲染成行内 SVG；找不到就返回 null（调用方原样输出文本） */
  function renderIcon(name) {
    const icon = iconMap[String(name).toLowerCase()];
    if (!icon || !Array.isArray(icon.parts)) {
      return null;
    }

    const span = document.createElement('span');
    span.className = 'md-icon';
    span.setAttribute('role', 'img');
    span.setAttribute('aria-label', `:${name}:`);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', icon.viewBox);
    svg.setAttribute('aria-hidden', 'true');

    for (const part of icon.parts) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', part.tag);
      for (const [key, value] of Object.entries(part.attrs ?? {})) {
        node.setAttribute(key, value);
      }
      svg.appendChild(node);
    }

    span.appendChild(svg);
    return span;
  }

  /** 只放行这几种协议，其余按纯文本处理 */
  function safeHref(raw) {
    const value = String(raw).trim();
    if (/^(?:https?:|mailto:)/i.test(value)) {
      return value;
    }
    if (value.startsWith('#')) {
      return value;
    }
    return null;
  }

  /** 找 ** 的收尾：连续星号里取最后两颗，这样 ***x*** 能拆成加粗+斜体 */
  function findBoldClose(text, from) {
    let index = from;
    while (index < text.length) {
      if (text[index] !== '*') {
        index += 1;
        continue;
      }
      let end = index;
      while (end < text.length && text[end] === '*') {
        end += 1;
      }
      if (end - index >= 2) {
        return end - 2;
      }
      index = end;
    }
    return -1;
  }

  /** 找单个 * 的收尾（跳过成对的星号） */
  function findItalicClose(text, from) {
    let index = from;
    while (index < text.length) {
      if (text[index] !== '*') {
        index += 1;
        continue;
      }
      let end = index;
      while (end < text.length && text[end] === '*') {
        end += 1;
      }
      if (end - index === 1) {
        return index;
      }
      index = end;
    }
    return -1;
  }

  /** 行内：粗体、斜体、代码、删除线、链接、转义 */
  // ---------- 3×3 仿射/单应矩阵：高档动效的「四角弯曲」用它们算 ----------
  /*
   * 纸是有厚度的平面，拖动时四个角会各自滞后一点，于是整张纸在投影里
   * 变成一个略微歪斜的四边形。把单位正方形映射到任意四边形的变换是
   * 单应（homography），可以用 CSS 的 matrix3d 表达——它支持透视分量，
   * 浏览器会自己做齐次除法，于是文字会跟着纸一起弯。
   * 高档只在拖动过程中启用；松手后由回弹动画收尾。
   */

  /** 3×3 行主序矩阵相乘 */
  function mat3Mul(m, n) {
    return [
      m[0] * n[0] + m[1] * n[3] + m[2] * n[6],
      m[0] * n[1] + m[1] * n[4] + m[2] * n[7],
      m[0] * n[2] + m[1] * n[5] + m[2] * n[8],
      m[3] * n[0] + m[4] * n[3] + m[5] * n[6],
      m[3] * n[1] + m[4] * n[4] + m[5] * n[7],
      m[3] * n[2] + m[4] * n[5] + m[5] * n[8],
      m[6] * n[0] + m[7] * n[3] + m[8] * n[6],
      m[6] * n[1] + m[7] * n[4] + m[8] * n[7],
      m[6] * n[2] + m[7] * n[5] + m[8] * n[8],
    ];
  }

  /** 仿射：x' = a x + b y + c，y' = d x + e y + f */
  function affine3(a, b, c, d, e, f) {
    return [a, b, c, d, e, f, 0, 0, 1];
  }

  function translate3(tx, ty) {
    return affine3(1, 0, tx, 0, 1, ty);
  }

  function rotateAbout3(radians, px, py) {
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return mat3Mul(mat3Mul(translate3(px, py), affine3(cos, -sin, 0, sin, cos, 0)), translate3(-px, -py));
  }

  function scaleAbout3(scale, cx, cy) {
    return mat3Mul(mat3Mul(translate3(cx, cy), affine3(scale, 0, 0, 0, scale, 0)), translate3(-cx, -cy));
  }

  /**
   * 单位正方形 → 四边形（Heckbert 的闭式解），返回行主序单应矩阵。
   * 四点顺序：(0,0) (1,0) (1,1) (0,1)。
   */
  function homography3(quad) {
    const [p0, p1, p2, p3] = quad;
    const dx1 = p1.x - p2.x;
    const dx2 = p3.x - p2.x;
    const dy1 = p1.y - p2.y;
    const dy2 = p3.y - p2.y;
    const sx = p0.x - p1.x + p2.x - p3.x;
    const sy = p0.y - p1.y + p2.y - p3.y;

    const den = dx1 * dy2 - dx2 * dy1;
    let g = 0;
    let h = 0;
    if (Math.abs(den) > 1e-6) {
      g = (sx * dy2 - dx2 * sy) / den;
      h = (dx1 * sy - sx * dy1) / den;
    }

    return [
      p1.x - p0.x + g * p1.x,
      p3.x - p0.x + h * p3.x,
      p0.x,
      p1.y - p0.y + g * p1.y,
      p3.y - p0.y + h * p3.y,
      p0.y,
      g,
      h,
      1,
    ];
  }

  /** 行主序 3×3 → CSS matrix3d（列主序，带透视分量） */
  function toMatrix3d(m) {
    const [a, b, c, d, e, f, g, h] = m;
    return `matrix3d(${a},${d},0,${g},${b},${e},0,${h},0,0,1,0,${c},${f},0,1)`;
  }


  // ---------- 着色器便签 ----------
  /*
   * 一个共享的 WebGL 上下文负责出图：
   *   - 静态帧渲染一次，缓存成 2D canvas，之后每个便签只是把图贴上去；
   *   - 点播放时，只有正在播放的那一张占用上下文、逐帧重绘；
   *   - 编译失败就在便签上显示一个红色感叹号，不做错误面板。
   */

  const SHADER_W = 320;
  const SHADER_H = 320;
  /** 静态帧缓存：源码 + 尺寸 → { canvas, error } */
  const shaderFrames = new Map();
  /** 编译缓存：源码 → { program, uniforms } 或 { error } */
  const shaderPrograms = new Map();
  /** 屏上每个着色器便签的状态：id → {...} */
  const shaderNotes = new Map();
  /** 当前正在播放的那一张 */
  let shaderPlaying = null;
  /** 共享的离屏 GL 画布 */
  let shaderGL = null;

  const SHADER_VERTEX = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const SHADER_PREFIX = [
    'precision highp float;',
    'uniform vec3 iResolution;',
    'uniform float iTime;',
    '',
  ].join('\n');
  const SHADER_EPILOGUE = [
    '',
    'void main() {',
    '  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);',
    '  mainImage(color, gl_FragCoord.xy);',
    '  gl_FragColor = color;',
    '}',
  ].join('\n');

  function ensureShaderGL() {
    if (shaderGL) {
      return shaderGL;
    }
    const canvas = document.createElement('canvas');
    canvas.width = SHADER_W;
    canvas.height = SHADER_H;
    const gl = canvas.getContext?.('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) {
      return null;
    }

    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, SHADER_VERTEX);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      return null;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    shaderGL = { canvas, gl, vs, buffer };
    return shaderGL;
  }

  /** 编译（带缓存）；失败返回 { error } */
  function shaderProgram(source) {
    const cached = shaderPrograms.get(source);
    if (cached) {
      return cached;
    }

    const context = ensureShaderGL();
    if (!context) {
      const result = { error: 'WebGL 不可用' };
      shaderPrograms.set(source, result);
      return result;
    }

    const { gl, vs } = context;
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, SHADER_PREFIX + source + SHADER_EPILOGUE);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(fs) || '编译失败';
      gl.deleteShader(fs);
      const result = { error };
      shaderPrograms.set(source, result);
      return result;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program) || '链接失败';
      gl.deleteProgram(program);
      const result = { error };
      shaderPrograms.set(source, result);
      return result;
    }

    const result = {
      program,
      aPos: gl.getAttribLocation(program, 'aPos'),
      iResolution: gl.getUniformLocation(program, 'iResolution'),
      iTime: gl.getUniformLocation(program, 'iTime'),
    };
    shaderPrograms.set(source, result);
    return result;
  }

  /** 把源码渲染一帧到共享画布；失败返回 null */
  function drawShaderFrame(source, time) {
    const compiled = shaderProgram(source);
    if (compiled.error) {
      return null;
    }
    const context = ensureShaderGL();
    if (!context) {
      return null;
    }
    const { canvas, gl, buffer } = context;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compiled.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(compiled.aPos);
    gl.vertexAttribPointer(compiled.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3f(compiled.iResolution, canvas.width, canvas.height, 1);
    gl.uniform1f(compiled.iTime, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }

  /** 把一帧贴到便签自己的 2D 画布上 */
  function blitShader(state, sourceCanvas) {
    const ctx = state.canvas.getContext?.('2d');
    if (!ctx || !sourceCanvas) {
      return;
    }
    ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
    ctx.drawImage(sourceCanvas, 0, 0, state.canvas.width, state.canvas.height);
  }

  /** 静态帧：每个源码 + 尺寸只渲染一次，缓存成离屏 2D 画布 */
  function paintShaderStatic(state) {
    const key = `${state.canvas.width}x${state.canvas.height}\u0000${state.source}`;
    const cached = shaderFrames.get(key);
    if (cached) {
      if (cached.error) {
        state.error.hidden = false;
        state.error.title = cached.error;
      } else {
        blitShader(state, cached.canvas);
      }
      return;
    }

    const rendered = drawShaderFrame(state.source, 0.8);
    if (!rendered) {
      const compiled = shaderProgram(state.source);
      const message = compiled.error || '渲染失败';
      shaderFrames.set(key, { error: message });
      state.error.hidden = false;
      state.error.title = message;
      return;
    }

    const snapshot = document.createElement('canvas');
    snapshot.width = state.canvas.width;
    snapshot.height = state.canvas.height;
    const snapshotCtx = snapshot.getContext?.('2d');
    if (snapshotCtx) {
      snapshotCtx.drawImage(rendered, 0, 0, snapshot.width, snapshot.height);
    }
    shaderFrames.set(key, { canvas: snapshot });
    blitShader(state, rendered);
  }

  function stopShaderPlayback() {
    if (!shaderPlaying) {
      return;
    }
    cancelAnimationFrame(shaderPlaying.raf);
    shaderPlaying.state.play.textContent = '▶';
    shaderPlaying.state.play.setAttribute('aria-label', '播放');
    shaderPlaying = null;
  }

  function startShaderPlayback(state) {
    stopShaderPlayback();
    if (shaderProgram(state.source).error) {
      state.error.hidden = false;
      return;
    }
    const startedAt = performance.now();
    const tick = () => {
      if (!shaderPlaying || shaderPlaying.state !== state) {
        return;
      }
      const time = (performance.now() - startedAt) / 1000;
      const rendered = drawShaderFrame(state.source, time);
      if (!rendered) {
        stopShaderPlayback();
        state.error.hidden = false;
        return;
      }
      blitShader(state, rendered);
      shaderPlaying.raf = requestAnimationFrame(tick);
    };

    shaderPlaying = { state, raf: 0 };
    state.play.textContent = '⏸';
    state.play.setAttribute('aria-label', '暂停');
    shaderPlaying.raf = requestAnimationFrame(tick);
  }

  function toggleShaderPlayback(state) {
    if (shaderPlaying && shaderPlaying.state === state) {
      stopShaderPlayback();
      return;
    }
    startShaderPlayback(state);
  }

  /** 便签里的着色器区块：画布 + 播放按钮 + 错误角标 */
  function renderShaderNote(note) {
    const wrap = document.createElement('span');
    wrap.className = 'note__shader';

    const canvas = document.createElement('canvas');
    canvas.className = 'note__shader-canvas';
    canvas.width = SHADER_W;
    canvas.height = SHADER_H;

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'note__shader-play';
    play.textContent = '▶';
    play.setAttribute('aria-label', '播放');
    play.title = '播放 / 暂停';

    const error = document.createElement('span');
    error.className = 'note__shader-error';
    error.textContent = '!';
    error.hidden = true;
    error.title = '着色器编译失败';

    wrap.appendChild(canvas);
    wrap.appendChild(play);
    wrap.appendChild(error);

    const state = { id: note.id, source: note.text, canvas, play, error };
    shaderNotes.set(note.id, state);
    paintShaderStatic(state);
    return wrap;
  }

  /*
   * 渲染用 MathJax 的 SVG 输出：矢量，随画板缩放不糊，也不需要字体文件。
   * 输入语法目前只有 LaTeX，但先留了「归一化器」这一层：
   * 以后要支持 UnicodeMath，只需要往 MATH_NORMALIZERS 里加一条转换函数。
   */

  /** 输入语法 → TeX 的归一化器（键名与 payload 里的 math.input 对应） */
  const MATH_NORMALIZERS = {
    latex: (source) => source,
    // unicodemath: (source) => unicodeMathToLatex(source),  ← 以后接这里
  };

  /** 当前输入语法 */
  let mathInputMode = 'latex';

  /** 便签动效等级：low（只有拿起/回弹）| mid（加摆动与重投影）| high（暂按 mid） */
  let motionLevel = 'low';

  /** 已渲染的公式：归一化后的源码 → 节点（按行内/块级区分） */
  const mathCache = new Map();
  /** MathJax 还没就绪时先排队，就绪后统一替换 */
  let mathPending = [];
  let mathPipelineReady = false;

  /** 把输入语法归一化成 TeX；未知语法退回 LaTeX（原文照用） */
  function normalizeMathSource(source) {
    const normalize = MATH_NORMALIZERS[mathInputMode] ?? MATH_NORMALIZERS.latex;
    try {
      return normalize(String(source ?? '').trim());
    } catch {
      return String(source ?? '').trim();
    }
  }

  /** 建一个公式占位节点：MathJax 就绪后换成 SVG */
  function renderMath(source, display) {
    const tex = normalizeMathSource(source);
    const holder = document.createElement(display ? 'div' : 'span');
    holder.className = display ? 'md-math md-math--block' : 'md-math';
    holder.dataset.tex = tex;
    holder.setAttribute('aria-label', tex);
    holder.textContent = tex;

    const cached = mathCache.get(mathCacheKey(tex, display));
    if (cached) {
      holder.replaceChildren(cached.cloneNode(true));
      holder.classList.add('md-math--ready');
      return holder;
    }

    mathPending.push({ holder, tex, display });
    if (mathPipelineReady) {
      upgradeMathPending();
    }
    return holder;
  }

  function mathCacheKey(tex, display) {
    return `${display ? 'block' : 'inline'}\u0000${tex}`;
  }

  /** 用 MathJax 把排队的公式换成 SVG；失败就保留源码文本 */
  function upgradeMathPending() {
    const mathjax = window.MathJax;
    if (!mathjax || typeof mathjax.tex2svg !== 'function') {
      return;
    }

    const queue = mathPending;
    mathPending = [];
    for (const entry of queue) {
      const node = typesetMath(entry.tex, entry.display);
      if (!node || !entry.holder.isConnected) {
        continue;
      }
      entry.holder.replaceChildren(node);
      entry.holder.classList.add('md-math--ready');
    }
  }

  function typesetMath(tex, display) {
    const key = mathCacheKey(tex, display);
    const cached = mathCache.get(key);
    if (cached) {
      return cached.cloneNode(true);
    }
    try {
      const node = window.MathJax.tex2svg(tex, { display: Boolean(display) });
      mathCache.set(key, node.cloneNode(true));
      return node;
    } catch {
      return null;
    }
  }

  /** 等 MathJax 加载完（它是异步的，脚本顺序不保证 tex2svg 已就绪） */
  function initMath() {
    let attempts = 0;
    const tick = () => {
      const mathjax = window.MathJax;
      if (mathjax && typeof mathjax.tex2svg === 'function') {
        mathPipelineReady = true;
        upgradeMathPending();
        return;
      }
      attempts += 1;
      if (attempts < 100) {
        setTimeout(tick, 100);
      }
    };
    tick();
  }

  initMath();

  function renderInline(source, parent) {
    const text = String(source ?? '');
    let index = 0;
    let buffer = '';

    const flush = () => {
      if (buffer) {
        parent.appendChild(document.createTextNode(buffer));
        buffer = '';
      }
    };

    while (index < text.length) {
      const char = text[index];

      // 转义：\* 之类原样输出
      if (char === '\\' && index + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|>:$]/.test(text[index + 1])) {
        buffer += text[index + 1];
        index += 2;
        continue;
      }

      // 图标：:name:（名字只能是字母，所以时间 / 网址 / 代码里的冒号不会命中）
      if (char === ':') {
        const icon = ICON_SYNTAX.exec(text.slice(index));
        if (icon) {
          const node = renderIcon(icon[1]);
          if (node) {
            flush();
            parent.appendChild(node);
            index += icon[0].length;
            continue;
          }
        }
      }

      // 行内代码：里面的内容不再解析
      if (char === '`') {
        const end = text.indexOf('`', index + 1);
        if (end > index) {
          flush();
          const code = document.createElement('code');
          code.className = 'md-code';
          code.textContent = text.slice(index + 1, end);
          parent.appendChild(code);
          index = end + 1;
          continue;
        }
      }

      // 行内公式：$...$（内容不能为空、两端不贴空格、结尾不紧跟数字，避免把 $5 当公式）
      if (char === '$') {
        const math = readInlineMath(text, index);
        if (math) {
          flush();
          parent.appendChild(renderMath(math.body, false));
          index = math.end;
          continue;
        }
      }

      // 链接
      if (char === '[') {
        const match = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(text.slice(index));
        if (match) {
          const href = safeHref(match[2]);
          if (href) {
            flush();
            const link = document.createElement('a');
            link.className = 'md-link';
            link.dataset.href = href;
            link.title = href;
            link.setAttribute('role', 'link');
            renderInline(match[1], link);
            parent.appendChild(link);
            index += match[0].length;
            continue;
          }
        }
      }

      // 粗体 / 删除线
      if (text.startsWith('**', index)) {
        const end = findBoldClose(text, index + 2);
        if (end > index + 2) {
          flush();
          const element = document.createElement('strong');
          renderInline(text.slice(index + 2, end), element);
          parent.appendChild(element);
          index = end + 2;
          continue;
        }
      }

      if (text.startsWith('~~', index)) {
        const end = text.indexOf('~~', index + 2);
        if (end > index + 2) {
          flush();
          const element = document.createElement('del');
          renderInline(text.slice(index + 2, end), element);
          parent.appendChild(element);
          index = end + 2;
          continue;
        }
      }

      // 斜体：单独的 *（不能是 ** 的一半）
      if (char === '*') {
        const end = findItalicClose(text, index + 1);
        if (end > index + 1) {
          flush();
          const em = document.createElement('em');
          renderInline(text.slice(index + 1, end), em);
          parent.appendChild(em);
          index = end + 1;
          continue;
        }
      }

      buffer += char;
      index += 1;
    }

    flush();
    return parent;
  }

  /** 表格单元格：去掉首尾竖线后按 | 切分 */
  /**
   * 从 index 处的 `$` 读出 `$...$` 的内容；不是公式就返回 null。
   * 规则和 markdown-it 的启发式一致，主要是别把价格 `$5` 当公式。
   */
  function readInlineMath(text, index) {
    if (text[index] !== '$' || text[index + 1] === '$') {
      return null;
    }
    const first = text[index + 1];
    if (first === undefined || /\s/.test(first)) {
      return null;
    }

    let cursor = index + 1;
    while (cursor < text.length) {
      const char = text[cursor];
      if (char === '\\') {
        cursor += 2;
        continue;
      }
      if (char === '$') {
        const body = text.slice(index + 1, cursor);
        if (!body.trim() || /\s$/.test(body)) {
          return null;
        }
        if (/[0-9]/.test(text[cursor + 1] ?? '')) {
          return null;
        }
        return { body, end: cursor + 1 };
      }
      cursor += 1;
    }
    return null;
  }

  function splitRow(line) {
    let text = String(line).trim();
    if (text.startsWith('|')) {
      text = text.slice(1);
    }
    if (text.endsWith('|')) {
      text = text.slice(0, -1);
    }

    // 单元格里的 `|` 要切开，但 `$...$` 和行内代码里的 `|` 不能切
    const cells = [];
    let buffer = '';
    let inCode = false;
    let inMath = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char === '\\' && index + 1 < text.length) {
        buffer += char + text[index + 1];
        index += 1;
        continue;
      }
      if (char === '`') {
        inCode = !inCode;
        buffer += char;
        continue;
      }
      if (!inCode && char === '$') {
        inMath = !inMath;
        buffer += char;
        continue;
      }
      if (!inCode && !inMath && char === '|') {
        cells.push(buffer.trim());
        buffer = '';
        continue;
      }
      buffer += char;
    }
    cells.push(buffer.trim());
    return cells;
  }

  function isTableStart(lines, index) {
    if (!String(lines[index] ?? '').includes('|')) {
      return false;
    }
    const next = lines[index + 1];
    if (!next || !next.includes('-')) {
      return false;
    }
    const cells = splitRow(next);
    return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
  }

  function renderTable(lines, start) {
    const header = splitRow(lines[start]);
    const align = splitRow(lines[start + 1]).map((cell) => {
      const left = cell.startsWith(':');
      const right = cell.endsWith(':');
      return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
    });

    const table = document.createElement('table');
    table.className = 'md-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    header.forEach((cell, index) => {
      const th = document.createElement('th');
      th.className = 'md-cell';
      if (align[index]) {
        th.style.textAlign = align[index];
      }
      renderInline(cell, th);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    let index = start + 2;
    while (index < lines.length && String(lines[index]).includes('|') && String(lines[index]).trim()) {
      const row = document.createElement('tr');
      splitRow(lines[index]).forEach((cell, cellIndex) => {
        const td = document.createElement('td');
        td.className = 'md-cell';
        if (align[cellIndex]) {
          td.style.textAlign = align[cellIndex];
        }
        renderInline(cell, td);
        row.appendChild(td);
      });
      tbody.appendChild(row);
      index += 1;
    }
    table.appendChild(tbody);

    // 便签很窄，宽表格要能横向滚动而不是撑破纸面
    const wrap = document.createElement('div');
    wrap.className = 'md-table-wrap';
    wrap.appendChild(table);

    return { table: wrap, next: index };
  }

  /** 块级：标题、列表、引用、分隔线、表格、普通行（单换行 = 换行） */
  function renderMarkdown(source) {
    const fragment = document.createDocumentFragment();
    const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
    let index = 0;
    // 这张便签里第几个任务：勾选框用它回去改原文
    let taskCount = 0;

    while (index < lines.length) {
      const line = lines[index];

      if (!line.trim()) {
        index += 1;
        continue;
      }

      // 块级公式：$$ ... $$（单行或多行）
      if (line.trim().startsWith('$$')) {
        const trimmed = line.trim();
        const rest = trimmed.slice(2);
        if (rest.endsWith('$$') && rest.length >= 2) {
          fragment.appendChild(renderMath(rest.slice(0, -2), true));
          index += 1;
          continue;
        }
        const bodyParts = rest ? [rest] : [];
        let cursor = index + 1;
        while (cursor < lines.length) {
          const candidate = lines[cursor].trim();
          if (candidate === '$$') {
            cursor += 1;
            break;
          }
          if (candidate.endsWith('$$')) {
            bodyParts.push(candidate.slice(0, -2));
            cursor += 1;
            break;
          }
          bodyParts.push(lines[cursor]);
          cursor += 1;
        }
        fragment.appendChild(renderMath(bodyParts.join('\n'), true));
        index = cursor;
        continue;
      }

      // 分隔线
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        const hr = document.createElement('hr');
        hr.className = 'md-hr';
        fragment.appendChild(hr);
        index += 1;
        continue;
      }

      // 标题
      const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const level = heading[1].length;
        const element = document.createElement('div');
        element.className = `md-h${level}`;
        renderInline(heading[2].trim(), element);
        fragment.appendChild(element);
        index += 1;
        continue;
      }

      // 引用
      if (/^\s{0,3}>\s?/.test(line)) {
        const quote = document.createElement('blockquote');
        quote.className = 'md-quote';
        while (index < lines.length && /^\s{0,3}>\s?/.test(lines[index])) {
          const content = lines[index].replace(/^\s{0,3}>\s?/, '');
          if (content.trim()) {
            const paragraph = document.createElement('div');
            paragraph.className = 'md-p';
            renderInline(content, paragraph);
            quote.appendChild(paragraph);
          }
          index += 1;
        }
        fragment.appendChild(quote);
        continue;
      }

      // 表格
      if (isTableStart(lines, index)) {
        const result = renderTable(lines, index);
        fragment.appendChild(result.table);
        index = result.next;
        continue;
      }

      // 列表（一层，不处理嵌套缩进）；`- [ ]` / `- [x]` 渲染成可勾选的任务
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
        const ordered = /^\s*\d/.test(line);
        const list = document.createElement(ordered ? 'ol' : 'ul');
        list.className = 'md-list';
        while (index < lines.length) {
          const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[index]);
          if (!item) {
            break;
          }
          const li = document.createElement('li');
          const task = /^\[([ xX])\]\s*(.*)$/.exec(item[1]);
          if (task) {
            const checked = task[1] !== ' ';
            li.className = 'md-task-item';
            const box = document.createElement('span');
            box.className = checked ? 'md-task md-task--done' : 'md-task';
            box.setAttribute('role', 'checkbox');
            box.setAttribute('aria-checked', checked ? 'true' : 'false');
            // 第几个任务：点它的时候按这个序号回去翻转原文里的那个方括号
            box.dataset.taskIndex = String(taskCount);
            taskCount += 1;
            li.appendChild(box);
            renderInline(task[2], li);
          } else {
            renderInline(item[1], li);
          }
          list.appendChild(li);
          index += 1;
        }
        fragment.appendChild(list);
        continue;
      }

      // 普通行：一行一段，单换行就是换行
      const paragraph = document.createElement('div');
      paragraph.className = 'md-p';
      renderInline(line, paragraph);
      fragment.appendChild(paragraph);
      index += 1;
    }

    return fragment;
  }

  /** 图片便签的 data URL */
  function photoUrl(image) {
    return `data:${image.mime};base64,${image.data}`;
  }

  /** 镜头放大到这个倍数时，换成文件里的无损原图 */
  const PHOTO_LOD_ZOOM = 1.6;

  /** 镜头放大到阈值时换成原始清晰度版本，缩回去再换回显示版本 */
  function updatePhotoLod() {
    if (!notesLayerEl || !notesLayerEl.children) {
      return;
    }

    for (const noteEl of Array.from(notesLayerEl.children)) {
      if (!noteEl.classList || !noteEl.classList.contains('note--photo')) {
        continue;
      }
      for (const child of Array.from(noteEl.children)) {
        if (!child.children) {
          continue;
        }
        for (const node of Array.from(child.children)) {
          for (const candidate of Array.from(node.children ?? [])) {
            if (candidate.tagName !== 'IMG' || !candidate.dataset?.full) {
              continue;
            }
            const wantFull = camera.zoom >= PHOTO_LOD_ZOOM;
            const isFull = candidate.dataset.lod === 'full';
            if (wantFull === isFull) {
              continue;
            }
            candidate.dataset.lod = wantFull ? 'full' : 'display';
            candidate.src = wantFull ? candidate.dataset.full : candidate.dataset.display;
          }
        }
      }
    }
  }

  /**
   * 把选中的图片压到合适大小：长边不超过 1200，
   * 有透明通道的存 PNG，照片存 JPEG。
   */
  function compressImage(dataUrl) {
    return new Promise((resolve) => {
      if (typeof Image !== 'function' || typeof document.createElement !== 'function') {
        resolve(null);
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const maxEdge = 1200;
          const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
          const width = Math.max(1, Math.round(img.naturalWidth * scale));
          const height = Math.max(1, Math.round(img.naturalHeight * scale));

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d');
          context.drawImage(img, 0, 0, width, height);

          const keepAlpha = dataUrl.startsWith('data:image/png') || dataUrl.startsWith('data:image/webp');
          const mime = keepAlpha ? 'image/png' : 'image/jpeg';
          const encoded = keepAlpha
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.85);

          const comma = encoded.indexOf(',');
          resolve({
            mime,
            width,
            height,
            data: encoded.slice(comma + 1),
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  /** 压缩后写回扩展 */
  async function storePickedImage(id, dataUrl) {
    const image = await compressImage(dataUrl);
    if (image) {
      vscode.postMessage({ type: 'setImage', id, image });
    }
  }

  /** 编辑弹窗里的图片框：有图显示图，没图显示加号 */
  function renderDialogImage(image) {
    if (!dialogImage) {
      return;
    }
    dialogImage.replaceChildren();

    if (image) {
      const img = document.createElement('img');
      img.className = 'dialog__image-img';
      img.alt = '便签图片';
      img.src = photoUrl(image);
      dialogImage.appendChild(img);
    } else {
      const plus = document.createElement('span');
      plus.className = 'note__photo-plus';
      plus.textContent = '+';
      dialogImage.appendChild(plus);
    }
  }

  /**
   * @param {Array<{id:string,x:number,y:number,w:number,color:string,text:string}>} notes
   * @param {string[]} decoration 扩展侧算好的装饰 class
   */
  /** 形状类名挂在便签层上：三角尖 / 燕尾需要按边裁剪，CSS 里用类选择器处理 */
  function applyTagShape() {
    if (!notesLayerEl || !notesLayerEl.classList) {
      return;
    }
    notesLayerEl.classList.remove('tag-shape-triangle', 'tag-shape-swallowtail');
    if (tagShape === 'triangle') {
      notesLayerEl.classList.add('tag-shape-triangle');
    } else if (tagShape === 'swallowtail') {
      notesLayerEl.classList.add('tag-shape-swallowtail');
    }
  }

  /** 由 id 生成一个稳定的小角度：同一张便签每次都一样，不同便签方向不同 */
  function tiltForNote(id, rotate) {
    if (rotate !== 'slight' && rotate !== 'strong') {
      return 0;
    }
    // 轻微 ±1.2°，明显 ±3°
    const limit = rotate === 'strong' ? 3 : 1.2;
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    // -1..1 的伪随机数：同一 id 永远得到同一个角度
    const unit = ((hash >>> 0) % 2000) / 1000 - 1;
    return unit * limit;
  }

  function renderNotes(notes, decoration) {
    const fragment = document.createDocumentFragment();
    const extra = decoration.join(' ');
    tagLayers = [];
    // 回弹只给这一轮新渲染的元素播一次
    const settlePlan = pendingSettle;
    pendingSettle = null;

    for (const note of notes) {
      const isTable = note.kind === 'table';
      const isPhoto = note.kind === 'photo';
      const kindStyle = noteStyles[
        note.kind === 'table'
          ? 'table'
          : note.kind === 'photo'
            ? 'photo'
            : note.kind === 'todo'
              ? 'todo'
              : note.kind === 'annotation'
                ? 'annotation'
                : note.kind === 'shader'
                  ? 'shader'
                  : 'text'
      ];
      // 便签外壳（class / 位置 / 倾斜 / 光圈 / 抓取点）由共享渲染模块统一构建
      const tilt = isTable ? 0 : tiltForNote(note.id, kindStyle.rotate);
      const shell = RenderKit.buildNoteShell(note, {
        style: kindStyle,
        kind: note.kind ?? 'text',
        tilt,
        paperColor: note.tint || PRESET_TINTS[note.color] || DEFAULT_TINT,
        extraClass: extra,
        motionLevel,
      });
      const el = shell.el;
      const text = shell.text;

      // 松手回弹：给刚拖过的那几张播一次
      const settle = settlePlan;
      if (settle && settle.ids.has(note.id) && performance.now() - settle.at < 800) {
        el.style.setProperty('--settle-x', `${settle.x}px`);
        el.style.setProperty('--settle-y', `${settle.y}px`);
        if (settle.rot) {
          el.style.setProperty('--settle-rot', `${settle.rot.toFixed(2)}deg`);
        }
        el.classList.add('is-settling');
        const target = el;
        setTimeout(() => target.classList.remove('is-settling'), 340);
      }


      if (isTable) {
        // 标题固定在上方；表格放在下面的滚动区里，滚动时标题不会跟着走
        if (note.title) {
          const heading = document.createElement('div');
          heading.className = 'note__table-title';
          heading.textContent = note.title;
          text.appendChild(heading);
        }

        const scroller = document.createElement('div');
        scroller.className = 'note__table-scroll';
        scroller.appendChild(renderMarkdown(note.text));
        text.appendChild(scroller);
      } else if (isPhoto) {
        // 图片便签：标题 / 图片（或占位方框）/ 说明，固定字体，不解析 markdown
        if (note.title) {
          const heading = document.createElement('div');
          heading.className = 'note__photo-title';
          heading.textContent = note.title;
          text.appendChild(heading);
        }

        const frame = document.createElement('div');
        frame.className = 'note__photo-frame';

        if (note.image) {
          const img = document.createElement('img');
          img.className = 'note__photo-img';
          img.alt = note.title || '图片';
          img.setAttribute('decoding', 'async');
          img.src = photoUrl(note.image);
          img.dataset.display = img.src;
          // 原图（无损，存在文件二进制段里）：镜头放大到阈值时替换显示
          if (note.image.full) {
            const fullMime = note.image.full.mime || note.image.mime;
            img.dataset.full = `data:${fullMime};base64,${note.image.full.data}`;
          }
          frame.appendChild(img);
        } else {
          const empty = document.createElement('div');
          empty.className = 'note__photo-empty';
          empty.setAttribute('role', 'button');
          empty.setAttribute('title', '点击选择图片');
          const plus = document.createElement('span');
          plus.className = 'note__photo-plus';
          plus.textContent = '+';
          empty.appendChild(plus);
          frame.appendChild(empty);
        }

        text.appendChild(frame);

        if (note.caption) {
          const caption = document.createElement('div');
          caption.className = 'note__photo-caption';
          caption.textContent = note.caption;
          text.appendChild(caption);
        }
      } else if (note.kind === 'shader') {
        // 着色器便签：正文就是 GLSL 源码，便签上渲成一张方图
        if (note.title) {
          const heading = document.createElement('div');
          heading.className = 'note__shader-title';
          heading.textContent = note.title;
          text.appendChild(heading);
        }
        text.appendChild(renderShaderNote(note));
      } else {
        // 渲染 markdown 子集；全程 createElement，用户写 <b> 也只是文本
        text.appendChild(renderMarkdown(note.text));
      }

      if (note.codeLink) {
        const syntaxButton = document.createElement('button');
        syntaxButton.type = 'button';
        syntaxButton.className = 'note__syntax-button';
        syntaxButton.textContent = '语法结果';
        syntaxButton.dataset.id = note.id;
        text.appendChild(syntaxButton);
      }

      renderTags(note, el);
      noteTexts.set(el, note.text);
      fragment.appendChild(el);
    }

    notesLayerEl.replaceChildren(fragment);
    applySelectionClass(notesLayerEl, 'sel-note', NOTE_SELECTION_STYLES, noteSelectionStyle);

    // 正在播放的着色器便签如果被重渲染换掉了，立刻停下，避免对着旧元素画
    if (shaderPlaying && !shaderPlaying.state.canvas.isConnected) {
      stopShaderPlayback();
    }

    // 标签位置依赖便签的实际尺寸，画完再量
    layoutNoteTags();
    requestAnimationFrame(layoutNoteTags);
    // 刚建好的图片节点也要按当前缩放决定用显示版还是原图版
    updatePhotoLod();
  }

  /**
   * 附属标签：贴在便签左/右/下三边的短窄条。
   * 先全部建出来，尺寸量完再由 layoutNoteTags 决定谁摆在哪、谁放不下不显示。
   */
  function renderTags(note, el) {
    if (!Array.isArray(note.tags) || note.tags.length === 0) {
      return;
    }

    const layer = document.createElement('div');
    layer.className = 'note__tags';

    const items = [];
    const sides = [];

    for (const tag of note.tags) {
      const strip = document.createElement('span');
      strip.className = `note__tag note__tag--${tag.side}`;
      strip.style.background = tag.color;
      strip.dataset.id = tag.id;

      const label = document.createElement('span');
      label.className = 'note__tag-text';
      label.textContent = tag.text;
      strip.appendChild(label);

      layer.appendChild(strip);
      items.push(strip);
      sides.push(tag.side);
    }

    el.appendChild(layer);
    tagLayers.push({ el, items, sides });
  }

  /** 沿每条边依次摆放标签；放不下的直接隐藏（只存不显示） */
  function layoutNoteTags() {
    const margin = 10;
    const overlap = 6;
    const thickness = tagHeight + tagGap;

    for (const entry of tagLayers) {
      const width = entry.el.offsetWidth || 220;
      const height = entry.el.offsetHeight || 160;

      // 左右是横条：沿高度方向往下排；下边是竖条：沿宽度方向往右排
      const caps = {
        left: Math.max(0, Math.floor((height - margin * 2 + tagGap) / thickness)),
        right: Math.max(0, Math.floor((height - margin * 2 + tagGap) / thickness)),
        bottom: Math.max(0, Math.floor((width - margin * 2 + tagGap) / thickness)),
      };
      const used = { left: 0, right: 0, bottom: 0 };

      entry.items.forEach((strip, index) => {
        const side = entry.sides[index] ?? 'right';
        const slot = used[side];

        if (slot >= caps[side]) {
          strip.hidden = true;
          return;
        }
        used[side] += 1;
        strip.hidden = false;

        if (side === 'bottom') {
          // 竖条从下边挂下来：沿宽度排列，探出下边 overlap 之外
          strip.style.left = `${margin + slot * thickness}px`;
          strip.style.top = `${height - overlap}px`;
        } else {
          // 横条从左右探出：沿高度排列，探出侧边
          strip.style.top = `${margin + slot * thickness}px`;
          strip.style.left = side === 'left' ? `${overlap - tagWidth}px` : `${width - overlap}px`;
        }
      });
    }
  }

  /**
   * 裸图钉：不带便签的独立物体，以后绳子的附着点。
   * left/top 存的是「钉入点」（针尖扎在纸上的位置），元素靠 CSS 的 translate 把身子摆到点的上方。
   */
  /** 把选中效果的类刷到某一层上（先清旧类，再加新的） */
  function applySelectionClass(layerEl, prefix, allowed, style) {
    if (!layerEl) {
      return;
    }
    for (const value of allowed) {
      layerEl.classList?.remove(`${prefix}--${value}`);
    }
    layerEl.classList?.add(`${prefix}--${style}`);
  }

  function renderPins(pins) {
    const fragment = document.createDocumentFragment();

    for (const pin of pins) {
      const el = document.createElement('div');
      el.className = `pin pin--${barePinStyle}`;
      el.style.left = `${pin.x}px`;
      el.style.top = `${pin.y}px`;
      el.dataset.id = pin.id;
      fragment.appendChild(el);
    }

    pinsLayerEl.replaceChildren(fragment);
    applySelectionClass(pinsLayerEl, 'sel-pin', LINE_SELECTION_STYLES, pinSelectionStyle);
  }

  /**
   * 「手绘圈」：给选中的便签临时插一个 SVG，用描边动画画出歪歪扭扭的一圈。
   * 每次选中都重建，动画才会重新播；取消选中就移除，不常驻。
   */
  function syncSketchOverlays() {
    if (!notesLayerEl) {
      return;
    }
    for (const noteEl of notesLayerEl.children) {
      if (!noteEl || !noteEl.classList) {
        continue;
      }
      const selected = noteEl.classList.contains('note--selected');
      const sketch = noteEl.querySelector('.note__sketch');
      const flow = noteEl.querySelector('.note__flow');

      const wantSketch = noteSelectionStyle === 'sketch' && selected;
      if (!wantSketch) {
        sketch?.remove();
      }

      const wantFlow = noteSelectionStyle === 'flow' && selected;
      if (!wantFlow) {
        flow?.remove();
      }

      const focus = noteEl.querySelector('.note__focus');
      const wantFocus = noteSelectionStyle === 'focus' && selected;
      if (!wantFocus) {
        focus?.remove();
      }

      if (wantSketch && !sketch) {
        const width = noteEl.offsetWidth || parseFloat(noteEl.style.width) || 180;
        const height = noteEl.offsetHeight || parseFloat(noteEl.style.height) || 120;
        noteEl.appendChild(makeSketchOverlay(width, height, idOf(noteEl)));
      }
      if (wantFlow && !flow) {
        const width = noteEl.offsetWidth || parseFloat(noteEl.style.width) || 180;
        const height = noteEl.offsetHeight || parseFloat(noteEl.style.height) || 120;
        noteEl.appendChild(makeFlowOverlay(width, height));
      }
      if (wantFocus && !focus) {
        const width = noteEl.offsetWidth || parseFloat(noteEl.style.width) || 180;
        const height = noteEl.offsetHeight || parseFloat(noteEl.style.height) || 120;
        noteEl.appendChild(makeFocusOverlay(width, height));
      }
    }
  }

  /** 绳子的流光 / 扫描：按当前选中样式挂或摘 */
  function syncRopeFlows() {
    if (!ropesLayerEl) {
      return;
    }
    for (const ropeEl of ropesLayerEl.children) {
      const selected = String(ropeEl.className ?? '').split(/\s+/).includes('rope--selected');
      for (const kind of ['flow', 'scan']) {
        const className = `rope__${kind}`;
        const want = ropeSelectionStyle === kind && selected;
        if (want) {
          ensureRopeOverlay(ropeEl, kind);
        } else {
          ropeEl.querySelector?.(`.${className}`)?.remove?.();
        }
      }
    }
  }



  /** 找绳子上最粗的一条可见路径，用来克隆 */
  function ropeShapePath(ropeEl) {
    const paths = Array.from(ropeEl.querySelectorAll?.('path') ?? []);
    let source = null;
    let widest = -1;
    for (const path of paths) {
      const width = Number(path.getAttribute?.('stroke-width') ?? 0);
      const stroke = String(path.getAttribute?.('stroke') ?? '');
      if (stroke === 'transparent' || !stroke) {
        continue;
      }
      if (width > widest) {
        widest = width;
        source = path;
      }
    }
    return source;
  }

  /** 绳子的流光 / 扫描：都沿绳子路径叠一条克隆路径 */
  function ensureRopeOverlay(ropeEl, kind) {
    const className = `rope__${kind}`;
    if (ropeEl.querySelector(`.${className}`)) {
      return;
    }
    const source = ropeShapePath(ropeEl);
    if (!source) {
      return;
    }
    ropeEl.appendChild(
      svgNode('path', {
        class: className,
        d: String(source.getAttribute('d') ?? ''),
        pathLength: '100',
      }),
    );
  }



  /**
   * 元素的 class 列表。SVG 元素的 className 是 SVGAnimatedString，
   * 不能当字符串用，所以统一走 getAttribute。
   */
  function classOf(el) {
    if (el && typeof el.getAttribute === 'function') {
      const attr = el.getAttribute('class');
      if (attr !== null && attr !== undefined) {
        return String(attr);
      }
    }
    return String(el?.className ?? '');
  }

  function hasClass(el, name) {
    return classOf(el).split(/\s+/).includes(name);
  }

  function isRope(el) {
    return hasClass(el, 'rope');
  }

  /** 统一取 id：HTML 用 dataset，SVG 用 data-id 属性 */
  function idOf(el) {
    if (!el) {
      return '';
    }
    if (el.dataset && el.dataset.id) {
      return el.dataset.id;
    }
    if (typeof el.getAttribute === 'function') {
      return el.getAttribute('data-id') ?? '';
    }
    return '';
  }

  /** 在所有物体里按 id 找元素（便签 / 图钉 / 绳子） */
  function findObject(id) {
    for (const layer of [notesLayerEl, pinsLayerEl, ropesLayerEl]) {
      if (!layer) {
        continue;
      }
      for (const el of Array.from(layer.children)) {
        if (idOf(/** @type {HTMLElement} */ (el)) === id) {
          return /** @type {HTMLElement} */ (el);
        }
      }
    }
    return null;
  }

  /** 遍历所有可选对象（便签 + 图钉 + 绳子） */
  function inkPaths() {
    const out = [];
    for (const layer of [inkLayerEl, highlightLayerEl]) {
      if (!layer) {
        continue;
      }
      out.push(...Array.from(layer.querySelectorAll('path.ink-stroke')));
    }
    return out;
  }

  function selectedInkIds() {
    return (lastBoard?.ink ?? [])
      .filter((stroke) => selectedIds.has(stroke.id))
      .map((stroke) => stroke.id);
  }

  /** 当前选中的便签/图钉（不含绳子），用于整组拖动 */
  function collectSelectedDraggables() {
    const members = [];
    for (const el of draggableObjects()) {
      const id = idOf(el);
      if (!id || !selectedIds.has(id)) {
        continue;
      }
      const left = parseFloat(el.style.left);
      const top = parseFloat(el.style.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) {
        continue;
      }
      members.push({ el, left, top });
    }
    return members;
  }

  function allObjects() {
    return [
      ...Array.from(notesLayerEl.children),
      ...Array.from(pinsLayerEl.children),
      ...(ropesLayerEl ? Array.from(ropesLayerEl.children) : []),
      ...inkPaths(),
    ].map((el) => /** @type {HTMLElement} */ (el));
  }

  /** 只有便签和图钉能被拖动；绳子随两端的钉子走，不自己移动 */
  function draggableObjects() {
    return [
      ...Array.from(notesLayerEl.children),
      ...Array.from(pinsLayerEl.children),
    ].map((el) => /** @type {HTMLElement} */ (el));
  }

  // ---------- 绳子 ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- 共用渲染（media/ncnote-render.js） ----------
  const ropeCurve = (from, to, config) => RenderKit.ropeCurve(from, to, config);
  const ropeZigzag = (center, width) => RenderKit.ropeZigzag(center, width);
  const ropeChildren = (rope, from, to, centerOverride) =>
    RenderKit.ropeChildren(rope, from, to, centerOverride);
  const svgNode = (name, attrs) => RenderKit.svgNode(name, attrs);
  const num = (value) => RenderKit.num(value);
  const polylinePath = (points) => RenderKit.polylinePath(points);
  const sagShape = (s, curve) => RenderKit.sagShape(s, curve);
  const curveConfigFor = (style) => RenderKit.curveConfigFor(style);
  const mixHex = (color, target, amount) => RenderKit.mixHex(color, target, amount);

  /** 把画板当前的绳子设置同步给渲染模块 */
  function syncRopeSettings() {
    RenderKit.setRopeSettings({
      braid: braidSettings,
      ribbon: ribbonSettings,
      chain: chainSettings,
      cable: cableSettings,
      twisted: twistedSettings,
      tape: tapeSettings,
      line: lineSettings,
      duo: duoSettings,
    });
  }

  /** 绳子端点 → 世界坐标；note 表示挂在便签顶部那颗（伪）图钉上 */
  function anchorPoint(anchor) {
    if (!anchor) {
      return null;
    }

    // 优先读 DOM：拖动过程中模型还没更新，但元素已经动了
    const el = findObject(anchor.id);

    if (anchor.kind === 'pin') {
      const left = el ? parseFloat(el.style.left) : NaN;
      const top = el ? parseFloat(el.style.top) : NaN;
      if (Number.isFinite(left) && Number.isFinite(top)) {
        return { x: left, y: top };
      }
      const pin = (lastBoard?.pins ?? []).find((item) => item.id === anchor.id);
      return pin ? { x: pin.x, y: pin.y } : null;
    }

    const note = (lastBoard?.notes ?? []).find((item) => item.id === anchor.id);
    const liveLeft = el ? parseFloat(el.style.left) : NaN;
    const liveTop = el ? parseFloat(el.style.top) : NaN;
    const liveWidth = el
      ? Number(el.offsetWidth) || parseFloat(el.style.width)
      : NaN;

    const left = Number.isFinite(liveLeft) ? liveLeft : note?.x;
    const top = Number.isFinite(liveTop) ? liveTop : note?.y;
    const width = Number.isFinite(liveWidth) ? liveWidth : note?.w ?? 220;
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      return null;
    }

    const classes = el ? classOf(el).split(/\s+/) : [];

    // 与 CSS 里的钉子位置对齐：left/right 各内缩 16px，钉子宽约 21px
    let x = left + width / 2;
    if (classes.includes('note--pos-left')) {
      x = left + 26.5;
    } else if (classes.includes('note--pos-right')) {
      x = left + width - 26.5;
    }

    // 针尖大致压在便签上沿
    return { x, y: top + 3 };
  }



  /** 一条绳子的包围盒（含描边和投影的余量）——由共享渲染模块计算 */
  function ropeBox(rope, from, to, centerOverride) {
    return RenderKit.ropeBox(rope, from, to, centerOverride);
  }

  /** 把几何（包围盒 + 图元）写进一个绳子元素；建和更新共用 */
  function applyRopeGeometry(el, rope, from, to, centerOverride) {
    const box = ropeBox(rope, from, to, centerOverride);
    if (
      !Number.isFinite(box.x) ||
      !Number.isFinite(box.y) ||
      !Number.isFinite(box.w) ||
      !Number.isFinite(box.h)
    ) {
      // 无效的 viewBox 不会抛错，只会安静地什么都不画，所以这里显式拦一下
      console.warn('[ncnote] 绳子包围盒无效，已跳过', rope.id, box, from, to);
      return;
    }
    el.setAttribute('viewBox', `${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)}`);
    el.setAttribute('preserveAspectRatio', 'none');
    el.setAttribute('width', String(num(box.w)));
    el.setAttribute('height', String(num(box.h)));
    el.style.left = `${num(box.x)}px`;
    el.style.top = `${num(box.y)}px`;
    el.style.width = `${num(box.w)}px`;
    el.style.height = `${num(box.h)}px`;
    el.replaceChildren(...ropeChildren(rope, from, to, centerOverride));
  }

  function buildRope(rope, from, to) {
    const el = svgNode('svg', {
      class: `rope rope--${rope.style}`,
      'data-id': rope.id,
    });
    applyRopeGeometry(el, rope, from, to);
    return el;
  }

  /** 最近一次渲染的板数据：拖动中模型还没更新，用它兜底没有 DOM 的锚点 */
  let lastBoard = null;
  /** rope.id → 绳子数据 */
  const ropeData = new Map();
  /** rope.id → 它对应的 <g> */
  const ropeGroups = new Map();
  /** 对象 id（便签 / 图钉）→ 挂在它上面的绳子 id */
  const ropesByAnchor = new Map();

  function renderRopes(ropes, board) {
    lastBoard = board;
    ropeData.clear();
    ropeGroups.clear();
    ropesByAnchor.clear();
    // 整板重建了，之前的物理状态全部作废
    physicsStates.clear();
    stopPhysicsLoop();

    if (!ropesLayerEl) {
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const rope of ropes) {
      const from = anchorPoint(rope.from);
      const to = anchorPoint(rope.to);
      if (!from || !to) {
        continue;
      }

      const group = buildRope(rope, from, to);
      fragment.appendChild(group);
      ropeData.set(rope.id, rope);
      ropeGroups.set(rope.id, group);

      for (const anchor of [rope.from, rope.to]) {
        const list = ropesByAnchor.get(anchor.id) ?? [];
        list.push(rope.id);
        ropesByAnchor.set(anchor.id, list);
      }
    }

    ropesLayerEl.replaceChildren(fragment);
    applySelectionClass(ropesLayerEl, 'sel-rope', LINE_SELECTION_STYLES, ropeSelectionStyle);
  }

  /**
   * 幽灵箭头：只连接两张便签，端点取便签边缘中点。
   * 平时整层隐藏；灯泡打开时由 setGhostArrowVisibility 显示。
   */
  function ghostEdgePoint(rect, target) {
    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const dx = target.x - centerX;
    const dy = target.y - centerY;
    if (Math.abs(dx) >= Math.abs(dy)) {
      return { x: dx >= 0 ? rect.x + rect.w : rect.x, y: centerY, side: dx >= 0 ? 'right' : 'left' };
    }
    return { x: centerX, y: dy >= 0 ? rect.y + rect.h : rect.y, side: dy >= 0 ? 'bottom' : 'top' };
  }

  function ghostPathPoints(shape, fromPoint, toPoint) {
    if (shape !== 'polyline') {
      return [fromPoint, toPoint];
    }
    const fromHorizontal = fromPoint.side === 'left' || fromPoint.side === 'right';
    const toHorizontal = toPoint.side === 'left' || toPoint.side === 'right';
    if (fromHorizontal && toHorizontal) {
      const midX = (fromPoint.x + toPoint.x) / 2;
      return [
        fromPoint,
        { x: midX, y: fromPoint.y },
        { x: midX, y: toPoint.y },
        toPoint,
      ];
    }
    if (!fromHorizontal && !toHorizontal) {
      const midY = (fromPoint.y + toPoint.y) / 2;
      return [
        fromPoint,
        { x: fromPoint.x, y: midY },
        { x: toPoint.x, y: midY },
        toPoint,
      ];
    }
    return [fromPoint, { x: toPoint.x, y: fromPoint.y }, toPoint];
  }

  function setGhostArrowVisibility(visible) {
    ghostArrowsVisible = visible;
    if (!ghostArrowLayerEl) {
      return;
    }
    ghostArrowLayerEl.hidden = !visible;
    ghostArrowLayerEl.classList.toggle('is-visible', visible);
  }

  function wireGhostArrowLayer() {
    if (!ghostArrowLayerEl) {
      return;
    }
    ghostArrowLayerEl.addEventListener('pointerdown', (event) => {
      if (!ghostArrowsVisible) {
        return;
      }
      // 幽灵箭头可交互，但不让事件传给画布的框选/拖拽
      event.stopPropagation();
    });
    ghostArrowLayerEl.addEventListener('click', (event) => {
      if (!ghostArrowsVisible) {
        return;
      }
      const arrow = event.target?.closest?.('.ghost-arrow');
      if (!arrow) {
        return;
      }
      event.stopPropagation();
      if (activePipeTool === 'prune') {
        vscode.postMessage({ type: 'pruneGhostArrow', id: arrow.dataset.id });
        return;
      }
      if (activePipeTool === 'cut') {
        vscode.postMessage({ type: 'cutGhostArrow', id: arrow.dataset.id });
        return;
      }
      if (activePipeTool === 'solidify') {
        const from = {
          x: Number(arrow.dataset.fromX),
          y: Number(arrow.dataset.fromY),
        };
        const to = {
          x: Number(arrow.dataset.toX),
          y: Number(arrow.dataset.toY),
        };
        if (
          Number.isFinite(from.x) &&
          Number.isFinite(from.y) &&
          Number.isFinite(to.x) &&
          Number.isFinite(to.y)
        ) {
          vscode.postMessage({
            type: 'solidifyGhostArrow',
            id: arrow.dataset.id,
            from,
            to,
          });
        }
        return;
      }
      if (activePipeTool === 'collapse') {
        return;
      }
      arrow.classList.toggle('is-active');
    });
  }

  function renderGhostArrows(arrows, board) {
    if (!ghostArrowLayerEl) {
      return;
    }
    lastBoard = board;
    const fragment = document.createDocumentFragment();
    const color = ghostArrowDefaults.color;
    const width = ghostArrowDefaults.width;

    for (const arrow of arrows) {
      const fromRect = noteRectOf(arrow.from);
      const toRect = noteRectOf(arrow.to);
      if (!fromRect || !toRect) {
        continue;
      }
      const fromCenter = { x: fromRect.x + fromRect.w / 2, y: fromRect.y + fromRect.h / 2 };
      const toCenter = { x: toRect.x + toRect.w / 2, y: toRect.y + toRect.h / 2 };
      const fromPoint = ghostEdgePoint(fromRect, toCenter);
      const toPoint = ghostEdgePoint(toRect, fromCenter);
      const points = ghostPathPoints(arrow.shape, fromPoint, toPoint);
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const pad = Math.max(16, width * 2);
      const left = Math.min(...xs) - pad;
      const top = Math.min(...ys) - pad;
      const right = Math.max(...xs) + pad;
      const bottom = Math.max(...ys) + pad;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ghost-arrow');
      svg.dataset.id = arrow.id;
      svg.dataset.fromX = String(fromPoint.x);
      svg.dataset.fromY = String(fromPoint.y);
      svg.dataset.toX = String(toPoint.x);
      svg.dataset.toY = String(toPoint.y);
      svg.setAttribute('viewBox', `${left} ${top} ${right - left} ${bottom - top}`);
      svg.style.left = `${left}px`;
      svg.style.top = `${top}px`;
      svg.style.width = `${right - left}px`;
      svg.style.height = `${bottom - top}px`;

      // 箭头头部：沿最后一段方向，尖端落在目标便签边缘中点
      const tip = points[points.length - 1];
      const beforeTip = points[points.length - 2] ?? points[0];
      const dx = tip.x - beforeTip.x;
      const dy = tip.y - beforeTip.y;
      const length = Math.hypot(dx, dy);
      let head = null;
      let linePoints = points;
      if (length > 0.5) {
        const ux = dx / length;
        const uy = dy / length;
        const headLength = Math.min(length * 0.45, Math.max(14, width * 2.4));
        const headHalf = Math.max(8, width * 1.15);
        const baseX = tip.x - ux * headLength;
        const baseY = tip.y - uy * headLength;
        // 线在箭头底部收住，不再从三角形中间穿过去
        linePoints = [...points.slice(0, -1), { x: baseX, y: baseY }];
        const leftX = baseX - uy * headHalf;
        const leftY = baseY + ux * headHalf;
        const rightX = baseX + uy * headHalf;
        const rightY = baseY - ux * headHalf;
        head = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        head.setAttribute(
          'points',
          `${tip.x},${tip.y} ${leftX},${leftY} ${rightX},${rightY}`,
        );
        head.setAttribute('fill', color);
      }

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'd',
        linePoints
          .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
          .join(' '),
      );
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', String(width));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');

      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('class', 'ghost-arrow__ink');
      group.setAttribute('opacity', '0.38');
      group.appendChild(path);
      if (head) {
        group.appendChild(head);
      }

      svg.appendChild(group);
      fragment.appendChild(svg);
    }

    ghostArrowLayerEl.replaceChildren(fragment);
    setGhostArrowVisibility(ghostArrowsVisible);
  }

  /**
   * 拖动中让绳子跟手：只重算挂在被拖对象上的那几条，其余绳子完全不碰。
   * 开销和「被拖动的绳子数」成正比，不是全量重绘。
   */
  function refreshRopesFor(ids) {
    if (!ropesLayerEl || ids.size === 0) {
      return;
    }
    if (lastBoard && (lastBoard.ghostArrows ?? []).length > 0) {
      renderGhostArrows(lastBoard.ghostArrows, lastBoard);
    }

    const affected = new Set();
    for (const id of ids) {
      for (const ropeId of ropesByAnchor.get(id) ?? []) {
        affected.add(ropeId);
      }
    }

    for (const ropeId of affected) {
      const group = ropeGroups.get(ropeId);
      const rope = ropeData.get(ropeId);
      if (!group || !rope) {
        continue;
      }
      const from = anchorPoint(rope.from);
      const to = anchorPoint(rope.to);
      if (!from || !to) {
        continue;
      }

      // 关掉物理时直接按解析曲线重算
      if (ropeDefaults.physics === 'none') {
        applyRopeGeometry(group, rope, from, to);
        continue;
      }

      // 打开物理：把这条绳子交给物理循环，由它逐帧重建几何
      if (!physicsStates.has(ropeId)) {
        if (physicsStates.size >= MAX_SIMULATED) {
          applyRopeGeometry(group, rope, from, to);
          continue;
        }
        physicsStates.set(ropeId, makePhysicsState(rope, from, to));
      }
      physicsStates.get(ropeId).lastKick = performance.now();
      startPhysicsLoop();
    }
  }

  // ---------- 绳子物理：只在被拖动时运行 ----------

  /** 同时模拟的绳子上限，避免一次拖一大片时掉帧 */
  const MAX_SIMULATED = 40;

  /** ropeId → 物理状态 */
  const physicsStates = new Map();
  let physicsFrame = 0;
  let physicsLast = 0;

  /** 一维阻尼弹簧：整体的惯性与回弹 */
  function makeSpring() {
    let x = 0;
    let v = 0;
    return {
      get value() {
        return x;
      },
      get settled() {
        return Math.abs(x) < 0.08 && Math.abs(v) < 0.8;
      },
      kick(impulse) {
        v += impulse;
      },
      step(dt) {
        const stiffness = 90;
        const damping = 11;
        v += (-stiffness * x - damping * v) * dt;
        x += v * dt;
      },
    };
  }

  function makePhysicsState(rope, from, to) {
    const base = { lastKick: performance.now(), from: { ...from }, to: { ...to } };

    if (ropeDefaults.physics === 'chain') {
      const analytic = ropeCurve(from, to, curveConfigFor(rope.style));
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const count = Math.max(6, Math.min(28, Math.round(dist / 36)));
      const chain = [];

      for (let i = 0; i < count; i += 1) {
        const point = analytic[Math.round((i / (count - 1)) * (analytic.length - 1))];
        chain.push({
          x: point.x,
          y: point.y,
          px: point.x,
          py: point.y,
          pinned: i === 0 || i === count - 1,
        });
      }

      const rest = [];
      for (let i = 0; i < count - 1; i += 1) {
        rest.push(Math.hypot(chain[i + 1].x - chain[i].x, chain[i + 1].y - chain[i].y));
      }

      return { ...base, mode: 'chain', chain, rest };
    }

    return { ...base, mode: 'spring', sag: makeSpring(), sway: makeSpring() };
  }

  /** 推进一帧，返回中心线点与「是否已经静止」 */
  function stepPhysics(state, rope, from, to, dt) {
    const analytic = ropeCurve(from, to, curveConfigFor(rope.style));

    if (state.mode === 'spring') {
      const dx = (from.x - state.from.x + (to.x - state.to.x)) / 2;
      const dy = (from.y - state.from.y + (to.y - state.to.y)) / 2;

      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        state.sag.kick(dy * 3.2);
        state.sway.kick(dx * 3.2);
      }

      state.from = { ...from };
      state.to = { ...to };
      state.sag.step(dt);
      state.sway.step(dt);

      const points = analytic.map((point, index) => {
        const s = index / (analytic.length - 1);
        const bump = 4 * s * (1 - s);
        return { x: point.x + state.sway.value * bump, y: point.y + state.sag.value * bump };
      });

      return { points, settled: state.sag.settled && state.sway.settled };
    }

    const chain = state.chain;
    const count = chain.length;
    const targets = new Array(count);

    // 两端钉死在锚点上，其余点朝解析曲线软拉
    for (let i = 0; i < count; i += 1) {
      const node = chain[i];
      const target = analytic[Math.round((i / (count - 1)) * (analytic.length - 1))];
      targets[i] = target;

      if (i === 0) {
        node.x = from.x;
        node.y = from.y;
        node.px = from.x;
        node.py = from.y;
        continue;
      }
      if (i === count - 1) {
        node.x = to.x;
        node.y = to.y;
        node.px = to.x;
        node.py = to.y;
        continue;
      }
      node.tx = target.x;
      node.ty = target.y;
    }

    /*
     * 约束长度跟着当前解析曲线走。
     * 如果沿用创建时的固定长度，绳子变短时总长度超过两端距离，
     * 质点只能互相挤压、弯成奇怪的折线；改成每帧按目标曲线的弧长重算，
     * 链子的总长永远和解析曲线一致，缩短时是平滑收拢。
     */
    for (let i = 0; i < count - 1; i += 1) {
      state.rest[i] = Math.max(
        0.5,
        Math.hypot(targets[i + 1].x - targets[i].x, targets[i + 1].y - targets[i].y),
      );
    }

    const limit = Math.min(dt, 1 / 30);
    let maxSpeed = 0;

    for (const node of chain) {
      if (node.pinned) {
        continue;
      }
      const vx = (node.x - node.px) * 0.9;
      const vy = (node.y - node.py) * 0.9;
      const pullX = (node.tx - node.x) * 0.06;
      const pullY = (node.ty - node.y) * 0.06;
      node.px = node.x;
      node.py = node.y;
      node.x += vx + pullX;
      node.y += vy + pullY;
      maxSpeed = Math.max(maxSpeed, Math.hypot(vx + pullX, vy + pullY));
    }

    // 距离约束：迭代几次把相邻点拉回原长，抖动才会沿绳子传
    for (let iter = 0; iter < 6; iter += 1) {
      for (let i = 0; i < count - 1; i += 1) {
        const a = chain[i];
        const b = chain[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const diff = ((d - state.rest[i]) / d) * 0.5;
        const ox = dx * diff;
        const oy = dy * diff;
        if (!a.pinned) {
          a.x += ox;
          a.y += oy;
        }
        if (!b.pinned) {
          b.x -= ox;
          b.y -= oy;
        }
      }
    }

    // 收敛判据用「离目标还有多远」，而不是速度：
    // 只看速度会在还差十几像素时就判为静止，收尾时就会看到形状跳一下
    let maxGap = 0;
    for (let i = 1; i < count - 1; i += 1) {
      const node = chain[i];
      maxGap = Math.max(maxGap, Math.hypot(node.tx - node.x, node.ty - node.y));
    }

    return {
      points: chain.map((node) => ({ x: node.x, y: node.y })),
      settled: maxGap < 1.5 && maxSpeed < 2,
    };
  }

  function startPhysicsLoop() {
    if (physicsFrame) {
      return;
    }
    physicsLast = 0;
    physicsFrame = requestAnimationFrame(physicsTick);
  }

  function stopPhysicsLoop() {
    if (physicsFrame) {
      cancelAnimationFrame(physicsFrame);
      physicsFrame = 0;
    }
    physicsLast = 0;
  }

  function physicsTick(now) {
    physicsFrame = 0;
    const dt = physicsLast ? Math.min((now - physicsLast) / 1000, 0.05) : 1 / 60;
    physicsLast = now;

    for (const [ropeId, state] of Array.from(physicsStates)) {
      const rope = ropeData.get(ropeId);
      const group = ropeGroups.get(ropeId);
      if (!rope || !group) {
        physicsStates.delete(ropeId);
        continue;
      }

      const from = anchorPoint(rope.from);
      const to = anchorPoint(rope.to);
      if (!from || !to) {
        physicsStates.delete(ropeId);
        continue;
      }

      const result = stepPhysics(state, rope, from, to, dt);
      applyRopeGeometry(group, rope, from, to, result.points);

      // 停手一段时间并且已经静止：收尾回解析曲线，退出模拟
      if (result.settled && now - state.lastKick > 250) {
        applyRopeGeometry(group, rope, from, to);
        physicsStates.delete(ropeId);
      }
    }

    if (physicsStates.size > 0) {
      startPhysicsLoop();
    }
  }

  // ---------- 绳子模式：依次点两个图钉 ----------

  /** 可以挂绳子的点：每张便签顶部的（伪）图钉 + 每颗裸图钉 */
  function collectAnchors() {
    const targets = [];

    for (const el of Array.from(notesLayerEl.children)) {
      const noteEl = /** @type {HTMLElement} */ (el);
      const id = idOf(noteEl);
      const left = parseFloat(noteEl.style.left);
      const top = parseFloat(noteEl.style.top);
      if (!id || !Number.isFinite(left) || !Number.isFinite(top)) {
        continue;
      }

      const width = parseFloat(noteEl.style.width);
      const boxWidth = Number.isFinite(width) ? width : 220;
      const classes = classOf(noteEl).split(/\s+/);
      let x = left + boxWidth / 2;
      if (classes.includes('note--pos-left')) {
        x = left + 26.5;
      } else if (classes.includes('note--pos-right')) {
        x = left + boxWidth - 26.5;
      }

      targets.push({ kind: 'note', id, x, y: top + 3 });
    }

    for (const el of Array.from(pinsLayerEl.children)) {
      const pinEl = /** @type {HTMLElement} */ (el);
      const id = idOf(pinEl);
      const x = parseFloat(pinEl.style.left);
      const y = parseFloat(pinEl.style.top);
      if (!id || !Number.isFinite(x) || !Number.isFinite(y)) {
        continue;
      }
      targets.push({ kind: 'pin', id, x, y });
    }

    return targets;
  }

  function updateRopeHint() {
    if (!ropeHintEl) {
      return;
    }
    if (!ropeMode) {
      ropeHintEl.hidden = true;
      return;
    }
    ropeHintEl.hidden = false;
    ropeHintEl.textContent = ropeMode.from
      ? '移动鼠标到另一个图钉，点击固定（Esc 取消）'
      : '点一个图钉作为起点（Esc 取消）';
  }

  function moveRopeCursor(x, y) {
    if (!ropeCursorEl) {
      return;
    }
    ropeCursorEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  function showRopeCursor(x, y) {
    if (!ropeCursorEl) {
      return;
    }
    moveRopeCursor(x, y);
    ropeCursorEl.hidden = false;
  }

  function hideRopeCursor() {
    if (!ropeCursorEl) {
      return;
    }
    ropeCursorEl.hidden = true;
  }

  function enterRopeMode() {
    ensureExclusiveMode('rope');
    refreshCursorMode();
    hideMenu();
    ropeMode = { from: null, targets: collectAnchors(), draft: null };
    viewportEl.classList.add('is-rope-mode');
    updateRopeHint();
    showRopeCursor(pointer.x, pointer.y);
  }

  function exitRopeMode() {
    if (!ropeMode) {
      return;
    }
    hideDraft();
    ropeMode = null;
    ropeTemplate = null;
    viewportEl.classList.remove('is-rope-mode');
    updateRopeHint();
    hideRopeCursor();
  }

  // ---------- 拖拽中的预览绳子 ----------

  function draftRope() {
    return {
      id: '__draft__',
      style: ropeDefaults.style,
      color: ropeDefaults.color,
      accent: ropeDefaults.accent,
      width: ropeDefaults.width,
    };
  }

  /** 起点确定后，拉着一条半透明的绳子跟着鼠标走 */
  function showDraft(fromTarget) {
    hideDraft();
    if (!ropesLayerEl || !fromTarget || !ropeMode) {
      return;
    }
    const el = svgNode('svg', { class: 'rope rope--draft', 'data-id': '__draft__' });
    ropesLayerEl.appendChild(el);
    ropeMode.draft = el;
    updateDraft(pointer.x, pointer.y);
  }

  function updateDraft(clientX, clientY) {
    if (!ropeMode || !ropeMode.draft || !ropeMode.from) {
      return;
    }
    const world = screenToWorld(clientX, clientY);
    const from = anchorPoint(ropeMode.from);
    if (!from) {
      return;
    }
    applyRopeGeometry(ropeMode.draft, draftRope(), from, world);
  }

  function hideDraft() {
    if (ropeMode && ropeMode.draft) {
      ropeMode.draft.remove();
      ropeMode.draft = null;
    }
  }

  /** 把一次点击解析成一个候选端点：先看点中了谁，再找最近的候选点 */
  function findAnchorTarget(domTarget, world) {
    const el = domTarget && typeof domTarget.closest === 'function' ? domTarget : null;

    const pinEl = el ? el.closest('.pin') : null;
    if (pinEl) {
      const id = idOf(pinEl);
      const found = ropeMode.targets.find((item) => item.kind === 'pin' && item.id === id);
      if (found) {
        return found;
      }
    }

    const noteEl = el ? el.closest('.note') : null;
    if (noteEl) {
      const id = idOf(noteEl);
      const found = ropeMode.targets.find((item) => item.kind === 'note' && item.id === id);
      if (found) {
        return found;
      }
    }

    // 没点中对象：找最近的候选点（阈值按屏幕像素折算成世界单位）
    let best = null;
    let bestDistance = 16 / camera.zoom;
    for (const target of ropeMode.targets) {
      const distance = Math.hypot(target.x - world.x, target.y - world.y);
      if (distance <= bestDistance) {
        best = target;
        bestDistance = distance;
      }
    }
    return best;
  }

  function pickAnchor(event) {
    const world = screenToWorld(event.clientX, event.clientY);
    const target = findAnchorTarget(event.target, world);

    // 点在空白处 = 取消
    if (!target) {
      exitRopeMode();
      return;
    }

    if (!ropeMode.from) {
      ropeMode.from = target;
      // 起点定了：拉一条预览绳子，跟着鼠标走
      showDraft(target);
      updateRopeHint();
      return;
    }

    // 同一个图钉点两次：忽略
    if (ropeMode.from.kind === target.kind && ropeMode.from.id === target.id) {
      return;
    }

    // 两个不同的图钉也可能重合（例如叠在一起），这种退化绳子不接受
    const startPoint = anchorPoint(ropeMode.from);
    const endPoint = anchorPoint(target);
    if (startPoint && endPoint && Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y) < 2) {
      return;
    }

    createRope(ropeMode.from, target);
    const oldHost = hostSupportsRope === false;
    exitRopeMode();

    // 退出模式后再提示，否则会被模式提示覆盖
    if (oldHost) {
      showToast('扩展宿主还是旧版本，不认识「新建绳子」消息，请重启（Ctrl+Shift+F5）', 8000);
    }
  }

  function showToast(text, ms) {
    if (!ropeHintEl || ropeMode) {
      return;
    }
    ropeHintEl.hidden = false;
    ropeHintEl.textContent = text;
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (!ropeMode) {
        ropeHintEl.hidden = true;
      }
    }, ms);
  }

  function createRope(from, to) {
    const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
    const id =
      cryptoApi && typeof crypto.randomUUID === 'function'
        ? cryptoApi.randomUUID()
        : `rope-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    // 宿主太旧时立刻提示，不用等回执
    const oldHost = hostSupportsRope === false;
    const seqAtPost = renderSeq;

    const template = ropeTemplate ?? ropeDefaults;
    vscode.postMessage({
      type: 'addRope',
      rope: {
        id,
        from: { kind: from.kind, id: from.id },
        to: { kind: to.kind, id: to.id },
        style: template.style,
        color: template.color,
        accent: template.accent,
        width: template.width,
        head: template.head ?? 'none',
        tail: template.tail ?? 'none',
      },
    });
    console.log('[ncnote] 已发送 addRope', id);

    pendingRopeId = id;
    if (pendingRopeTimer) {
      clearTimeout(pendingRopeTimer);
    }

    const checkPending = (mayRetry) => {
      if (pendingRopeId !== id) {
        return; // 已收到回执并清掉
      }

      if (renderSeq > seqAtPost) {
        // 有渲染回来，但里面没有这条绳子：只留日志
        pendingRopeId = null;
        console.warn('[ncnote] 绳子写回后没有出现在渲染结果里：', id);
        return;
      }

      // 一条渲染都没回来：先主动请求一次，再给一次机会
      if (mayRetry) {
        console.log('[ncnote] 没收到渲染结果，重新请求一次');
        vscode.postMessage({ type: 'ready' });
        pendingRopeTimer = setTimeout(() => checkPending(false), 2000);
        return;
      }

      pendingRopeId = null;
      showToast('扩展没有回传渲染结果：扩展宿主可能还是旧版本，请重启（Ctrl+Shift+F5）', 9000);
    };

    pendingRopeTimer = setTimeout(() => checkPending(true), 1500);
  }

  /** 标题栏：整页左上角的一块矩形，高度由文字决定 */
  function renderTitle() {
    hideTip();

    if (!titleText) {
      titleLayerEl.replaceChildren();
      return;
    }

    const style = titleStyle ?? {};
    const el = document.createElement('div');
    el.className =
      'title' +
      ` title--align-${style.align ?? 'center'}` +
      ` title--border-${style.border ?? 'topBottom'}` +
      ` title--mat-${style.material ?? 'metal'}` +
      (style.collapsed ? ' title--collapsed' : '');
    el.style.setProperty('--title-width', `${style.width ?? 320}px`);
    el.style.setProperty('--title-size', `${style.size ?? 16}px`);
    el.style.setProperty('--title-border', style.color ?? '#9aa0a6');
    el.style.setProperty('--title-alpha', String(style.opacity ?? 0.45));

    // 四段边框：具体显示哪几条由形态 class 决定
    for (const edge of ['top', 'bottom', 'left', 'right']) {
      const bar = document.createElement('span');
      bar.className = `title__bar title__bar--${edge}`;
      el.appendChild(bar);
    }

    const text = document.createElement('span');
    text.className = 'title__text';
    text.textContent = titleText;
    el.appendChild(text);

    // 悬停看简介：标题位置固定，所以提示气泡的位置也是固定的
    el.addEventListener('pointerenter', () => scheduleTip(el));
    el.addEventListener('pointerleave', hideTip);

    titleLayerEl.replaceChildren(el);
  }

  // ---------- 标题简介气泡 ----------

  /** @type {ReturnType<typeof setTimeout> | null} */
  let tipTimer = null;

  function scheduleTip(el) {
    if (!titleDescription) {
      return;
    }

    hideTip();
    tipTimer = setTimeout(() => {
      tipTimer = null;
      if (!el.isConnected) {
        return;
      }
      tipEl.textContent = titleDescription;
      tipEl.style.left = '0';
      tipEl.style.top = `${el.offsetHeight + 6}px`;
      tipEl.hidden = false;
    }, TIP_DELAY);
  }

  function hideTip() {
    if (tipTimer !== null) {
      clearTimeout(tipTimer);
      tipTimer = null;
    }
    tipEl.hidden = true;
  }

  /** @param {{ name: string, board?: any, decoration: string[], vars?: Record<string,string>, title?: any, error?: string, warnings?: string[] }} payload */
  /** 每次渲染自增：用来判断「发出请求后有没有回传过渲染结果」 */
  let renderSeq = 0;

  function render(payload) {
    renderSeq += 1;
    try {
      renderInner(payload);
    } catch (error) {
      // 渲染异常绝不能悄悄吞掉：显示出来，否则页面上什么都看不到
      console.error('[ncnote] 渲染失败', error);
      showToast(`渲染出错：${(error && error.message) || error}`, 12000);
    }
  }

  function renderInner(payload) {
    boardName = payload.name;
    const board = payload.board;

    // 重渲染会换掉元素，菜单里可能正引用着旧元素，先收起
    hideMenu();

    if (payload.title) {
      titleStyle = payload.title;
    }

    // 数值型设置（如文字下移）通过 CSS 变量传给便签
    for (const [name, value] of Object.entries(payload.vars ?? {})) {
      worldEl.style.setProperty(name, value);
    }

    // 图标表：内置 + 文件内嵌（扩展侧已合并好）
    if (payload.icons && typeof payload.icons === 'object') {
      iconMap = payload.icons;
    }

    // 公式输入语法（目前只有 latex；以后可以扩成 unicodemath）
    if (payload.math && typeof payload.math.input === 'string') {
      mathInputMode = payload.math.input;
    }

    // 便签动效强度：low / mid / high（high 暂时按 mid 处理）
    if (payload.motion && typeof payload.motion.level === 'string') {
      motionLevel = payload.motion.level;
    }

    // 每种便签各自的外观：整份替换（字段少一个就退回默认值）
    if (payload.styles && typeof payload.styles === 'object') {
      for (const kind of ['text', 'table', 'photo', 'todo', 'annotation', 'shader']) {
        const source = payload.styles[kind];
        if (source && typeof source === 'object') {
          const next = { ...noteStyles[kind] };
          for (const field of ['paper', 'pin', 'pos', 'shadow', 'rotate', 'press', 'font']) {
            if (typeof source[field] === 'string') {
              next[field] = source[field];
            }
          }
          noteStyles[kind] = next;
        }
      }
    }

    // 标签尺寸（用于沿边摆放）
    if (payload.tag) {
      if (Number.isFinite(payload.tag.width)) {
        tagWidth = payload.tag.width;
      }
      if (Number.isFinite(payload.tag.height)) {
        tagHeight = payload.tag.height;
      }
      if (Number.isFinite(payload.tag.gap)) {
        tagGap = Math.max(0, Math.min(8, payload.tag.gap));
      }
      if (typeof payload.tag.shape === 'string') {
        tagShape = payload.tag.shape;
      }
      applyTagShape();
    }

    applyBackground(payload.background);

    if (!board) {
      notesLayerEl.replaceChildren();
      pinsLayerEl.replaceChildren();
      ropesLayerEl?.replaceChildren();
      ghostArrowLayerEl?.replaceChildren();
      setGhostArrowVisibility(false);
      titleText = '';
      renderTitle();
      errorEl.hidden = false;
      errorEl.textContent = `无法解析 ${payload.name}\n\n${payload.error ?? '未知错误'}`;
      noteCount = 0;
      warningCount = 0;
      updateHud();
      return;
    }

    titleText = board.title ?? '';
    titleDescription = board.description ?? '';
    renderTitle();

    errorEl.hidden = true;
    // 只有第一次渲染用文件里的视角；之后文档/设置再变也不该把用户拽回去
    if (!cameraReady) {
      camera = { ...board.camera };
      cameraReady = true;
    }
    applyCamera();
    barePinStyle = payload.barePin === 'thumbtack' ? 'thumbtack' : 'round';
    // 新宿主会下发绳子的默认外观；没有就是旧版本
    hostSupportsRope = Boolean(payload.rope);
    if (payload.rope) {
      ropeDefaults = {
        style: payload.rope.style ?? ropeDefaults.style,
        color: payload.rope.color ?? ropeDefaults.color,
        accent: payload.rope.accent ?? ropeDefaults.accent,
        width: payload.rope.width ?? ropeDefaults.width,
        physics: payload.rope.physics ?? ropeDefaults.physics,
      };
    }
    if (payload.ink && Array.isArray(payload.ink.colors)) {
      const next = payload.ink.colors
        .filter((value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
        .slice(0, 8);
      if (next.length > 0) {
        inkPalette = next;
        if (!inkPalette.includes(inkColor)) {
          inkColor = inkPalette[0];
        }
      }
    }

    if (payload.selection) {
      const pick = (value, allowed) => (allowed.includes(String(value ?? '')) ? String(value) : 'ring');
      noteSelectionStyle = pick(payload.selection.note, NOTE_SELECTION_STYLES);
      ropeSelectionStyle = pick(payload.selection.rope, LINE_SELECTION_STYLES);
      pinSelectionStyle = pick(payload.selection.pin, LINE_SELECTION_STYLES);
    }
    if (payload.arrow) {
      arrowDefaults = {
        style: typeof payload.arrow.style === 'string' ? payload.arrow.style : arrowDefaults.style,
        color: typeof payload.arrow.color === 'string' ? payload.arrow.color : arrowDefaults.color,
        accent: typeof payload.arrow.accent === 'string' ? payload.arrow.accent : arrowDefaults.accent,
        width: Number.isFinite(payload.arrow.width) ? payload.arrow.width : arrowDefaults.width,
        head: typeof payload.arrow.head === 'string' ? payload.arrow.head : arrowDefaults.head,
        tail: typeof payload.arrow.tail === 'string' ? payload.arrow.tail : arrowDefaults.tail,
      };
    }
    if (payload.ghostArrow) {
      ghostArrowDefaults = {
        color:
          typeof payload.ghostArrow.color === 'string'
            ? payload.ghostArrow.color
            : ghostArrowDefaults.color,
        width: Number.isFinite(payload.ghostArrow.width)
          ? Math.max(1, Math.min(60, payload.ghostArrow.width))
          : ghostArrowDefaults.width,
      };
    }
    if (payload.braid) {
      braidSettings = {
        curve: payload.braid.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.braid.sag) ? payload.braid.sag : braidSettings.sag,
        rough: Number.isFinite(payload.braid.rough) ? payload.braid.rough : braidSettings.rough,
        shadow: payload.braid.shadow !== 'none',
      };
    }
    if (payload.ribbon) {
      ribbonSettings = {
        curve: payload.ribbon.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.ribbon.sag) ? payload.ribbon.sag : ribbonSettings.sag,
        gloss: Number.isFinite(payload.ribbon.gloss) ? payload.ribbon.gloss : ribbonSettings.gloss,
        twist: Number.isFinite(payload.ribbon.twist) ? payload.ribbon.twist : ribbonSettings.twist,
        shadow: payload.ribbon.shadow !== 'none',
      };
    }
    if (payload.chain) {
      chainSettings = {
        curve: payload.chain.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.chain.sag) ? payload.chain.sag : chainSettings.sag,
        shadow: payload.chain.shadow !== 'none',
      };
    }
    if (payload.cable) {
      cableSettings = {
        curve: payload.cable.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.cable.sag) ? payload.cable.sag : cableSettings.sag,
        gloss: Number.isFinite(payload.cable.gloss) ? payload.cable.gloss : cableSettings.gloss,
        shadow: payload.cable.shadow !== 'none',
      };
    }
    if (payload.twisted) {
      twistedSettings = {
        curve: payload.twisted.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.twisted.sag) ? payload.twisted.sag : twistedSettings.sag,
        pitch: Number.isFinite(payload.twisted.pitch) ? payload.twisted.pitch : twistedSettings.pitch,
        shadow: payload.twisted.shadow !== 'none',
      };
    }
    if (payload.line) {
      lineSettings = {
        curve: payload.line.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.line.sag) ? payload.line.sag : lineSettings.sag,
        dash: Number.isFinite(payload.line.dash) ? payload.line.dash : lineSettings.dash,
      };
    }
    if (payload.duo) {
      duoSettings = {
        curve: payload.duo.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.duo.sag) ? payload.duo.sag : duoSettings.sag,
        period: Number.isFinite(payload.duo.period) ? payload.duo.period : duoSettings.period,
        slant: Number.isFinite(payload.duo.slant) ? payload.duo.slant : duoSettings.slant,
      };
    }
    if (payload.tape) {
      tapeSettings = {
        curve: payload.tape.curve === 'parabola' ? 'parabola' : 'catenary',
        sag: Number.isFinite(payload.tape.sag) ? payload.tape.sag : tapeSettings.sag,
        gloss: Number.isFinite(payload.tape.gloss) ? payload.tape.gloss : tapeSettings.gloss,
        shadow: payload.tape.shadow !== 'none',
      };
    }

    // 把最新的绳子形状设置交给共享渲染模块（画板与面板同一套绘制）
    syncRopeSettings();
    renderNotes(board.notes, payload.decoration ?? []);
    renderPins(board.pins ?? []);
    // 绳子要在便签之后画：它需要读便签上的钉子位置
    renderRopes(board.ropes ?? [], board);
    // 幽灵箭头也依赖便签的实际尺寸；只有灯泡打开时才显示
    renderGhostArrows(board.ghostArrows ?? [], board);
    renderInk(board.ink ?? []);
    renderInkPalette();
    renderLegend(board.legend);

    // 新建的绳子已经写回来了：清掉等待状态与提示
    if (pendingRopeId && (board.ropes ?? []).some((item) => item.id === pendingRopeId)) {
      pendingRopeId = null;
      if (pendingRopeTimer) {
        clearTimeout(pendingRopeTimer);
        pendingRopeTimer = null;
      }
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (!ropeMode) {
        ropeHintEl.hidden = true;
      }
    }

    console.log(
      `[ncnote] render：便签 ${board.notes.length} / 图钉 ${(board.pins ?? []).length} / 绳子 ${(board.ropes ?? []).length}`,
    );
    // 绳子模式下，重渲染后候选点坐标要更新
    if (ropeMode) {
      ropeMode.targets = collectAnchors();
      // 预览绳子被重渲染冲掉了：重新挂一条
      if (ropeMode.from) {
        showDraft(ropeMode.from);
      }
    }
    // 元素是新造的，选中态要按 id 重新贴回去
    applySelection();

    // 刚新建的图钉：渲染后选中它，方便立刻拖到想要的位置
    if (pendingSelectId && findObject(pendingSelectId)) {
      selectOnly(pendingSelectId);
      pendingSelectId = null;
    }

    // 刚新建的便签：等它出现后自动打开编辑弹窗
    if (pendingEditId) {
      const fresh = Array.from(notesLayerEl.children).find(
        (el) => /** @type {HTMLElement} */ (el).dataset?.id === pendingEditId,
      );
      pendingEditId = null;
      if (fresh) {
        openEditor(/** @type {HTMLElement} */ (fresh));
      }
    }

    noteCount = board.notes.length;
    warningCount = (payload.warnings ?? []).length;
    updateHud();
  }

  // ---------- 交互：平移 ----------

  function startEdgeLoop() {
    if (edgeFrame) {
      return;
    }
    edgeLast = 0;
    edgeFrame = requestAnimationFrame(edgeTick);
  }

  function stopEdgeLoop() {
    if (edgeFrame) {
      cancelAnimationFrame(edgeFrame);
      edgeFrame = 0;
    }
    edgeLast = 0;
  }

  /** 指针贴边时持续位移；靠 requestAnimationFrame 驱动，不依赖 pointermove */
  function edgeTick(now) {
    if (!drag) {
      edgeFrame = 0;
      return;
    }

    const dt = edgeLast ? Math.min((now - edgeLast) / 1000, 0.05) : 0;
    edgeLast = now;

    const rect = viewportEl.getBoundingClientRect();
    const px = pointer.x - rect.left;
    const py = pointer.y - rect.top;
    const width = viewportEl.clientWidth;
    const height = viewportEl.clientHeight;

    const vx = edgeSpeed(px, width);
    const vy = edgeSpeed(py, height);

    if (vx || vy) {
      // vx > 0（靠右）意味着要看到右边的内容，于是世界向左移 → pan 减小
      camera.x -= vx * EDGE_SPEED * dt;
      camera.y -= vy * EDGE_SPEED * dt;
      applyCamera();
      if (drag.kind === 'marquee') {
        // 画面在动、框没动，相交关系要重算
        updateMarquee(pointer.x, pointer.y);
      } else {
        // 已经在帧循环里了，顺手取消排队的重绘，避免同一帧算两次
        cancelDragFrame();
        updateDragGeometry();
      }
    }

    edgeFrame = requestAnimationFrame(edgeTick);
  }

  /** 返回 -1..1 的强度：0 表示不在边缘，±1 表示贴得最近 */
  function edgeSpeed(value, size) {
    if (value < EDGE) {
      return -(1 - value / EDGE);
    }
    if (value > size - EDGE) {
      return 1 - (size - value) / EDGE;
    }
    return 0;
  }

  // ---------- 交互：聚焦 ----------

  /** 单击便签：把它移到视口正中间。只接受便签（有行内坐标的元素） */
  function focusNote(el) {
    const left = parseFloat(el.style.left);
    const top = parseFloat(el.style.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      return;
    }

    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const worldX = left + width / 2;
    const worldY = top + height / 2;

    animateCamera({
      x: viewportEl.clientWidth / 2 - worldX * camera.zoom,
      y: viewportEl.clientHeight / 2 - worldY * camera.zoom,
      zoom: camera.zoom,
    });
  }

  /** 拖拽中：整组便签跟着指针走。相机也可能在动（边缘位移/缩放），所以单独成函数 */
  function updateDragGeometry() {
    if (!drag) {
      return;
    }
    const isInkDrag = drag.kind === 'ink';
    const isObjectDrag = drag.kind === 'drag' || drag.kind === 'pin';
    if (!isInkDrag && !isObjectDrag) {
      return;
    }
    if (!isInkDrag && !drag.group) {
      return;
    }

    const rect = viewportEl.getBoundingClientRect();
    const worldX = (pointer.x - rect.left - camera.x) / camera.zoom;
    const worldY = (pointer.y - rect.top - camera.y) / camera.zoom;

    let dx = 0;
    let dy = 0;
    if (isInkDrag) {
      // 从笔迹起手：以世界坐标差为准
      dx = worldX - drag.startWorld.x;
      dy = worldY - drag.startWorld.y;
    } else {
      // 以「被按住的那张」为基准算位移，再整组平移
      dx = worldX - drag.grabX - drag.noteLeft;
      dy = worldY - drag.grabY - drag.noteTop;
    }
    drag.lastDx = dx;
    drag.lastDy = dy;

    // 便签 / 图钉整组
    const moved = new Set();
    for (const member of drag.group ?? []) {
      member.el.style.left = `${member.left + dx}px`;
      member.el.style.top = `${member.top + dy}px`;
      const id = idOf(member.el);
      if (id) {
        moved.add(id);
      }
    }

    // 选中的笔迹跟着一起走（重建后由 applyInkDragTransform 补上）
    applyInkDragTransform();

    // 绳子立刻跟着动，而不是等提交后的整板重绘
    refreshRopesFor(moved);
    if ((lastBoard?.ink ?? []).some((stroke) => stroke.noteId)) {
      refreshBoundInk();
    }

    // 摆动：角度由横向速度决定，做一次指数平滑，避免抖动
    if (drag.swayEl && drag.swayEl.isConnected) {
      let target = Math.max(-4.2, Math.min(4.2, -(drag.vx ?? 0) * 0.18));
      // 图钉在一侧时，纸更愿意朝「对侧」下垂：
      // 图钉在左 → 整体偏向正角度（右下坠），朝图钉那侧摆则压小
      if (drag.pinSide === 'left') {
        target = target >= 0 ? target * 1.35 + 0.8 : target * 0.55;
      } else if (drag.pinSide === 'right') {
        target = target <= 0 ? target * 1.35 - 0.8 : target * 0.55;
      }
      drag.sway = (drag.sway ?? 0) * 0.72 + target * 0.28;
      drag.sway = Math.max(-5, Math.min(5, drag.sway));
      drag.swayEl.style.setProperty('--note-sway', `${drag.sway.toFixed(2)}deg`);

      /*
       * 阴影跟着纸面朝向走：纸往哪边甩，抬起来的那一侧阴影就更深、
       * 投影也往那一侧偏——所以拖得越快，影子越大越暗。
       */
      const speed = Math.abs(drag.vx ?? 0) + Math.abs(drag.vy ?? 0) * 0.6;
      const shadowX = Math.max(-26, Math.min(26, (drag.vx ?? 0) * 1.3));
      const shadowAlpha = Math.min(0.7, 0.34 + speed * 0.02);
      const shadowBlur = Math.min(46, 24 + speed * 1.1);
      drag.swayEl.style.setProperty('--note-shadow-x', `${shadowX.toFixed(1)}px`);
      drag.swayEl.style.setProperty('--note-shadow-alpha', shadowAlpha.toFixed(3));
      drag.swayEl.style.setProperty('--note-shadow-blur', `${shadowBlur.toFixed(0)}px`);
    }

    // 高档：四角弹簧 + 单应变换，整张纸弯起来
    if (drag.bend) {
      stepBend(drag, performance.now());
    }

    /*
     * 极高：下缘卷起。只卷纸面这一层——纸面被裁掉下缘、卷起来的那段
     * 用一条渐变带子画出纸背与明暗，再往下投一层影子。
     * 文字不参与形变，被卷起的部分会被带子盖住。
     */
    if (motionLevel === 'extreme' && drag.swayEl) {
      const billowEl = drag.swayEl;
      const speed = Math.abs(drag.vx ?? 0) + Math.abs(drag.vy ?? 0) * 0.5;
      const cut = Math.max(0, Math.min(42, speed * 1.4));
      const skew = Math.max(-14, Math.min(14, (drag.vx ?? 0) * 0.5));

      // 迟滞：起卷阈值 1.5px，收卷阈值 0.5px，避免在临界值附近来回闪
      const threshold = billowEl.classList.contains('is-billowing') ? 0.5 : 1.5;
      if (cut > threshold) {
        billowEl.classList.add('is-billowing');
        billowEl.style.setProperty('--billow-cut', `${cut.toFixed(1)}px`);
        billowEl.style.setProperty('--billow-skew', `${skew.toFixed(1)}deg`);
        billowEl.style.setProperty(
          '--billow-shadow',
          Math.min(0.5, 0.16 + speed * 0.012).toFixed(3),
        );
      } else if (billowEl.classList.contains('is-billowing')) {
        billowEl.classList.remove('is-billowing');
      }
    }
  }

  /**
   * 高档动效：四个角各挂一根弹簧，速度驱动它们滞后，再用单应矩阵
   * 把纸从「矩形」映射成「歪掉的四边形」，连同文字一起弯。
   */
  function stepBend(drag, now) {
    const bend = drag.bend;
    const el = drag.swayEl;
    if (!bend || !el || !el.isConnected) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - bend.last) / 1000));
    bend.last = now;

    const vx = drag.vx ?? 0;
    const vy = drag.vy ?? 0;
    const w = bend.w;
    const h = bend.h;
    // 慢速拖动时不抖，速度上来以后抖动幅度跟着涨
    const wobble = Math.min(1, Math.hypot(vx, vy) / 18);

    for (let i = 0; i < 4; i += 1) {
      const corner = bend.corners[i];
      const isBottom = i >= 2;
      const isRight = i === 1 || i === 2;

      /*
       * 左右两条边必须保持竖直：所以同一条边上的上下两个角位移相同。
       * 拖尾的一侧整体滞后（1.5），前缘一侧被带着前探（-0.35）——
       * 这只是把矩形拉宽/压窄，不会像之前那样把竖边剪成斜的。
       * 「上下两边张开」由后面的法向透视负责。
       */
      const xFactor = vx === 0 ? 0 : (isRight === vx > 0 ? 1.5 : -0.35);
      const yFactor = vy === 0 ? 0 : (isBottom === vy > 0 ? 1.5 : -0.35);
      // 抖动只按「哪一侧」取相位，同侧的上下两个角必须完全一致，竖边才不会歪
      const phase =
        Math.sin(now / 85 + (isRight ? 1.7 : 0)) *
        (0.4 + wobble * 0.8) *
        Math.min(1, Math.abs(vx) / 10);

      const tx = Math.max(-34, Math.min(34, -vx * 0.75 * xFactor + phase));
      const ty = Math.max(-34, Math.min(34, -vy * 0.75 * yFactor));

      corner.vx += ((tx - corner.dx) * 130 - corner.vx * 15) * dt;
      corner.vy += ((ty - corner.dy) * 130 - corner.vy * 15) * dt;
      corner.dx = Math.max(-38, Math.min(38, corner.dx + corner.vx * dt));
      corner.dy = Math.max(-38, Math.min(38, corner.dy + corner.vy * dt));
    }

    const quad = [
      { x: bend.corners[0].dx, y: bend.corners[0].dy },
      { x: w + bend.corners[1].dx, y: bend.corners[1].dy },
      { x: w + bend.corners[2].dx, y: h + bend.corners[2].dy },
      { x: bend.corners[3].dx, y: h + bend.corners[3].dy },
    ];

    /*
     * 法向变化：纸面绕竖轴转一点，形成「侧梯形」。
     * 向右拖时纸面朝左，右侧离开观察者、左侧靠近——
     * 于是右边收窄、左边放大，近处的角也会稍微变高。
     */
    const tiltNormal = Math.max(-0.24, Math.min(0.24, vx * 0.018));
    if (tiltNormal !== 0) {
      const cos = Math.cos(tiltNormal);
      const sin = Math.sin(tiltNormal);
      const halfW = w / 2;
      const halfH = h / 2;
      const perspective = 520;
      for (let i = 0; i < 4; i += 1) {
        const x = quad[i].x;
        const y = quad[i].y;
        const depth = (x - halfW) * sin;
        const shrink = perspective / (perspective + depth);
        quad[i] = {
          x: halfW + (x - halfW) * cos * shrink,
          y: halfH + (y - halfH) * shrink,
        };
      }
    }

    // 单位正方形 → 四边形；输入坐标要从像素缩放到单位
    const warp = mat3Mul(homography3(quad), affine3(1 / w, 0, 0, 0, 1 / h, 0));

    // 倾斜 / 摆动 / 抬起合成一个矩阵，统一写进 inline transform
    let base = rotateAbout3((bend.tilt * Math.PI) / 180, w / 2, h / 2);
    base = mat3Mul(
      rotateAbout3(((drag.sway ?? 0) * Math.PI) / 180, drag.grabX, drag.grabY),
      base,
    );
    base = mat3Mul(scaleAbout3(1.045, w / 2, h / 2), base);

    el.style.transform = toMatrix3d(mat3Mul(warp, base));
  }

  /** 待执行的拖动重绘（合并到下一帧） */
  let dragFrame = 0;

  /**
   * pointermove 的触发频率可能远高于刷新率（游戏鼠标能到 1000Hz），
   * 所以只记「有新位置」，真正的重绘合并到下一帧做一次。
   */
  function scheduleDragUpdate() {
    if (dragFrame) {
      return;
    }
    dragFrame = requestAnimationFrame(() => {
      dragFrame = 0;
      updateDragGeometry();
    });
  }

  function cancelDragFrame() {
    if (dragFrame) {
      cancelAnimationFrame(dragFrame);
      dragFrame = 0;
    }
  }

  /** 收集这次拖动要一起移动的便签：按住的这张 + 选择集里其他便签 */
  function collectDragGroup(pressed) {
    const members = [];
    const pressedId = idOf(pressed);

    // 只收集便签和图钉：绳子跟着两端走，不参与整组平移
    for (const noteEl of draggableObjects()) {
      const id = idOf(noteEl);
      if (!id) {
        continue;
      }
      if (noteEl !== pressed && !selectedIds.has(id)) {
        continue;
      }

      const left = parseFloat(noteEl.style.left);
      const top = parseFloat(noteEl.style.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) {
        continue;
      }
      members.push({ el: noteEl, left, top });
    }

    // 兜底：至少要把按住的那张放进去
    if (!members.some((member) => member.el === pressed) && pressedId) {
      members.push({
        el: pressed,
        left: parseFloat(pressed.style.left),
        top: parseFloat(pressed.style.top),
      });
    }

    return members;
  }

  /** 提交一次「整组」移动：便签/图钉坐标 + 笔迹位移，一次写盘 */
  function commitSelectionMove(group, inkIds, dx, dy) {
    const items = [];
    for (const member of group ?? []) {
      const id = idOf(member.el);
      if (!id) {
        continue;
      }
      items.push({
        id,
        x: Math.round(parseFloat(member.el.style.left) * 10) / 10,
        y: Math.round(parseFloat(member.el.style.top) * 10) / 10,
      });
    }

    const noteIds = [];
    for (const item of items) {
      if ((lastBoard?.notes ?? []).some((note) => note.id === item.id)) {
        noteIds.push(item.id);
      }
    }

    const ink = (inkIds ?? []).map((id) => ({ id, dx, dy }));
    if (items.length === 0 && ink.length === 0) {
      return;
    }

    vscode.postMessage({ type: 'moveSelection', items, ink, noteIds });
  }

  // ---------- 复制 / 粘贴 ----------

  const CLIPBOARD_MAX_ITEMS = 200;
  /** 最近一次复制是不是板内对象（决定 Ctrl+V 要不要走内部粘贴） */
  let hasInternalCopy = false;
  /** 复制时写进系统剪贴板的文本，用来判断剪贴板有没有被外部改过 */
  let lastCopiedText = '';

  /** 输入框里按 Ctrl+C/V 要留给输入框自己 */
  function isTypingTarget(el) {
    const tag = String(el?.tagName ?? '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(el?.isContentEditable);
  }

  /** 从当前选中集里抽出要复制的对象（便签 / 裸图钉 / 绳子） */
  function buildClipboardPayload() {
    const board = lastBoard;
    if (!board) {
      return null;
    }
    const notes = (board.notes ?? []).filter((note) => selectedIds.has(note.id));
    const pins = (board.pins ?? []).filter((pin) => selectedIds.has(pin.id));
    const ropes = (board.ropes ?? []).filter((rope) => selectedIds.has(rope.id));
    const ink = (board.ink ?? [])
      .filter((stroke) => selectedIds.has(stroke.id))
      .map((stroke) => {
        if (!stroke.noteId) {
          return stroke;
        }
        const rect = noteRectOf(stroke.noteId);
        if (!rect) {
          return stroke;
        }
        // 绑定的荧光笔：复制时换算成世界坐标，粘贴后不再绑定
        const { noteId, ...rest } = stroke;
        void noteId;
        return {
          ...rest,
          points: stroke.points.map((value, index) => Math.round((value + (index % 2 === 0 ? rect.x : rect.y)) * 10) / 10),
        };
      });

    if (notes.length + pins.length + ropes.length + ink.length === 0) {
      return null;
    }
    if (notes.length + pins.length + ropes.length + ink.length > CLIPBOARD_MAX_ITEMS) {
      showToast(`一次最多复制 ${CLIPBOARD_MAX_ITEMS} 个对象`);
      return null;
    }
    return { notes, pins, ropes, ink };
  }

  function copySelection() {
    const payload = buildClipboardPayload();
    if (!payload) {
      return false;
    }
    vscode.postMessage({ type: 'copy', payload });
    const count = payload.notes.length + payload.pins.length + payload.ropes.length + payload.ink.length;
    showToast(`已复制 ${count} 项`);
    return true;
  }

  function pasteClipboard() {
    vscode.postMessage({ type: 'paste', at: screenToWorld(pointer.x, pointer.y) });
  }

  /** 读 Blob 成 data URL（顺带拿到原始 base64） */
  function readBlobDataUrl(blob) {
    return new Promise((resolve) => {
      if (typeof FileReader !== 'function') {
        resolve('');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  }

  function newId(prefix) {
    const api = typeof crypto !== 'undefined' ? crypto : undefined;
    if (api && typeof api.randomUUID === 'function') {
      return api.randomUUID();
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /** 把剪贴板里的图片做成图片便签（原图进二进制段，显示版用来渲染） */
  async function pasteClipboardImages(items) {
    const world = screenToWorld(pointer.x, pointer.y);
    let offset = 0;
    let created = 0;

    for (const item of items) {
      const file = item.getAsFile?.();
      if (!file) {
        continue;
      }
      if (file.size > 40 * 1024 * 1024) {
        showToast('有图片超过 40MB，已跳过');
        continue;
      }

      const dataUrl = await readBlobDataUrl(file);
      if (!dataUrl) {
        continue;
      }
      const display = await compressImage(dataUrl);
      if (!display) {
        showToast('这张图片读不出来，已跳过');
        continue;
      }

      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      vscode.postMessage({
        type: 'pasteImageNote',
        id: newId('photo'),
        x: world.x + offset,
        y: world.y + offset,
        image: {
          ...display,
          full: {
            mime: file.type || display.mime,
            width: display.width,
            height: display.height,
            data: base64,
          },
        },
      });
      offset += 28;
      created += 1;
    }

    if (created > 0) {
      showToast(created > 1 ? `已粘贴 ${created} 张图片` : '已粘贴图片');
    }
    return created;
  }

  // ---------- 图例 ----------

  /** 当前文件的图例数据 */
  let legendData = { collapsed: false, items: [] };
  /** 图章模式：{ sample } */
  let legendStamp = null;
  /** 编辑弹窗当前要保存的选择 */
  let legendDraftIds = [];

  /** 用当前选择生成一份样例（与扩展侧的 buildLegendSample 规则一致） */
  function legendSampleFromSelection() {
    const board = lastBoard;
    if (!board) {
      return null;
    }
    const ids = new Set(selectedIds);
    if (ids.size === 0) {
      return null;
    }

    const notes = (board.notes ?? [])
      .filter((note) => ids.has(note.id))
      .map((note) => {
        const next = { ...note };
        if (next.kind === 'photo') {
          delete next.image;
        }
        return next;
      });
    const pins = (board.pins ?? []).filter((pin) => ids.has(pin.id)).map((pin) => ({ ...pin }));
    const ink = (board.ink ?? [])
      .filter((stroke) => ids.has(stroke.id))
      .map((stroke) => {
        const next = { ...stroke, points: [...(stroke.points ?? [])] };
        if (next.noteId && !ids.has(next.noteId)) {
          const rect = noteRectOf(next.noteId);
          if (rect) {
            next.points = next.points.map((value, index) =>
              Math.round((value + (index % 2 === 0 ? rect.x : rect.y)) * 10) / 10,
            );
          }
          delete next.noteId;
        }
        return next;
      });

    const noteIds = new Set(notes.map((note) => note.id));
    const pinIds = new Set(pins.map((pin) => pin.id));
    let ropes = [];
    if (ids.size === 1) {
      const only = (board.ropes ?? []).find((rope) => ids.has(rope.id));
      if (only) {
        ropes = [
          {
            ...only,
            from: { kind: 'pin', id: '__legend__' },
            to: { kind: 'pin', id: '__legend2__' },
          },
        ];
      }
    } else {
      ropes = (board.ropes ?? [])
        .filter((rope) => ids.has(rope.id))
        .filter((rope) => {
          const ok = (anchor) =>
            anchor?.kind === 'note' ? noteIds.has(anchor.id) : anchor?.kind === 'pin' ? pinIds.has(anchor.id) : false;
          return ok(rope.from) && ok(rope.to);
        })
        .map((rope) => ({ ...rope }));
    }

    if (notes.length + pins.length + ropes.length + ink.length === 0) {
      return null;
    }
    return { notes, pins, ropes, ink };
  }

  /** 样例是不是"只有一条绳子" */
  function legendIsSingleRope(sample) {
    return (
      sample &&
      sample.notes.length === 0 &&
      sample.pins.length === 0 &&
      sample.ink.length === 0 &&
      sample.ropes.length === 1
    );
  }

  /** 把样例按真实尺寸渲染进 stage，返回世界包围盒 */
  function renderLegendStage(stage, sample) {
    const noteBoxes = new Map();
    const noteEls = new Map();

    // 便签：和画板一样先建外壳，再填正文与标签
    for (const note of sample.notes ?? []) {
      const kind = note.kind ?? 'text';
      const styleKey =
        kind === 'table'
          ? 'table'
          : kind === 'photo'
            ? 'photo'
            : kind === 'todo'
              ? 'todo'
              : kind === 'annotation'
                ? 'annotation'
                : kind === 'shader'
                  ? 'shader'
                  : 'text';
      const shell = RenderKit.buildNoteShell(note, {
        style: noteStyles[styleKey] ?? noteStyles.text,
        kind,
        tilt: 0,
        paperColor: note.tint || PRESET_TINTS[note.color] || DEFAULT_TINT,
        extraClass: '',
        motionLevel: 'low',
      });

      if (kind === 'photo') {
        // 图片便签：标题 / 图片或占位虚线框 / 说明（和画板同一套结构）
        if (note.title) {
          const heading = document.createElement('div');
          heading.className = 'note__photo-title';
          heading.textContent = note.title;
          shell.text.appendChild(heading);
        }
        const frame = document.createElement('div');
        frame.className = 'note__photo-frame';
        if (note.image) {
          const img = document.createElement('img');
          img.className = 'note__photo-img';
          img.alt = note.title || '图片';
          img.src = photoUrl(note.image);
          frame.appendChild(img);
        } else {
          const empty = document.createElement('div');
          empty.className = 'note__photo-empty';
          empty.setAttribute('role', 'button');
          empty.setAttribute('title', '点击选择图片');
          const plus = document.createElement('span');
          plus.className = 'note__photo-plus';
          plus.textContent = '+';
          empty.appendChild(plus);
          frame.appendChild(empty);
        }
        shell.text.appendChild(frame);
        if (note.caption) {
          const caption = document.createElement('div');
          caption.className = 'note__photo-caption';
          caption.textContent = note.caption;
          shell.text.appendChild(caption);
        }
      } else {
        try {
          shell.text.appendChild(renderMarkdown(note.text ?? ''));
        } catch {
          shell.text.textContent = String(note.text ?? '');
        }
      }
      renderTags(note, shell.el);
      stage.appendChild(shell.el);
      noteEls.set(note.id, shell.el);
    }

    for (const pin of sample.pins ?? []) {
      const el = document.createElement('div');
      el.className = `pin pin--${barePinStyle}`;
      el.style.left = `${pin.x ?? 0}px`;
      el.style.top = `${pin.y ?? 0}px`;
      stage.appendChild(el);
    }

    // 量便签尺寸（正文、标签、图片占位都挂上了）
    for (const [id, el] of noteEls) {
      const note = (sample.notes ?? []).find((item) => item.id === id);
      const width = Number(el.offsetWidth) || Number(el.style.width) || Number(note?.w) || 180;
      const height = Number(el.offsetHeight) || 120;
      noteBoxes.set(id, {
        x: Number(note?.x) || 0,
        y: Number(note?.y) || 0,
        w: width,
        h: height,
      });
    }

    const anchorOf = (anchor) => {
      if (!anchor) {
        return null;
      }
      if (anchor.kind === 'pin') {
        const pin = (sample.pins ?? []).find((item) => item.id === anchor.id);
        return pin ? { x: Number(pin.x) || 0, y: Number(pin.y) || 0 } : null;
      }
      const box = noteBoxes.get(anchor.id);
      return box ? { x: box.x + box.w / 2, y: box.y + 3 } : null;
    };

    const ropeAnchorPoints = [];
    if ((sample.ropes ?? []).length > 0) {
      const svg = svgNode('svg', {
        class: 'legend-preview__svg',
        style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible',
      });
      let fallback = 0;
      for (const rope of sample.ropes) {
        // 单条绳子的图例没有真实端点：给一个能看出样式的默认摆位
        const from = anchorOf(rope.from) ?? { x: 0, y: 20 + fallback * 20 };
        const to = anchorOf(rope.to) ?? { x: 150, y: 70 + fallback * 20 };
        fallback += 1;
        ropeAnchorPoints.push(from, to);
        for (const child of ropeChildren(rope, from, to)) {
          svg.appendChild(child);
        }
      }
      stage.appendChild(svg);
    }

    if ((sample.ink ?? []).length > 0) {
      const svg = svgNode('svg', {
        class: 'legend-preview__svg',
        style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible',
      });
      for (const stroke of sample.ink) {
        if (!Array.isArray(stroke.points) || stroke.points.length < 4) {
          continue;
        }
        svg.appendChild(
          svgNode('path', {
            d: inkPathFrom(stroke.points, 0, 0),
            fill: 'none',
            stroke: stroke.color ?? '#2b2b2b',
            ...inkAttributes(stroke),
          }),
        );
      }
      stage.appendChild(svg);
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const grow = (x, y) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };
    for (const box of noteBoxes.values()) {
      grow(box.x, box.y);
      grow(box.x + box.w, box.y + box.h);
    }
    for (const pin of sample.pins ?? []) {
      grow(Number(pin.x) || 0, Number(pin.y) || 0);
    }
    for (const stroke of sample.ink ?? []) {
      for (let index = 0; index + 1 < (stroke.points?.length ?? 0); index += 2) {
        grow(stroke.points[index], stroke.points[index + 1]);
      }
    }
    for (const point of ropeAnchorPoints) {
      grow(point.x, point.y);
    }

    return { minX, minY, maxX, maxY };
  }

  /** 渲染一张缩小的预览（卡片和弹窗共用） */
  function buildLegendPreview(sample) {
    const wrap = document.createElement('div');
    wrap.className = 'legend-preview';
    const stage = document.createElement('div');
    stage.className = 'legend-preview__stage';
    wrap.appendChild(stage);

    const box = renderLegendStage(stage, sample);
    if (!Number.isFinite(box.minX)) {
      wrap.style.height = '78px';
      return wrap;
    }

    // 留边：上面给图钉、左右给标签、下面给投影，否则单张便签会挤满格子
    const padX = 22;
    const padTop = 30;
    const padBottom = 16;
    const boxX = box.minX - padX;
    const boxY = box.minY - padTop;
    const boxW = Math.max(1, box.maxX - box.minX + padX * 2);
    const boxH = Math.max(1, box.maxY - box.minY + padTop + padBottom);
    const scale = Math.min(1, 150 / boxW, 78 / boxH);
    stage.style.transformOrigin = '0 0';
    stage.style.transform = `translate(${(150 - boxW * scale) / 2}px, ${(78 - boxH * scale) / 2}px) scale(${scale}) translate(${-boxX}px, ${-boxY}px)`;
    wrap.style.height = '78px';
    return wrap;
  }

  /** 图章模式的幽灵预览：真实尺寸、半透明，跟着指针走 */
  let legendGhostEl = null;

  function buildLegendGhost(sample) {
    const host = document.createElement('div');
    host.className = 'legend-ghost';
    const stage = document.createElement('div');
    stage.className = 'legend-preview__stage';
    host.appendChild(stage);

    const box = renderLegendStage(stage, sample);
    if (!Number.isFinite(box.minX)) {
      return null;
    }

    // 把包围盒的左上角对齐到 host 原点
    stage.style.transform = `translate(${-box.minX}px, ${-box.minY}px)`;

    const frame = document.createElement('div');
    frame.className = 'legend-ghost__box';
    frame.style.width = `${Math.max(1, box.maxX - box.minX)}px`;
    frame.style.height = `${Math.max(1, box.maxY - box.minY)}px`;
    host.appendChild(frame);

    worldEl.appendChild(host);
    return host;
  }

  function updateLegendGhostPosition(clientX, clientY) {
    if (!legendGhostEl) {
      return;
    }
    const x = Number.isFinite(clientX) ? clientX : pointer.x;
    const y = Number.isFinite(clientY) ? clientY : pointer.y;
    const world = screenToWorld(x, y);
    legendGhostEl.style.left = `${world.x}px`;
    legendGhostEl.style.top = `${world.y}px`;
  }

  function exitLegendGhost() {
    if (legendGhostEl) {
      legendGhostEl.remove();
      legendGhostEl = null;
    }
  }

  /** 渲染图例面板 */  /** 渲染图例面板 */
  function renderLegend(legend) {
    legendData = {
      collapsed: legend?.collapsed === true,
      items: Array.isArray(legend?.items) ? legend.items : [],
    };
    if (!legendPanelEl) {
      return;
    }
    legendPanelEl.hidden = legendData.collapsed;
    legendEntryEl?.classList.toggle('is-open', !legendData.collapsed && legendData.items.length > 0);
    legendEntryEl?.classList.toggle('has-items', legendData.items.length > 0);

    if (!legendListEl) {
      return;
    }
    legendListEl.replaceChildren();
    if (legendEmptyEl) {
      legendEmptyEl.hidden = legendData.items.length > 0;
    }

    for (const item of legendData.items) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'legend-card';
      card.title = typeof item.description === 'string' && item.description ? item.description : item.name;
      card.appendChild(buildLegendPreview(item.sample));

      const name = document.createElement('span');
      name.className = 'legend-card__name';
      name.textContent = item.name;
      card.appendChild(name);

      card.addEventListener('click', () => {
        if (legendIsSingleRope(item.sample)) {
          const rope = item.sample.ropes[0];
          ropeTemplate = {
            style: typeof rope.style === 'string' ? rope.style : ropeDefaults.style,
            color: typeof rope.color === 'string' ? rope.color : ropeDefaults.color,
            accent: typeof rope.accent === 'string' ? rope.accent : ropeDefaults.accent,
            width: typeof rope.width === 'number' ? rope.width : ropeDefaults.width,
            head: typeof rope.head === 'string' ? rope.head : 'none',
            tail: typeof rope.tail === 'string' ? rope.tail : 'none',
          };
          if (!ropeMode) {
            enterRopeMode();
          }
          showToast('已带上图例里的绳子样式：点两个锚点放置（Esc 取消）');
          return;
        }
        enterLegendStamp(item.sample);
      });

      card.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        showMenu(event.clientX, event.clientY, [
          { label: '删除这条图例', run: () => vscode.postMessage({ type: 'removeLegendItem', id: item.id }) },
        ]);
      });

      legendListEl.appendChild(card);
    }

    updateLegendPosition();
  }

  /** 让图例栏贴在标题栏下方：标题栏收起/展开时也跟着变 */
  function updateLegendPosition() {
    const bar = document.getElementById('legend-bar');
    if (!bar) {
      return;
    }
    const titleRect = titleLayerEl?.getBoundingClientRect?.();
    const top = Math.max(56, (titleRect && titleRect.bottom ? titleRect.bottom : 56) + 10);
    if (legendPanelEl) {
      legendPanelEl.style.top = `${top}px`;
      legendPanelEl.style.maxHeight = `${Math.max(140, window.innerHeight - top - 80)}px`;
    }
  }

  function enterLegendStamp(sample) {
    ensureExclusiveMode('legend');
    refreshCursorMode();
    legendStamp = sample;
    exitLegendGhost();
    legendGhostEl = buildLegendGhost(sample);
    updateLegendGhostPosition();
    viewportEl.classList.add('is-legend-stamp');
    showToast('点击画布放置图例对象（Esc 或右键取消）');
  }

  function exitLegendStamp() {
    legendStamp = null;
    viewportEl.classList.remove('is-legend-stamp');
    exitLegendGhost();
  }

  function openLegendDialog() {
    const sample = legendSampleFromSelection();
    if (!sample) {
      return;
    }
    legendDraftIds = Array.from(selectedIds);
    hideMenu();
    legendDialogEl.hidden = false;
    if (legendDialogPreviewEl) {
      legendDialogPreviewEl.replaceChildren(buildLegendPreview(sample));
    }
    if (legendDialogNameEl) {
      legendDialogNameEl.value = '';
      legendDialogNameEl.focus?.();
    }
    if (legendDialogDescriptionEl) {
      legendDialogDescriptionEl.value = '';
    }
  }

  function closeLegendDialog() {
    legendDialogEl.hidden = true;
    legendDraftIds = [];
  }

  function wireLegend() {
    window.addEventListener('resize', () => updateLegendPosition());
    window.addEventListener('pointermove', (event) => {
      if (legendStamp) {
        updateLegendGhostPosition(event.clientX, event.clientY);
      }
    });

    // 图章模式：捕获阶段接管放置，无论指针落在幽灵、标签还是空白处
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (!legendStamp || event.button !== 0) {
          return;
        }
        const target = event.target;
        if (target?.closest?.('#ink-bar, #pipe-bar, #legend-bar, #menu, .dialog, #hud')) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const world = screenToWorld(event.clientX, event.clientY);
        vscode.postMessage({ type: 'pastePayload', payload: legendStamp, at: world });
        exitLegendStamp();
      },
      true,
    );
    if (typeof ResizeObserver === 'function' && titleLayerEl) {
      try {
        new ResizeObserver(() => updateLegendPosition()).observe(titleLayerEl);
      } catch {
        // 忽略：不支持就用渲染时机更新
      }
    }
    legendEntryEl?.addEventListener('click', () => {
      vscode.postMessage({ type: 'setLegendCollapsed', collapsed: !legendData.collapsed });
    });
    legendCollapseEl?.addEventListener('click', () => {
      vscode.postMessage({ type: 'setLegendCollapsed', collapsed: true });
    });
    legendDialogCancelEl?.addEventListener('click', () => closeLegendDialog());
    document.getElementById('legend-dialog-backdrop')?.addEventListener('click', () => closeLegendDialog());
    legendDialogSaveEl?.addEventListener('click', () => {
      const name = String(legendDialogNameEl?.value ?? '').trim() || '示例';
      const description = String(legendDialogDescriptionEl?.value ?? '').trim();
      vscode.postMessage({ type: 'addLegendItem', name, description, ids: legendDraftIds });
      closeLegendDialog();
    });
    document.addEventListener('keydown', (event) => {
      if (legendDialogEl && !legendDialogEl.hidden && event.key === 'Escape') {
        event.preventDefault();
        closeLegendDialog();
      }
    });
  }

  /** 右键菜单里统一用这一项 */
  function legendMenuItem() {
    return { label: '加入图例', run: () => openLegendDialog() };
  }

  // ---------- 手绘（笔 / 荧光笔 / 橡皮） ----------

  /** 当前工具：null 表示选择模式 */
  let inkTool = null;
  let inkColor = '#2b2b2b';
  let inkPalette = ['#2b2b2b', '#c0392b', '#2d7dd2', '#2e8b57', '#d4a017', '#8e44ad'];
  /** 每种笔的当前线宽 */
  const inkWidths = { pen: 2, marker: 5, fountain: 3, highlighter: 18 };
  let inkEraserMode = 'stroke';
  /** 橡皮半径（世界坐标） */
  let inkEraseSize = 16;
  let inkPanelOpen = false;
  let pipePanelOpen = false;
  let activePipeTool = null;
  /** 橡皮的虚线圈光标 */
  let inkEraserCursorEl = null;

  /** 正在画的这条 */
  let inkStroke = null;
  /** 橡皮这一轮命中的 id */
  let inkEraseIds = null;

  const INK_TOOL_FACTOR = { pen: 1, marker: 1.6, fountain: 1, highlighter: 2.6 };
  const INK_FIXED_SIZE = { pen: [1.5, 3, 6], marker: [4, 7, 12], fountain: [2, 4, 7], highlighter: [12, 18, 26] };

  function inkSvgFor(tool) {
    const host = tool === 'highlighter' ? highlightLayerEl : inkLayerEl;
    if (!host) {
      return null;
    }
    let svg = host.querySelector('svg.ink-svg');
    if (!svg) {
      svg = svgNode('svg', {
        class: 'ink-svg',
        style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible',
      });
      host.appendChild(svg);
    }
    return svg;
  }

  /**
   * 正在画的笔画单独放一层：整层重建（扩展回推）时不会把它一起清掉，
   * 否则连着落笔时第二笔会在绘制中被抹掉、松手才出现。
   */
  function inkLiveSvgFor(tool) {
    const host = tool === 'highlighter' ? highlightLayerEl : inkLayerEl;
    if (!host) {
      return null;
    }
    let svg = host.querySelector('svg.ink-svg--live');
    if (!svg) {
      svg = svgNode('svg', {
        class: 'ink-svg ink-svg--live',
        style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible',
      });
      host.appendChild(svg);
    }
    return svg;
  }

  /** 已提交、还没等到扩展回推的笔画路径：id → path */
  const pendingInkPaths = new Map();

  /** 点数组 → 平滑路径（二次贝塞尔过中点） */
  function inkPathFrom(points, offsetX, offsetY) {
    const pts = [];
    for (let index = 0; index + 1 < points.length; index += 2) {
      pts.push({ x: points[index] + offsetX, y: points[index + 1] + offsetY });
    }
    if (pts.length < 2) {
      return '';
    }
    let d = `M${num(pts[0].x)} ${num(pts[0].y)}`;
    for (let index = 1; index < pts.length - 1; index += 1) {
      const control = pts[index];
      const next = pts[index + 1];
      const midX = (control.x + next.x) / 2;
      const midY = (control.y + next.y) / 2;
      d += `Q${num(control.x)} ${num(control.y)} ${num(midX)} ${num(midY)}`;
    }
    const last = pts[pts.length - 1];
    d += `L${num(last.x)} ${num(last.y)}`;
    return d;
  }

  function inkAttributes(stroke) {
    if (stroke.tool === 'highlighter') {
      return {
        'stroke-width': stroke.width,
        opacity: String(stroke.opacity ?? 0.35),
        'stroke-linecap': 'butt',
        'stroke-linejoin': 'round',
        style: 'mix-blend-mode:multiply',
      };
    }
    return {
      'stroke-width': stroke.width,
      opacity: String(stroke.opacity ?? 1),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    };
  }

  /** 便签当前位置（世界坐标），用于荧光笔跟随 */
  function noteRectOf(noteId) {
    const note = (lastBoard?.notes ?? []).find((item) => item.id === noteId);
    if (!note) {
      return null;
    }
    const el = findObject(noteId);
    const liveLeft = el ? parseFloat(el.style.left) : NaN;
    const liveTop = el ? parseFloat(el.style.top) : NaN;
    const width = el ? Number(el.offsetWidth) || parseFloat(el.style.width) : NaN;
    const height = el ? Number(el.offsetHeight) || 0 : 0;
    return {
      x: Number.isFinite(liveLeft) ? liveLeft : note.x,
      y: Number.isFinite(liveTop) ? liveTop : note.y,
      w: Number.isFinite(width) && width > 0 ? width : Number(note.w) || 220,
      h: height,
    };
  }

  /** 拖动中重新贴位移：笔迹层被整体重建（例如刷新绑定的荧光笔）后要补一次 */
  function applyInkDragTransform() {
    if (!drag || !drag.inkIds || drag.inkIds.length === 0) {
      return;
    }
    const dx = drag.lastDx ?? 0;
    const dy = drag.lastDy ?? 0;
    if (!dx && !dy) {
      return;
    }
    for (const path of inkPaths()) {
      if (selectedIds.has(idOf(path))) {
        path.style.transform = `translate(${dx}px, ${dy}px)`;
      }
    }
    const boxEl = inkSelectLayerEl?.querySelector('.ink-select-box');
    if (boxEl) {
      boxEl.style.transform = `translate(${dx}px, ${dy}px)`;
    }
  }

  /** 只重画荧光笔层（拖动便签时让高亮跟着走） */
  function refreshBoundInk() {
    if (!highlightLayerEl) {
      return;
    }
    const strokes = (lastBoard?.ink ?? []).filter((stroke) => stroke.noteId);
    if (strokes.length === 0) {
      return;
    }
    const all = lastBoard?.ink ?? [];
    if (!all.some((stroke) => stroke.noteId)) {
      return;
    }
    renderInk(all);
  }

  function renderInk(strokes) {
    if (!inkLayerEl || !highlightLayerEl) {
      return;
    }
    inkSvgFor('pen').replaceChildren();
    inkSvgFor('highlighter').replaceChildren();

    const seen = new Set();
    for (const stroke of strokes) {
      seen.add(stroke.id);
      if (!Array.isArray(stroke.points) || stroke.points.length < 4) {
        continue;
      }
      const offset = stroke.noteId ? noteRectOf(stroke.noteId) : null;
      // 绑定的便签没了：这一笔无处可画（删除便签时扩展侧会把它转成世界坐标）
      if (stroke.noteId && !offset) {
        continue;
      }
      const d = inkPathFrom(stroke.points, offset?.x ?? 0, offset?.y ?? 0);
      if (!d) {
        continue;
      }
      const path = svgNode('path', {
        class: 'ink-stroke',
        'data-id': stroke.id,
        d,
        fill: 'none',
        stroke: stroke.color,
        ...inkAttributes(stroke),
      });
      inkSvgFor(stroke.tool)?.appendChild(path);
    }

    renderInkSelectionBox();
    applyInkDragTransform();

    // 已经写进文件并回推的笔画：把 live 层里的临时路径摘掉
    for (const [id, path] of Array.from(pendingInkPaths)) {
      if (!seen.has(id)) {
        continue;
      }
      path.remove();
      pendingInkPaths.delete(id);
    }
  }

  /** 选中笔迹的世界包围盒（没有选中笔迹时返回 null） */
  function selectedInkWorldBox() {
    const strokes = (lastBoard?.ink ?? []).filter((stroke) => selectedIds.has(stroke.id));
    if (strokes.length === 0) {
      return null;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let pad = 0;

    for (const stroke of strokes) {
      const offset = stroke.noteId ? noteRectOf(stroke.noteId) : null;
      if (stroke.noteId && !offset) {
        continue;
      }
      const dx = offset?.x ?? 0;
      const dy = offset?.y ?? 0;
      pad = Math.max(pad, (Number(stroke.width) || 2) / 2);
      for (let index = 0; index + 1 < stroke.points.length; index += 2) {
        const x = stroke.points[index] + dx;
        const y = stroke.points[index + 1] + dy;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      return null;
    }
    const margin = pad + 6;
    return {
      x: minX - margin,
      y: minY - margin,
      w: Math.max(1, maxX - minX + margin * 2),
      h: Math.max(1, maxY - minY + margin * 2),
    };
  }

  /** 把选中笔迹的虚线框画到最上层 */
  function renderInkSelectionBox() {
    if (!inkSelectLayerEl) {
      return;
    }
    let svg = inkSelectLayerEl.querySelector('svg.ink-select-svg');
    if (!svg) {
      svg = svgNode('svg', {
        class: 'ink-select-svg',
        style: 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible',
      });
      inkSelectLayerEl.appendChild(svg);
    }
    svg.replaceChildren();

    // 手绘模式下不要挡住画布
    if (inkTool) {
      return;
    }

    const box = selectedInkWorldBox();
    if (!box) {
      return;
    }
    const rect = svgNode('rect', {
      class: 'ink-select-box',
      x: num(box.x),
      y: num(box.y),
      width: num(box.w),
      height: num(box.h),
      'data-ink-box': '1',
    });
    svg.appendChild(rect);
  }

  /** 屏幕点 → 世界坐标 */
  function inkWorldPoint(event) {
    return screenToWorld(event.clientX, event.clientY);
  }

  /** 世界坐标下的便签矩形 */
  function noteRectAt(world) {
    for (const note of lastBoard?.notes ?? []) {
      const el = findObject(note.id);
      const height = el ? Number(el.offsetHeight) || 0 : 0;
      const w = Number(note.w) || 220;
      if (world.x >= note.x && world.x <= note.x + w && world.y >= note.y && world.y <= note.y + height) {
        return { note, height };
      }
    }
    return null;
  }

  function inkDown(event) {
    if (!inkTool) {
      return false;
    }
    // 右键交给 contextmenu 处理（那边会退出工具并吞掉菜单）
    if (event.button === 2) {
      return false;
    }
    // 中键留给平移镜头：不消费事件，也不退出工具
    if (event.button !== 0) {
      return false;
    }

    event.preventDefault();
    const world = inkWorldPoint(event);
    positionEraserCursor(event);

    if (inkTool === 'eraser') {
      inkEraseIds = new Set();
      eraseAt(world);
      return true;
    }

    const svg = inkLiveSvgFor(inkTool);
    if (!svg) {
      return true;
    }
    const path = svgNode('path', {
      class: 'ink-stroke is-drawing',
      fill: 'none',
      stroke: inkColor,
      ...inkAttributes({ tool: inkTool, width: inkWidths[inkTool], opacity: inkTool === 'highlighter' ? 0.35 : 1 }),
    });
    svg.appendChild(path);

    inkStroke = {
      tool: inkTool,
      color: inkColor,
      width: inkWidths[inkTool],
      opacity: inkTool === 'highlighter' ? 0.35 : 1,
      points: [world.x, world.y],
      path,
      bound: inkTool === 'highlighter' ? noteRectAt(world)?.note?.id ?? null : null,
    };
    path.setAttribute('d', `M${num(world.x)} ${num(world.y)}`);
    return true;
  }

  function inkMove(event) {
    if (inkEraseIds) {
      eraseAt(inkWorldPoint(event));
      return;
    }
    if (!inkStroke) {
      return;
    }
    const world = inkWorldPoint(event);
    const points = inkStroke.points;
    const lastX = points[points.length - 2];
    const lastY = points[points.length - 1];
    if (Math.hypot(world.x - lastX, world.y - lastY) < 1) {
      return;
    }
    points.push(world.x, world.y);
    // 荧光笔：一开始没碰到便签，后碰到也算"先接触"
    if (!inkStroke.bound && inkStroke.tool === 'highlighter') {
      const hit = noteRectAt(world);
      if (hit) {
        inkStroke.bound = hit.note.id;
      }
    }
    inkStroke.path.setAttribute('d', inkPathFrom(points, 0, 0));
  }

  function inkUp() {
    if (inkEraseIds) {
      const ids = Array.from(inkEraseIds);
      inkEraseIds = null;
      if (ids.length > 0) {
        vscode.postMessage({ type: 'deleteInk', ids });
      }
      return;
    }
    if (!inkStroke) {
      return;
    }
    const stroke = inkStroke;
    inkStroke = null;

    const simplified = simplifyPoints(stroke.points, 0.6);
    if (simplified.length < 4) {
      return;
    }

    let points = simplified;
    let noteId;
    // 留在 live 层并登记：等扩展回推的渲染里出现这条笔画时再移除
    const finalId = newInkId();
    stroke.path.setAttribute('data-id', finalId);
    stroke.path.classList.remove('is-drawing');
    pendingInkPaths.set(finalId, stroke.path);
    if (stroke.bound) {
      const rect = noteRectOf(stroke.bound);
      if (rect) {
        noteId = stroke.bound;
        points = simplified.map((value, index) => value - (index % 2 === 0 ? rect.x : rect.y));
      }
    }

    vscode.postMessage({
      type: 'addInk',
      stroke: {
        id: finalId,
        tool: stroke.tool,
        color: stroke.color,
        width: stroke.width,
        opacity: stroke.opacity,
        points: points.map((value) => Math.round(value * 10) / 10),
        ...(noteId ? { noteId } : {}),
      },
    });
  }

  function newInkId() {
    const api = typeof crypto !== 'undefined' ? crypto : undefined;
    if (api && typeof api.randomUUID === 'function') {
      return api.randomUUID();
    }
    return `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /** Ramer–Douglas–Peucker：抬笔时压一压点数 */
  function simplifyPoints(flat, epsilon) {
    const points = [];
    for (let index = 0; index + 1 < flat.length; index += 2) {
      points.push({ x: flat[index], y: flat[index + 1] });
    }
    if (points.length <= 2) {
      return flat.slice();
    }

    const keep = new Array(points.length).fill(false);
    keep[0] = true;
    keep[points.length - 1] = true;
    const stack = [[0, points.length - 1]];
    while (stack.length > 0) {
      const [start, end] = stack.pop();
      let maxDistance = -1;
      let maxIndex = -1;
      const a = points[start];
      const b = points[end];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy) || 1;
      for (let index = start + 1; index < end; index += 1) {
        const point = points[index];
        const distance = Math.abs(dy * point.x - dx * point.y + b.x * a.y - b.y * a.x) / length;
        if (distance > maxDistance) {
          maxDistance = distance;
          maxIndex = index;
        }
      }
      if (maxDistance > epsilon && maxIndex > 0) {
        keep[maxIndex] = true;
        stack.push([start, maxIndex], [maxIndex, end]);
      }
    }

    const out = [];
    for (let index = 0; index < points.length; index += 1) {
      if (keep[index]) {
        out.push(points[index].x, points[index].y);
      }
    }
    return out;
  }

  /** 橡皮命中：点是否落在某条笔画的描边附近 */
  function strokeWorldPoints(stroke) {
    const offset = stroke.noteId ? noteRectOf(stroke.noteId) : null;
    if (stroke.noteId && !offset) {
      return null;
    }
    const points = [];
    for (let index = 0; index + 1 < stroke.points.length; index += 2) {
      points.push({
        x: stroke.points[index] + (offset?.x ?? 0),
        y: stroke.points[index + 1] + (offset?.y ?? 0),
      });
    }
    return points;
  }

  function pointNearPolyline(point, points, tolerance) {
    for (let index = 0; index + 1 < points.length; index += 1) {
      const a = points[index];
      const b = points[index + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSq = dx * dx + dy * dy;
      let t = 0;
      if (lengthSq > 0) {
        t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq;
        t = Math.max(0, Math.min(1, t));
      }
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      if (Math.hypot(point.x - px, point.y - py) <= tolerance) {
        return true;
      }
    }
    return false;
  }

  function eraseAt(world) {
    for (const stroke of lastBoard?.ink ?? []) {
      if (inkEraseIds.has(stroke.id)) {
        continue;
      }
      const points = strokeWorldPoints(stroke);
      if (!points) {
        continue;
      }
      // 圆与笔画相交即擦：圆心到折线距离 <= 橡皮半径 + 笔画半宽
      const tolerance = inkEraseSize + Number(stroke.width) / 2;
      if (pointNearPolyline(world, points, tolerance)) {
        inkEraseIds.add(stroke.id);
        // 命中即时反馈
        for (const path of [
          ...Array.from(inkLayerEl?.querySelectorAll('path.ink-stroke') ?? []),
          ...Array.from(highlightLayerEl?.querySelectorAll('path.ink-stroke') ?? []),
        ]) {
          if (path.getAttribute('data-id') === stroke.id) {
            path.remove();
          }
        }
      }
    }
  }

  /** 橡皮虚线圈：跟随指针，大小按镜头缩放 */
  function ensureEraserCursor() {
    if (inkEraserCursorEl && inkEraserCursorEl.isConnected) {
      return inkEraserCursorEl;
    }
    inkEraserCursorEl = document.createElement('div');
    inkEraserCursorEl.className = 'ink-eraser-cursor';
    inkEraserCursorEl.hidden = true;
    viewportEl.appendChild(inkEraserCursorEl);
    return inkEraserCursorEl;
  }

  function positionEraserCursor(event) {
    if (inkTool !== 'eraser') {
      return;
    }
    const cursor = ensureEraserCursor();
    const radius = inkEraseSize * camera.zoom;
    cursor.style.width = `${radius * 2}px`;
    cursor.style.height = `${radius * 2}px`;
    cursor.style.transform = `translate(${event.clientX - radius}px, ${event.clientY - radius}px)`;
    cursor.hidden = false;
  }

  function hideEraserCursor() {
    if (inkEraserCursorEl) {
      inkEraserCursorEl.hidden = true;
    }
  }

  // ---------- 工具条 ----------

  const INK_TOOL_ORDER = ['pen', 'marker', 'fountain', 'highlighter', 'eraser'];

  function inkToolButton(tool) {
    return inkToolsEl?.querySelector(`[data-tool="${tool}"]`) ?? null;
  }

  function setInkPanel(open) {
    inkPanelOpen = open;
    if (inkPanelEl) {
      inkPanelEl.hidden = !open;
    }
    inkBarEl?.classList.toggle('is-open', open);
  }

  function refreshInkToolbar() {
    // 选中的工具排到最左
    if (inkToolsEl) {
      for (const tool of INK_TOOL_ORDER) {
        const button = inkToolButton(tool);
        if (button) {
          inkToolsEl.appendChild(button);
          button.classList.toggle('is-active', tool === inkTool);
        }
      }
    }
    if (inkParamsEl) {
      inkParamsEl.hidden = inkTool === null || inkTool === 'eraser';
    }
    if (inkEraserParamsEl) {
      inkEraserParamsEl.hidden = inkTool !== 'eraser';
    }
    if (inkEntryEl) {
      inkEntryEl.classList.toggle('is-active', Boolean(inkTool));
    }
    viewportEl.classList.toggle('is-ink-mode', Boolean(inkTool));
  }

  function enterInkTool(tool) {
    ensureExclusiveMode('ink');
    refreshCursorMode();
    inkTool = tool;
    renderInkSelectionBox();
    if (tool !== 'eraser') {
      hideEraserCursor();
    } else {
      ensureEraserCursor();
      positionEraserCursor({ clientX: pointer.x, clientY: pointer.y });
    }
    if (!inkPanelOpen) {
      setInkPanel(true);
    }
    refreshInkToolbar();
    applyInkSizeButtons();
    applyInkColorButtons();
  }

  function exitInkTool() {
    inkStroke = null;
    inkEraseIds = null;
    inkTool = null;
    hideEraserCursor();
    renderInkSelectionBox();
    setInkPanel(false);
    refreshInkToolbar();
  }

  function applyInkSizeButtons() {
    for (const button of document.querySelectorAll('.ink-eraser-size')) {
      button.classList.toggle('is-active', Number(button.getAttribute('data-size')) === inkEraseSize);
      const dot = button.querySelector('span');
      if (dot) {
        const size = Math.min(24, Math.max(6, Number(button.getAttribute('data-size')) * 0.8));
        dot.style.width = `${size}px`;
        dot.style.height = `${size}px`;
      }
    }
    const sizes = INK_FIXED_SIZE[inkTool] ?? INK_FIXED_SIZE.pen;
    for (const button of inkToolsEl?.parentElement?.querySelectorAll('.ink-size') ?? []) {
      const size = Number(button.getAttribute('data-size'));
      const index = sizes.findIndex((value) => value === size);
      button.classList.toggle('is-active', Math.abs((inkWidths[inkTool] ?? sizes[1]) - size) < 0.01 || (index >= 0 && Math.abs((INK_FIXED_SIZE[inkTool]?.[index] ?? 0) - inkWidths[inkTool]) < 0.01));
    }
    for (const button of document.querySelectorAll('.ink-size')) {
      const size = Number(button.getAttribute('data-size'));
      const mapped = sizes[Math.max(0, ['2', '5', '10'].indexOf(String(size)))];
      button.classList.toggle('is-active', Math.abs((inkWidths[inkTool] ?? mapped) - mapped) < 0.01);
      const dot = button.querySelector('span');
      if (dot) {
        const preview = inkTool === 'highlighter' ? Math.min(22, mapped) : Math.min(18, Math.max(4, mapped * 1.4));
        dot.style.width = `${preview}px`;
        dot.style.height = `${preview}px`;
      }
    }
  }

  function applyInkColorButtons() {
    for (const button of document.querySelectorAll('.ink-color')) {
      button.classList.toggle('is-active', String(button.getAttribute('data-color')).toLowerCase() === inkColor);
    }
    if (inkColorInputEl) {
      inkColorInputEl.value = inkColor;
    }
  }

  /** 按全局设置里的色板重建色块（每次渲染都会调用） */
  function renderInkPalette() {
    const container = document.getElementById('ink-colors');
    if (!container) {
      return;
    }
    for (const button of Array.from(container.querySelectorAll('.ink-color'))) {
      button.remove();
    }

    const custom = container.querySelector('.ink-color-custom');
    for (const color of inkPalette) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ink-color';
      button.setAttribute('data-color', color);
      button.style.setProperty('--ink-color', color);
      button.addEventListener('click', () => {
        inkColor = color;
        applyInkColorButtons();
      });
      if (custom) {
        container.insertBefore(button, custom);
      } else {
        container.appendChild(button);
      }
    }
    applyInkColorButtons();
  }

  function setPipePanel(open) {
    pipePanelOpen = open;
    if (pipePanelEl) {
      pipePanelEl.hidden = !open;
    }
    if (pipeEntryEl) {
      pipeEntryEl.classList.toggle('is-active', open);
    }
  }

  function refreshCursorMode() {
    const active = Boolean(activePipeTool);
    viewportEl.classList.toggle('is-pipe-mode', active);
    if (!active) {
      viewportEl.style.cursor = '';
      return;
    }
    const button = document.querySelector(
      `.pipe-tool[data-tool="${activePipeTool}"]`,
    );
    const icon = button
      ? getComputedStyle(button).getPropertyValue('--pipe-icon').trim()
      : '';
    viewportEl.style.cursor = icon ? `${icon} 12 12, crosshair` : 'crosshair';
  }

  function exitPipeTool() {
    activePipeTool = null;
    for (const button of Array.from(document.querySelectorAll('.pipe-tool'))) {
      button.classList.remove('is-active');
    }
    refreshCursorMode();
  }

  function ensureExclusiveMode(mode) {
    if (mode !== 'pipe' && activePipeTool) {
      exitPipeTool();
    }
    if (mode !== 'ink' && inkTool) {
      exitInkTool();
    }
    if (mode !== 'rope' && ropeMode) {
      exitRopeMode();
    }
    if (mode !== 'legend' && legendStamp) {
      exitLegendStamp();
    }
  }

  function setActivePipeTool(tool) {
    const next = activePipeTool === tool ? null : tool;
    if (next) {
      ensureExclusiveMode('pipe');
    }
    activePipeTool = next;
    for (const button of Array.from(document.querySelectorAll('.pipe-tool'))) {
      button.classList.toggle('is-active', button.dataset.tool === next);
    }
    refreshCursorMode();
  }

  function wirePipeToolbar() {
    pipeEntryEl?.addEventListener('click', (event) => {
      event.stopPropagation();
      setPipePanel(!pipePanelOpen);
    });

    pipePanelEl?.addEventListener('click', (event) => {
      event.stopPropagation();
    });

    for (const button of Array.from(document.querySelectorAll('.pipe-tool'))) {
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (button.dataset.tool === 'bulb') {
          // 灯泡控制幽灵箭头的可见/可交互
          button.classList.toggle('is-on');
          setGhostArrowVisibility(button.classList.contains('is-on'));
          return;
        }
        if (button.dataset.tool === 'reanalyzeAll') {
          openConfirmDialog(
            '确定要重新分析所有带代码链接的便签吗？',
            () => vscode.postMessage({ type: 'reanalyzeAllNotes' }),
          );
          return;
        }
        setActivePipeTool(button.dataset.tool || null);
      });
    }
  }

  function wireInkToolbar() {
    inkEntryEl?.addEventListener('click', (event) => {
      event.stopPropagation();
      if (inkPanelOpen && !inkTool) {
        setInkPanel(false);
        return;
      }
      setInkPanel(!inkPanelOpen);
    });

    for (const tool of INK_TOOL_ORDER) {
      inkToolButton(tool)?.addEventListener('click', (event) => {
        event.stopPropagation();
        enterInkTool(tool);
      });
    }

    inkDoneEl?.addEventListener('click', () => exitInkTool());
    inkEraserDoneEl?.addEventListener('click', () => exitInkTool());

    for (const button of document.querySelectorAll('.ink-size')) {
      button.addEventListener('click', () => {
        if (!inkTool || inkTool === 'eraser') {
          return;
        }
        const sizes = INK_FIXED_SIZE[inkTool] ?? INK_FIXED_SIZE.pen;
        const slot = ['2', '5', '10'].indexOf(String(button.getAttribute('data-size')));
        inkWidths[inkTool] = sizes[slot] ?? sizes[1];
        applyInkSizeButtons();
      });
    }

    for (const button of document.querySelectorAll('.ink-color')) {
      button.addEventListener('click', () => {
        inkColor = String(button.getAttribute('data-color') ?? inkColor);
        applyInkColorButtons();
      });
    }

    inkColorInputEl?.addEventListener('input', () => {
      inkColor = inkColorInputEl.value;
      applyInkColorButtons();
    });

    for (const button of document.querySelectorAll('.ink-eraser-size')) {
      button.addEventListener('click', () => {
        inkEraseSize = Number(button.getAttribute('data-size')) || 16;
        for (const item of document.querySelectorAll('.ink-eraser-size')) {
          item.classList.toggle('is-active', item === button);
        }
        const dot = button.querySelector('span');
        void dot;
      });
    }

    window.addEventListener('pointermove', (event) => {
      if (!inkTool) {
        return;
      }
      positionEraserCursor(event);
      inkMove(event);
    });
    viewportEl.addEventListener('pointerleave', () => {
      if (inkTool === 'eraser') {
        hideEraserCursor();
      }
    });
    window.addEventListener('pointerup', () => {
      if (!inkTool) {
        return;
      }
      inkUp();
    });
  }

  // ---------- 选中 ----------

  /** 选中态的类名：便签 / 绳子 / 裸图钉各不相同 */
  function selectionClassOf(objectEl) {
    if (objectEl.classList.contains('ink-stroke')) {
      return 'ink--selected';
    }
    if (objectEl.classList.contains('pin')) {
      return 'pin--selected';
    }
    return isRope(objectEl) ? 'rope--selected' : 'note--selected';
  }

  /** 选中效果的 SVG 覆盖层：画板与面板共用同一份实现 */
  const makeSketchOverlay = (width, height, seed) => RenderKit.buildSketchOverlay(width, height, seed);
  const makeFlowOverlay = (width, height) => RenderKit.buildFlowOverlay(width, height);
  const makeFocusOverlay = (width, height) => RenderKit.buildFocusOverlay(width, height);

  /** 把选中态贴到当前 DOM 上（重渲染后调用一次即可恢复） */
  function applySelection() {
    renderInkSelectionBox();
    const alive = new Set();

    for (const objectEl of allObjects()) {
      const id = idOf(objectEl);
      const isSelected = id !== '' && selectedIds.has(id);
      if (isSelected) {
        alive.add(id);
        objectEl.classList.add('is-selected');
        objectEl.classList.add(selectionClassOf(objectEl));
      } else {
        objectEl.classList.remove('is-selected');
        objectEl.classList.remove('note--selected');
        objectEl.classList.remove('rope--selected');
        objectEl.classList.remove('pin--selected');
        objectEl.classList.remove('ink--selected');
      }
    }

    syncSketchOverlays();
    syncRopeFlows();

    // 被删掉的便签要退出选择集，否则会留下悬空 id
    for (const id of Array.from(selectedIds)) {
      if (!alive.has(id)) {
        selectedIds.delete(id);
      }
    }
  }

  /** 只选中这一张（空 id 等于清空） */
  function selectOnly(id) {
    const next = typeof id === 'string' && id ? new Set([id]) : new Set();
    clearTagSelection();
    if (sameSelection(next, selectedIds)) {
      return;
    }
    selectedIds = next;
    applySelection();
  }

  /** Ctrl 点击：有就移除，没有就加入 */
  function toggleSelected(id) {
    if (typeof id !== 'string' || !id) {
      return;
    }
    clearTagSelection();
    if (selectedIds.has(id)) {
      selectedIds.delete(id);
    } else {
      selectedIds.add(id);
    }
    applySelection();
  }

  function clearSelection() {
    clearTagSelection();
    if (selectedIds.size === 0) {
      return;
    }
    selectedIds = new Set();
    applySelection();
  }

  /** 清掉标签的单独选中（便签/图钉被选中时用） */
  function clearTagSelection() {
    if (!selectedTagId) {
      return;
    }
    selectedTagId = '';
    applyTagSelection();
  }

  function sameSelection(a, b) {
    if (a.size !== b.size) {
      return false;
    }
    for (const id of a) {
      if (!b.has(id)) {
        return false;
      }
    }
    return true;
  }

  // ---------- 框选 ----------

  function hideMarquee() {
    marqueeEl.hidden = true;
  }

  /**
   * 框选矩形：起点存世界坐标，终点是当前指针的屏幕坐标。
   * 之所以起点存世界坐标——拖到边缘时画面会平移，起点必须跟着内容一起走，
   * 否则「最早被框住的便签」会从固定不动的起点那一侧溜出选区。
   */
  function updateMarquee(clientX, clientY) {
    if (!drag || drag.kind !== 'marquee' || !drag.startWorld) {
      return;
    }

    const rect = viewportEl.getBoundingClientRect();
    // 世界起点 → 当前屏幕位置
    const anchorX = drag.startWorld.x * camera.zoom + camera.x + rect.left;
    const anchorY = drag.startWorld.y * camera.zoom + camera.y + rect.top;

    const left = Math.min(anchorX, clientX);
    const top = Math.min(anchorY, clientY);
    const width = Math.abs(clientX - anchorX);
    const height = Math.abs(clientY - anchorY);

    // 太小说明只是点了一下空白，不要闪一个 1px 的框
    if (width < MARQUEE_MIN && height < MARQUEE_MIN) {
      hideMarquee();
      return;
    }

    marqueeEl.hidden = false;
    marqueeEl.style.left = `${left - rect.left}px`;
    marqueeEl.style.top = `${top - rect.top}px`;
    marqueeEl.style.width = `${width}px`;
    marqueeEl.style.height = `${height}px`;

    const next = new Set(drag.baseSelection);
    for (const noteEl of allObjects()) {
      const box = noteEl.getBoundingClientRect();
      if (box.right < left || box.left > left + width || box.bottom < top || box.top > top + height) {
        continue;
      }
      if (idOf(noteEl)) {
        next.add(idOf(noteEl));
      }
    }

    if (!sameSelection(next, selectedIds)) {
      selectedIds = next;
      applySelection();
    }
  }

  // ---------- 交互：单击 / 双击 ----------

  function cancelFocusTimer() {
    if (focusTimer !== null) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
  }

  /**
   * 一次「点击」（没有拖动）。
   * 单击延迟聚焦；两次点击落在同一元素的时间/位移窗口内，就算双击并执行 open()。
   * 双击判定完全由这里维护，不依赖浏览器派发的 dblclick（指针捕获会改变它的目标）。
   * @param {HTMLElement} el
   * @param {number} clientX
   * @param {number} clientY
   * @param {() => void} open
   */
  function handleClick(el, clientX, clientY, open) {
    if (dialogOpen) {
      return;
    }

    const now = performance.now();
    if (
      lastClick &&
      lastClick.el === el &&
      now - lastClick.at < DOUBLE_MS &&
      Math.hypot(clientX - lastClick.x, clientY - lastClick.y) < DOUBLE_SLOP
    ) {
      lastClick = null;
      cancelFocusTimer();
      open();
      return;
    }

    lastClick = { el, at: now, x: clientX, y: clientY };
    cancelFocusTimer();
    focusTimer = setTimeout(() => {
      focusTimer = null;
      lastClick = null;
      // 只有便签需要「单击聚焦」；标题栏等元素没有世界坐标，不能聚焦
      if (!dialogOpen && el.isConnected && el.dataset.id) {
        focusNote(el);
      }
    }, FOCUS_DELAY);
  }

  // ---------- 编辑弹窗 ----------

  /** 打开时记下的原值，用于「重置」 */
  let dialogOriginalTitle = '';
  let dialogOriginalText = '';
  let dialogOriginalTags = [];
  /** 编辑窗里正在编辑的代码链接（null = 没有） */
  let dialogCodeLink = null;
  /** 标签编辑器的行（每行持有输入框与当前方位） */
  let tagRows = [];
  /** 进入标签编辑前，主表单各字段的显示状态 */
  let dialogMainHidden = [];

  const TAG_SIDE_LABEL = { left: '左', bottom: '下', right: '右' };
  const TAG_SIDE_CYCLE = { right: 'bottom', bottom: 'left', left: 'right' };
  /** 便签纸色 → CSS 变量的预设值（拾色器打开时显示这个） */
  const PRESET_TINTS = {
    yellow: '#ffe9a8',
    pink: '#ffc9d8',
    blue: '#c6e0ff',
    green: '#c9edc5',
    purple: '#ded1ff',
    gray: '#e3e5e9',
  };
  const DEFAULT_TAG_COLOR = '#d9d4c5';
  const DEFAULT_TINT = '#ffe9a8';

  /** 当前被单独选中的标签 id（与 selectedIds 互斥） */
  let selectedTagId = '';
  /** 标签的双击判定 */
  let lastTagClick = null;
  /** 标签小弹窗当前编辑的对象 */
  let tagDialogTarget = null;

  /** 把所有标签的选中样式同步成 selectedTagId 对应的那一个 */
  function applyTagSelection() {
    if (!notesLayerEl) {
      return;
    }
    for (const noteEl of Array.from(notesLayerEl.children ?? [])) {
      for (const child of Array.from(noteEl.children ?? [])) {
        if (child.className !== 'note__tags') {
          continue;
        }
        for (const strip of Array.from(child.children ?? [])) {
          const selected = Boolean(selectedTagId) && strip.dataset?.id === selectedTagId;
          if (selected) {
            strip.classList.add('note__tag--selected');
          } else {
            strip.classList.remove('note__tag--selected');
          }
        }
      }
    }
  }

  /** 单击标签：只选中它自己，便签的选中清掉 */
  function selectTag(strip) {
    const id = strip.dataset?.id ?? '';
    if (!id) {
      return;
    }
    selectedTagId = id;
    selectedIds = new Set();
    applySelection();
    applyTagSelection();
  }

  /** 从当前板子里按标签 id 反查它所在的便签 */
  function findNoteByTag(tagId) {
    for (const note of lastBoard?.notes ?? []) {
      if ((note.tags ?? []).some((tag) => tag.id === tagId)) {
        return note;
      }
    }
    return undefined;
  }

  /** 打开标签自己的小弹窗（只有一个文本框 + 拾色器） */
  function openTagDialog(strip) {
    const tagId = strip.dataset?.id ?? '';
    const note = findNoteByTag(tagId);
    const tag = (note?.tags ?? []).find((candidate) => candidate.id === tagId);
    if (!note || !tag) {
      return;
    }

    tagDialogTarget = { noteId: note.id, tagId };
    tagDialogTextEl.value = tag.text;
    tagDialogColorEl.value = tag.color || DEFAULT_TAG_COLOR;
    tagDialogEl.hidden = false;
    tagDialogTextEl.focus();
    tagDialogTextEl.select();
  }

  function closeTagDialog() {
    tagDialogEl.hidden = true;
    tagDialogTarget = null;
  }

  function saveTagDialog() {
    const target = tagDialogTarget;
    closeTagDialog();
    if (!target) {
      return;
    }
    vscode.postMessage({
      type: 'setTag',
      noteId: target.noteId,
      tagId: target.tagId,
      text: tagDialogTextEl.value,
      color: tagDialogColorEl.value,
    });
  }

  // ---------- 绳子编辑 ----------

  /** 正在编辑的绳子 id */
  let ropeDialogTarget = null;
  /** 绳子的双击判定 */
  let lastRopeClick = null;

  /** 绳子的单击/双击判定：320ms 内点同一条两次就打开编辑窗口 */
  function handleRopeClick(ropeEl) {
    const id = ropeEl.dataset?.id ?? ropeEl.getAttribute?.('data-id') ?? '';
    if (!id) {
      return;
    }
    const now = performance.now();
    if (lastRopeClick && lastRopeClick.id === id && now - lastRopeClick.at < 320) {
      lastRopeClick = null;
      openRopeDialog(id);
      return;
    }
    lastRopeClick = { id, at: now };
  }

  function openRopeDialog(ropeId) {
    const rope = (lastBoard?.ropes ?? []).find((item) => item.id === ropeId);
    if (!rope) {
      return;
    }
    ropeDialogTarget = ropeId;
    ropeDialogColorEl.value = rope.color;
    ropeDialogAccentEl.value = rope.accent;
    ropeDialogStyleEl.value = rope.style;
    ropeDialogWidthEl.value = String(rope.width);
    if (ropeDialogWidthValueEl) {
      ropeDialogWidthValueEl.textContent = String(rope.width);
    }
    ropeDialogHeadEl.value = rope.head ?? 'none';
    ropeDialogTailEl.value = rope.tail ?? 'none';
    ropeDialogEl.hidden = false;
  }

  function closeRopeDialog() {
    ropeDialogEl.hidden = true;
    ropeDialogTarget = null;
  }

  function saveRopeDialog() {
    const id = ropeDialogTarget;
    closeRopeDialog();
    if (!id) {
      return;
    }
    vscode.postMessage({
      type: 'setRope',
      id,
      color: ropeDialogColorEl.value,
      accent: ropeDialogAccentEl.value,
      style: ropeDialogStyleEl.value,
      width: Number(ropeDialogWidthEl.value),
      head: ropeDialogHeadEl.value,
      tail: ropeDialogTailEl.value,
    });
  }

  /** 创建一行标签编辑控件：拖拽把手 + 文本框 + 方位切换 + 颜色 + 删除 */
  function makeTagRow(tag, index) {
    const row = document.createElement('div');
    row.className = 'tag-row';

    // 左侧把手：按住拖动可以调整顺序
    const grip = document.createElement('span');
    grip.className = 'tag-row__grip';
    grip.textContent = '⋮⋮';
    grip.title = '拖动调整顺序';

    const text = document.createElement('input');
    text.type = 'text';
    text.className = 'tag-row__text';
    text.placeholder = '标签文字';
    text.maxLength = 40;
    text.value = tag?.text ?? '';

    let sideValue = tag?.side ?? 'right';

    const side = document.createElement('button');
    side.type = 'button';
    side.className = 'tag-row__side';
    side.title = '切换贴在哪条边';
    side.textContent = TAG_SIDE_LABEL[sideValue];
    side.addEventListener('click', () => {
      sideValue = TAG_SIDE_CYCLE[sideValue];
      side.textContent = TAG_SIDE_LABEL[sideValue];
    });

    const color = document.createElement('input');
    color.type = 'color';
    color.className = 'tag-row__color';
    color.value = tag?.color ?? DEFAULT_TAG_COLOR;

    const record = {
      id: tag?.id ?? `tag-${Date.now().toString(36)}-${index}`,
      row,
      text,
      color,
      get side() {
        return sideValue;
      },
    };

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'tag-row__remove';
    remove.textContent = '×';
    remove.title = '删除这条标签';
    remove.addEventListener('click', () => {
      tagRows = tagRows.filter((entry) => entry !== record);
      row.remove();
    });

    row.appendChild(grip);
    row.appendChild(text);
    row.appendChild(side);
    row.appendChild(color);
    row.appendChild(remove);

    attachRowDrag(record, grip);

    return record;
  }

  /** 按住把手拖动：按指针位置把这一行插到合适的位置，松手后同步数组顺序 */
  function attachRowDrag(record, grip) {
    grip.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const row = record.row;
      row.classList.add('tag-row--dragging');

      const move = (moveEvent) => {
        const siblings = Array.from(tagEditorListEl.children).filter((child) => child !== row);
        let before = null;
        for (const sibling of siblings) {
          const rect = sibling.getBoundingClientRect();
          if (moveEvent.clientY < rect.top + rect.height / 2) {
            before = sibling;
            break;
          }
        }
        if (before) {
          tagEditorListEl.insertBefore(row, before);
        } else {
          tagEditorListEl.appendChild(row);
        }
      };

      const finish = () => {
        row.classList.remove('tag-row--dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        syncTagRows();
      };

      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    });
  }

  /** DOM 顺序变了以后，把 tagRows 按新顺序重排，提交时顺序才对 */
  function syncTagRows() {
    const order = Array.from(tagEditorListEl.children);
    tagRows = order
      .map((row) => tagRows.find((entry) => entry.row === row))
      .filter(Boolean);
  }

  /** 用一组标签重建编辑器列表 */
  function renderTagRows(tags) {
    if (!tagEditorListEl) {
      return;
    }
    tagEditorListEl.replaceChildren();
    tagRows = [];

    for (const tag of tags) {
      const record = makeTagRow(tag, tagRows.length);
      tagRows.push(record);
      tagEditorListEl.appendChild(record.row);
    }
  }

  /** 把编辑器里的行读成标签数组（空文字的行丢掉） */
  function collectTags() {
    return tagRows
      .map((entry) => ({
        id: entry.id,
        text: entry.text.value.trim(),
        side: entry.side,
        color: entry.color.value,
        kind: 'label',
      }))
      .filter((tag) => tag.text);
  }

  /** 主表单的所有块，切换标签编辑时整体隐藏 */
  function dialogMainNodes() {
    return [dialogNameField, dialogTextField, dialogDescField, dialogImageField, dialogTagsField, dialogActionsEl];
  }

  function openTagEditor() {
    dialogMainHidden = dialogMainNodes().map((node) => Boolean(node?.hidden));
    for (const node of dialogMainNodes()) {
      if (node) {
        node.hidden = true;
      }
    }
    if (dialogTagEditorEl) {
      dialogTagEditorEl.hidden = false;
    }
  }

  function closeTagEditor() {
    if (dialogTagEditorEl) {
      dialogTagEditorEl.hidden = true;
    }
    dialogMainNodes().forEach((node, index) => {
      if (node) {
        node.hidden = dialogMainHidden[index] ?? false;
      }
    });
  }

  /** 便签模式只显示内容框；标题模式显示「标题 + 简介」两个框 */
  function showDialog(target) {
    const isTitle = target.kind === 'title';
    const isTableNote = !isTitle && target.el?.classList?.contains('note--table');
    const isPhotoNote = !isTitle && target.el?.classList?.contains('note--photo');
    const isShaderNote = !isTitle && target.el?.classList?.contains('note--shader');

    dialogOpen = true;
    dialogTarget = target;
    dialogEl.hidden = false;
    hideTip();

    dialogHeadingEl.textContent = isTitle
      ? '编辑标题栏'
      : isTableNote
        ? '编辑表格便签'
        : isShaderNote
          ? '编辑着色器便签'
          : '编辑便签';
    // 表格/着色器便签多一个标题输入框，图片便签多一个图片框
    dialogNameField.hidden = !isTitle && !isTableNote && !isPhotoNote && !isShaderNote;
    dialogTextField.hidden = isTitle;
    dialogDescField.hidden = !isTitle;
    dialogImageField.hidden = !isPhotoNote;
    dialogPhotoScaleField.hidden = !isPhotoNote;
    dialogColorField.hidden = isTitle;
  if (dialogCodeField) {
    dialogCodeField.hidden = isTitle;
  }

    if (isPhotoNote) {
      const photo = (lastBoard?.notes ?? []).find((item) => item.id === target.el?.dataset.id);
      dialogPhotoScaleEl.value = String(photo?.image?.scale ?? 1);
    }

    if (!isTitle && target.el) {
      const note = (lastBoard?.notes ?? []).find((item) => item.id === target.el.dataset.id);
      dialogColorEl.value =
        (note?.tint ?? '') || PRESET_TINTS[note?.color] || DEFAULT_TINT;
    }

    if (isPhotoNote) {
      const note = (lastBoard?.notes ?? []).find((item) => item.id === target.el.dataset.id);
      renderDialogImage(note?.image);
    }

    if (dialogNameLabelEl) {
      dialogNameLabelEl.textContent = '标题';
    }
    if (dialogTextLabelEl) {
      dialogTextLabelEl.textContent = isTableNote ? '表格内容（Markdown）' : isPhotoNote ? '说明' : '内容';
    }

    // 附属标签：便签才有，进弹窗时把当前标签拷一份到编辑器
    dialogTagsField.hidden = isTitle;
    if (dialogTagEditorEl) {
      dialogTagEditorEl.hidden = true;
    }
    if (isTitle || !target.el) {
      dialogOriginalTags = [];
      renderTagRows([]);
    } else {
      const note = (lastBoard?.notes ?? []).find((item) => item.id === target.el.dataset.id);
      dialogOriginalTags = Array.isArray(note?.tags) ? note.tags.map((tag) => ({ ...tag })) : [];
      renderTagRows(dialogOriginalTags);
    }

    cancelAnimation();
    const focusEl = isTableNote ? dialogNameEl : isTitle ? dialogNameEl : dialogTextEl;
    focusEl.focus();
    focusEl.select();
  }

  /** 编辑便签：文本取自渲染时记下的原文，不依赖元素当前的 DOM 结构 */
  function openEditor(el) {
    const id = el.dataset.id;
    if (!id) {
      return; // 没有 id 就无法写回，干脆不打开
    }

    dialogOriginalText = noteTexts.get(el) ?? '';
    // 表格便签的标题、图片便签的说明都来自模型（渲染时没存进 DOM）
    const note = (lastBoard?.notes ?? []).find((item) => item.id === id);
    const isPhotoNote = el.classList?.contains('note--photo');
    if (isPhotoNote) {
      dialogOriginalText = note?.caption ?? '';
    }
    dialogOriginalTitle = note?.title ?? '';
    dialogTextEl.value = dialogOriginalText;
    dialogNameEl.value = dialogOriginalTitle;
    dialogDescEl.value = '';

    dialogCodeLink = note?.codeLink
      ? {
          path: String(note.codeLink.path ?? ''),
          line: Number(note.codeLink.line) || 1,
          column: Number(note.codeLink.column) || 1,
          language: String(note.codeLink.language ?? ''),
          symbol: String(note.codeLink.symbol ?? ''),
          symbols: Array.isArray(note.codeLink.symbols) ? note.codeLink.symbols : [],
        }
      : null;
    updateCodeLinkSummary();

    showDialog({ kind: 'note', el });
  }

  /** 便签编辑窗里的代码链接摘要 */
  function updateCodeLinkSummary() {
    if (!dialogCodeSummary) {
      return;
    }
    if (!dialogCodeLink) {
      dialogCodeSummary.textContent = '未设置';
      return;
    }
    const suffix =
      dialogCodeLink.column > 1
        ? `:${dialogCodeLink.line}:${dialogCodeLink.column}`
        : `:${dialogCodeLink.line}`;
    dialogCodeSummary.textContent = `${dialogCodeLink.path}${suffix}`;
  }

  function openCodeLinkEditor() {
    if (!codeLinkDialogEl) {
      return;
    }
    if (codeLinkInputEl) {
      if (dialogCodeLink) {
        const suffix =
          dialogCodeLink.column > 1
            ? `:${dialogCodeLink.line}:${dialogCodeLink.column}`
            : `:${dialogCodeLink.line}`;
        codeLinkInputEl.value = `${dialogCodeLink.path}${suffix}`;
      } else {
        codeLinkInputEl.value = '';
      }
      codeLinkInputEl.focus?.();
    }
    codeLinkDialogEl.hidden = false;
  }

  function closeCodeLinkEditor() {
    if (codeLinkDialogEl) {
      codeLinkDialogEl.hidden = true;
    }
  }

  function openSyntaxDialog(id) {
    const data = noteAnalyses.get(id);
    if (syntaxDialogOutputEl) {
      syntaxDialogOutputEl.textContent = data
        ? JSON.stringify(
            {
              path: data.path,
              line: data.line,
              language: data.language,
              lineText: data.lineText,
              incomplete: data.incomplete,
              refs: data.refs,
            },
            null,
            2,
          )
        : '还没有分析结果：先右键便签「重新分析」，或重新打开这个弹窗。';
    }
    if (syntaxDialogEl) {
      syntaxDialogEl.hidden = false;
    }
    pendingSyntaxNoteId = null;
  }

  function closeSyntaxDialog() {
    if (syntaxDialogEl) {
      syntaxDialogEl.hidden = true;
    }
    pendingSyntaxNoteId = null;
  }

  function openConfirmDialog(message, action) {
    confirmAction = action;
    if (confirmDialogMessageEl) {
      confirmDialogMessageEl.textContent = message;
    }
    if (confirmDialogEl) {
      confirmDialogEl.hidden = false;
    }
  }

  function closeConfirmDialog() {
    confirmAction = null;
    if (confirmDialogEl) {
      confirmDialogEl.hidden = true;
    }
  }

  function confirmDialogOk() {
    const action = confirmAction;
    closeConfirmDialog();
    if (action) {
      action();
    }
  }

  function saveCodeLinkEditor() {
    const raw = String(codeLinkInputEl?.value ?? '').trim();
    if (!raw) {
      dialogCodeLink = null;
      updateCodeLinkSummary();
      closeCodeLinkEditor();
      return;
    }
    const match = /^(.*):(\d+)(?::(\d+))?$/.exec(raw);
    if (!match) {
      showToast('格式不对：请写 文件:行号，例如 src/model.ts:42');
      return;
    }
    const path = match[1].trim().replace(/\\/g, '/');
    const line = Number(match[2]);
    const column = match[3] ? Number(match[3]) : 1;
    if (!path || !Number.isFinite(line) || line < 1) {
      showToast('格式不对：请写 文件:行号，例如 src/model.ts:42');
      return;
    }
    dialogCodeLink = {
      ...(dialogCodeLink ?? {}),
      path,
      line,
      column: Number.isFinite(column) && column >= 1 ? column : 1,
      language: '',
      symbol: '',
      symbols: [],
    };
    updateCodeLinkSummary();
    closeCodeLinkEditor();
  }

  /** 编辑整页标题与简介 */
  function openTitleEditor() {
    dialogOriginalTitle = titleText;
    dialogOriginalText = titleDescription;
    dialogNameEl.value = titleText;
    dialogDescEl.value = titleDescription;

    showDialog({ kind: 'title' });
  }

  function closeEditor() {
    dialogEl.hidden = true;
    dialogOpen = false;
    dialogTarget = null;
    dialogOriginalTitle = '';
    dialogOriginalText = '';
    dialogOriginalTags = [];
    if (dialogTagEditorEl) {
      dialogTagEditorEl.hidden = true;
    }
    // 焦点还给画布，键盘操作才继续有效
    viewportEl.focus();
  }

  /** 提交：允许空文本（空便签有意义；空标题 = 隐藏标题栏，空简介 = 不显示气泡） */
  function saveEditor() {
    const target = dialogTarget;
    const title = dialogNameEl.value;
    const text = dialogTextEl.value;
    const description = dialogDescEl.value;
    const codeLink = dialogCodeLink;
    closeEditor();

    if (!target) {
      return;
    }

    if (target.kind === 'title') {
      vscode.postMessage({ type: 'setTitle', text: title, description });
      return;
    }

    const id = target.el.dataset.id;
    if (id) {
      const isTable = target.el.classList?.contains('note--table');
      const isPhoto = target.el.classList?.contains('note--photo');
      const isShader = target.el.classList?.contains('note--shader');
      const tags = collectTags();

      // 纸色：和预设色一样就不写 tint，换回预设时也能清掉
      const note = (lastBoard?.notes ?? []).find((item) => item.id === id);
      const preset = PRESET_TINTS[note?.color] ?? DEFAULT_TINT;
      const picked = String(dialogColorEl.value || '').toLowerCase();
      const tint = picked === preset.toLowerCase() ? '' : picked;

      if (isPhoto) {
        // 图片便签：标题 + 说明 + 显示倍数，正文不参与
        vscode.postMessage({
          type: 'setText',
          id,
          title,
          caption: text,
          tags,
          tint,
          photoScale: Number(dialogPhotoScaleEl?.value) || 1,
          codeLink,
        });
        return;
      }
      vscode.postMessage({
        type: 'setText',
        id,
        text,
        tags,
        tint,
        ...(isTable || isShader ? { title } : {}),
        codeLink,
      });
    }
  }

  /** 重置：把输入框恢复成打开时的内容（不关闭、不写文件） */
  function resetEditor() {
    if (dialogTarget?.kind === 'title') {
      dialogNameEl.value = dialogOriginalTitle;
      dialogDescEl.value = dialogOriginalText;
      dialogNameEl.focus();
      return;
    }

    dialogTextEl.value = dialogOriginalText;
    dialogNameEl.value = dialogOriginalTitle;
    renderTagRows(dialogOriginalTags);
    dialogTextEl.focus();
  }

  backdropEl.addEventListener('click', () => closeEditor());
  dialogSaveEl.addEventListener('click', () => saveEditor());
  dialogCodeEditEl?.addEventListener('click', () => openCodeLinkEditor());
  codeLinkBackdropEl?.addEventListener('click', () => closeCodeLinkEditor());
  codeLinkCancelEl?.addEventListener('click', () => closeCodeLinkEditor());
  codeLinkSaveEl?.addEventListener('click', () => saveCodeLinkEditor());
  syntaxDialogCloseEl?.addEventListener('click', () => closeSyntaxDialog());
  syntaxDialogBackdropEl?.addEventListener('click', () => closeSyntaxDialog());
  confirmDialogOkEl?.addEventListener('click', () => confirmDialogOk());
  confirmDialogCancelEl?.addEventListener('click', () => closeConfirmDialog());
  confirmDialogBackdropEl?.addEventListener('click', () => closeConfirmDialog());
  codeLinkClearEl?.addEventListener('click', () => {
    dialogCodeLink = null;
    updateCodeLinkSummary();
    closeCodeLinkEditor();
  });
  dialogResetEl.addEventListener('click', () => resetEditor());

  // 图例面板
  wireLegend();

  // 手绘工具条
  wireInkToolbar();
  wirePipeToolbar();
  wireGhostArrowLayer();
  refreshInkToolbar();

  // 标签自己的小弹窗
  tagDialogBackdropEl?.addEventListener('click', () => closeTagDialog());
  tagDialogCancelEl?.addEventListener('click', () => closeTagDialog());
  tagDialogSaveEl?.addEventListener('click', () => saveTagDialog());

  // 绳子编辑弹窗
  ropeDialogBackdropEl?.addEventListener('click', () => closeRopeDialog());
  ropeDialogCancelEl?.addEventListener('click', () => closeRopeDialog());
  ropeDialogSaveEl?.addEventListener('click', () => saveRopeDialog());
  ropeDialogWidthEl?.addEventListener('input', () => {
    if (ropeDialogWidthValueEl) {
      ropeDialogWidthValueEl.textContent = String(ropeDialogWidthEl.value);
    }
  });

  // 进入 / 退出标签编辑（同一个弹窗内的视图切换）
  dialogTagsEditEl?.addEventListener('click', () => openTagEditor());
  tagEditorBackEl?.addEventListener('click', () => closeTagEditor());
  tagEditorAddEl?.addEventListener('click', () => {
    const record = makeTagRow(null, tagRows.length);
    tagRows.push(record);
    tagEditorListEl.appendChild(record.row);
    record.text.focus();
  });

  // 点图片框：换图 / 选图
  if (dialogImage) {
    dialogImage.addEventListener('click', () => {
      const id = dialogTarget?.el?.dataset?.id;
      if (id) {
        vscode.postMessage({ type: 'pickImage', id });
      }
    });
  }

  // 弹窗里直接 Ctrl+V 粘一张图
  document.addEventListener('paste', (event) => {
    if (!dialogOpen || !dialogTarget?.el?.classList?.contains('note--photo')) {
      return;
    }

    const items = event.clipboardData?.items ?? [];
    for (const item of Array.from(items)) {
      if (typeof item.type !== 'string' || !item.type.startsWith('image/')) {
        continue;
      }
      const file = item.getAsFile?.();
      if (!file) {
        continue;
      }

      event.preventDefault();
      const reader = new FileReader();
      reader.onload = () => {
        const id = dialogTarget?.el?.dataset?.id;
        if (id) {
          void storePickedImage(id, String(reader.result));
        }
      };
      reader.readAsDataURL(file);
      return;
    }
  });

  window.addEventListener('keydown', (event) => {
    // Ctrl+V 兜底：某些宿主不会把 paste 事件送进 webview，直接读剪贴板
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      String(event.key).toLowerCase() === 'v' &&
      !isTypingTarget(event.target) &&
      !dialogOpen
    ) {
      const at = performance.now();
      setTimeout(() => {
        if (performance.now() - lastPasteEventAt < 200) {
          return;
        }
        void readClipboardImages().then((images) => {
          if (images.length > 0) {
            void pasteClipboardImages(images);
          } else {
            showToast('剪贴板里没有读到图片（或其他内容）');
          }
        });
      }, 120);
      return;
    }

    // 复制 / 粘贴由 copy / paste 事件处理（见下方），这里只管 Esc

    if (event.key !== 'Escape') {
      return;
    }

    if (syntaxDialogEl && !syntaxDialogEl.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeSyntaxDialog();
      return;
    }

    if (confirmDialogEl && !confirmDialogEl.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeConfirmDialog();
      return;
    }

    if (dialogOpen) {
      event.preventDefault();
      closeEditor();
      return;
    }

    // 图章模式：Esc 退出
    if (legendStamp) {
      event.preventDefault();
      exitLegendStamp();
      return;
    }

    // 手绘模式：Esc 退出
    if (inkTool) {
      event.preventDefault();
      exitInkTool();
      return;
    }

    // 烟斗工具模式：Esc 退出
    if (activePipeTool) {
      event.preventDefault();
      exitPipeTool();
      return;
    }

    // 标签小弹窗：Esc 先关它
    if (tagDialogEl && !tagDialogEl.hidden) {
      event.preventDefault();
      closeTagDialog();
      return;
    }

    // 绳子编辑弹窗
    if (ropeDialogEl && !ropeDialogEl.hidden) {
      event.preventDefault();
      closeRopeDialog();
      return;
    }

    // 绳子模式：Esc 退出
    if (ropeMode) {
      event.preventDefault();
      exitRopeMode();
      return;
    }

    if (menuOpen) {
      event.preventDefault();
      hideMenu();
    }
  });

  // ---------- 右键菜单 ----------

  function hideMenu() {
    if (!menuOpen) {
      return;
    }
    menuOpen = false;
    menuEl.hidden = true;
    menuEl.replaceChildren();
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   * @param {Array<{label: string, run: () => void}>} items
   */
  function showMenu(clientX, clientY, items) {
    menuEl.replaceChildren(
      ...items.map((item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = item.children ? 'menu__item menu__item--parent' : 'menu__item';
        button.setAttribute('role', 'menuitem');
        button.textContent = item.label;

        if (Array.isArray(item.children) && item.children.length > 0) {
          const arrow = document.createElement('span');
          arrow.className = 'menu__arrow';
          arrow.textContent = '›';
          button.appendChild(arrow);

          const submenu = document.createElement('div');
          submenu.className = 'menu__submenu';
          submenu.setAttribute('role', 'menu');
          for (const child of item.children) {
            const childButton = document.createElement('button');
            childButton.type = 'button';
            childButton.className = 'menu__item';
            childButton.setAttribute('role', 'menuitem');
            childButton.textContent = child.label;
            childButton.addEventListener('click', (event) => {
              event.stopPropagation();
              hideMenu();
              child.run();
            });
            submenu.appendChild(childButton);
          }
          button.appendChild(submenu);

          // 贴近右边缘时改成向左展开
          button.addEventListener('pointerenter', () => {
            const rect = button.getBoundingClientRect();
            const width = submenu.offsetWidth || 150;
            if (rect.right + width + 8 > window.innerWidth) {
              submenu.classList.add('menu__submenu--left');
            } else {
              submenu.classList.remove('menu__submenu--left');
            }
          });
        } else {
          button.addEventListener('click', () => {
            hideMenu();
            item.run();
          });
        }

        return button;
      }),
    );

    // 先显示再量尺寸：贴边时向内收，避免菜单被裁掉
    menuEl.hidden = false;
    menuOpen = true;
    menuEl.style.left = '0px';
    menuEl.style.top = '0px';

    const rect = menuEl.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 8;
    const maxY = window.innerHeight - rect.height - 8;
    menuEl.style.left = `${Math.max(8, Math.min(clientX, maxX))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(clientY, maxY))}px`;
  }

  /** 屏幕坐标 → 世界坐标 */
  function screenToWorld(clientX, clientY) {
    const rect = viewportEl.getBoundingClientRect();
    return {
      x: (clientX - rect.left - camera.x) / camera.zoom,
      y: (clientY - rect.top - camera.y) / camera.zoom,
    };
  }

  /** 把世界原点移到视口正中 */
  function focusOrigin() {
    animateCamera({
      x: viewportEl.clientWidth / 2,
      y: viewportEl.clientHeight / 2,
      zoom: camera.zoom,
    });
  }

  /** 在点击的位置新建一张空便签，创建后自动打开编辑弹窗 */
  /** 新建箭头：两个图钉 + 一条带端头的绳子，一次写进文件 */
  function createArrowAt(world) {
    const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
    const makeId = (prefix) =>
      cryptoApi && typeof cryptoApi.randomUUID === 'function'
        ? cryptoApi.randomUUID()
        : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    const pins = [
      { id: makeId('pin'), x: world.x, y: world.y },
      { id: makeId('pin'), x: world.x + 160, y: world.y + 40 },
    ];

    pendingSelectId = null;
    vscode.postMessage({
      type: 'addArrow',
      pins,
      rope: {
        id: makeId('rope'),
        style: arrowDefaults.style,
        color: arrowDefaults.color,
        accent: arrowDefaults.accent,
        width: arrowDefaults.width,
        head: arrowDefaults.head,
        tail: arrowDefaults.tail,
      },
    });
  }

  function createNoteAt(world, kind) {
    const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
    const id =
      cryptoApi && typeof cryptoApi.randomUUID === 'function'
        ? cryptoApi.randomUUID()
        : `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    pendingEditId = id;
    vscode.postMessage({ type: 'addNote', id, x: world.x, y: world.y, ...(kind ? { kind } : {}) });
  }

  /** 在点击的位置新建一颗裸图钉，创建后自动选中（方便继续拖） */
  function createPinAt(world) {
    const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
    const id =
      cryptoApi && typeof cryptoApi.randomUUID === 'function'
        ? cryptoApi.randomUUID()
        : `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    pendingSelectId = id;
    vscode.postMessage({ type: 'addPin', id, x: world.x, y: world.y });
  }

  /** 删除一组物体（便签 / 图钉，一次消息、一次编辑） */
  function removeItems(ids) {
    const list = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id !== '')));
    if (list.length === 0) {
      return;
    }
    vscode.postMessage({ type: 'deleteItems', ids: list });
  }

  /** 当前画布上所有便签的真实 DOM 矩形，供 provider 做避让 */
  function collectNoteLayout() {
    const layout = [];
    for (const el of Array.from(notesLayerEl?.querySelectorAll('.note') ?? [])) {
      const id = el.dataset.id ?? '';
      const x = parseFloat(el.style.left);
      const y = parseFloat(el.style.top);
      const w = Number(el.offsetWidth) || parseFloat(el.style.width) || 220;
      const h = Number(el.offsetHeight) || 0;
      if (!id || !Number.isFinite(x) || !Number.isFinite(y) || h <= 0) {
        continue;
      }
      layout.push({ id, x, y, w, h });
    }
    return layout;
  }

  /** 分析完成后的菜单：按功能分组，组内列出符号；语句级功能直接一行 */
  function noteFeatureMenuItems(id) {
    const actions = noteFeatureActions.get(id) ?? [];
    const statement = [];
    const groups = new Map();
    for (const action of actions) {
      if (!action || typeof action.menuId !== 'string') {
        continue;
      }
      if (!action.symbol) {
        statement.push({
          label: String(action.label ?? action.featureLabel ?? ''),
          run: () =>
            vscode.postMessage({
              type: 'runNoteFeature',
              id,
              menuId: action.menuId,
              layout: collectNoteLayout(),
            }),
        });
        continue;
      }
      const key = String(action.featureLabel || action.menuId);
      const group = groups.get(key);
      const item = {
        label: String(action.symbolLabel || action.symbol.name || '符号'),
        run: () =>
          vscode.postMessage({
            type: 'runNoteFeature',
            id,
            menuId: action.menuId,
            symbol: action.symbol,
            layout: collectNoteLayout(),
          }),
      };
      if (group) {
        group.children.push(item);
      } else {
        groups.set(key, {
          label: key,
          children: [item],
        });
      }
    }
    return [...statement, ...groups.values()];
  }

  viewportEl.addEventListener('contextmenu', (event) => {
    if (legendStamp) {
      event.preventDefault();
      exitLegendStamp();
      return;
    }
    if (inkTool) {
      event.preventDefault();
      exitInkTool();
      return;
    }
    if (activePipeTool) {
      event.preventDefault();
      exitPipeTool();
      return;
    }
    event.preventDefault();

    if (dialogOpen) {
      return;
    }

    // 绳子模式下右键 = 取消
    if (ropeMode) {
      exitRopeMode();
      return;
    }

    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest('.title')) {
      showMenu(event.clientX, event.clientY, [
        { label: '编辑', run: () => openTitleEditor() },
        { label: '全局设置', run: () => vscode.postMessage({ type: 'openSettings' }) },
      ]);
      return;
    }

    const ropeEl = /** @type {HTMLElement} */ (target.closest('.rope'));
    if (ropeEl) {
      // 右键未选中的绳子：先只选它；右键已选中的，保持当前多选
      const id = idOf(ropeEl);
      if (id && !selectedIds.has(id)) {
        selectOnly(id);
      }

      const items = [
        { label: '编辑', run: () => openRopeDialog(id) },
        { label: '复制', run: () => copySelection() },
        legendMenuItem(),
        { label: '删除', run: () => removeItems([id]) },
      ];
      if (selectedIds.size > 1) {
        items.push({
          label: `全部删除（${selectedIds.size} 项）`,
          run: () => removeItems(Array.from(selectedIds)),
        });
      }

      showMenu(event.clientX, event.clientY, items);
      return;
    }

    const inkBoxTarget = target.closest?.('.ink-select-box') ?? null;
    if (inkBoxTarget) {
      // 包围盒代表整组：多选时只给「全部删除」，单选时给「删除」
      const items = [{ label: '复制', run: () => copySelection() }, legendMenuItem()];
      if (selectedIds.size > 1) {
        items.push({
          label: `全部删除（${selectedIds.size} 项）`,
          run: () => removeItems(Array.from(selectedIds)),
        });
      } else {
        items.push({ label: '删除', run: () => removeItems(Array.from(selectedIds)) });
      }
      showMenu(event.clientX, event.clientY, items);
      return;
    }

    const inkPathEl = target.closest?.('path.ink-stroke') ?? null;
    if (inkPathEl) {
      const id = idOf(inkPathEl);
      if (id && !selectedIds.has(id)) {
        selectOnly(id);
      }
      const items = [
        { label: '复制', run: () => copySelection() },
        legendMenuItem(),
        { label: '删除', run: () => removeItems([id]) },
      ];
      if (selectedIds.size > 1) {
        items.push({
          label: `全部删除（${selectedIds.size} 项）`,
          run: () => removeItems(Array.from(selectedIds)),
        });
      }
      showMenu(event.clientX, event.clientY, items);
      return;
    }

    const pinEl = target.closest('.pin');
    if (pinEl) {
      // 右键未选中的图钉：先只选它；右键已选中的，保持当前多选
      const id = pinEl.dataset.id ?? '';
      if (id && !selectedIds.has(id)) {
        selectOnly(id);
      }

      const items = [
        { label: '复制', run: () => copySelection() },
        legendMenuItem(),
        { label: '删除', run: () => removeItems([id]) },
      ];
      if (selectedIds.size > 1) {
        items.push({
          label: `全部删除（${selectedIds.size} 项）`,
          run: () => removeItems(Array.from(selectedIds)),
        });
      }

      showMenu(event.clientX, event.clientY, items);
      return;
    }

    const noteEl = target.closest('.note');
    if (noteEl) {
      // 右键未选中的便签：先只选它；右键已选中的，保持当前多选
      const id = noteEl.dataset.id ?? '';
      if (id && !selectedIds.has(id)) {
        selectOnly(id);
      }

      const items = [
        { label: '编辑', run: () => openEditor(noteEl) },
        { label: '复制', run: () => copySelection() },
        { label: '转到源码', run: () => vscode.postMessage({ type: 'openCodeLink', id }) },
      ];
      const note = Array.isArray(lastBoard?.notes)
        ? lastBoard.notes.find((item) => item?.id === id)
        : undefined;
      if (note?.codeLink) {
        items.push({
          label: '重新分析',
          run: () => vscode.postMessage({ type: 'reanalyzeNote', id }),
        });
        items.push(...noteFeatureMenuItems(id));
      }
      items.push(legendMenuItem(), { label: '删除', run: () => removeItems([id]) });
      if (selectedIds.size > 1) {
        items.push({
          label: `全部删除（${selectedIds.size} 项）`,
          run: () => removeItems(Array.from(selectedIds)),
        });
      }

      showMenu(event.clientX, event.clientY, items);
      return;
    }

    const world = screenToWorld(event.clientX, event.clientY);
    showMenu(event.clientX, event.clientY, [
      { label: '聚焦原点', run: () => focusOrigin() },
      {
        label: '粘贴',
        run: () => {
          void readClipboardImages().then((images) => {
            if (images.length > 0) {
              void pasteClipboardImages(images);
              return;
            }
            pasteClipboard();
          });
        },
      },
      {
        label: '新建便签',
        children: [
          { label: '普通便签', run: () => createNoteAt(world, 'text') },
          { label: '待办便签', run: () => createNoteAt(world, 'todo') },
          { label: '注释便签', run: () => createNoteAt(world, 'annotation') },
          { label: '着色器便签（实验性）', run: () => createNoteAt(world, 'shader') },
          { label: '表格便签', run: () => createNoteAt(world, 'table') },
          { label: '图片便签', run: () => createNoteAt(world, 'photo') },
        ],
      },
      { label: '新建图钉', run: () => createPinAt(world) },
      { label: '新建箭头', run: () => createArrowAt(world) },
      { label: '新建绳子', run: () => enterRopeMode() },
    ]);
  });

  // 点菜单外面：只关菜单，不把这一下顺带传给画布
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!menuOpen) {
        return;
      }

      const target = /** @type {HTMLElement} */ (event.target);
      if (target && typeof target.closest === 'function' && target.closest('#menu')) {
        return;
      }

      hideMenu();
      event.stopPropagation();
    },
    true,
  );

  window.addEventListener('blur', hideMenu);
  window.addEventListener('resize', hideMenu);

  // ---------- 交互：指针 ----------

  // 中键默认会触发浏览器的「自动滚动」，先挡掉
  viewportEl.addEventListener('mousedown', (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });

  viewportEl.addEventListener('pointerdown', (event) => {
    if (dialogOpen) {
      return;
    }

        // 图章模式：点一下放置图例对象
  if (legendStamp) {
    if (event.button !== 0) {
      exitLegendStamp();
      return;
    }
    event.preventDefault();
    const world = screenToWorld(event.clientX, event.clientY);
    vscode.postMessage({ type: 'pastePayload', payload: legendStamp, at: world });
    exitLegendStamp();
    return;
  }

  // 点在附属标签 / 任务框 / 着色器播放按钮上：不进入拖拽，交给 click 处理
        if (
          event.button === 0 &&
          (event.target?.closest?.('.note__tag') ||
            event.target?.closest?.('.md-task') ||
            event.target?.closest?.('.note__syntax-button') ||
            event.target?.closest?.('.note__shader-play'))
        ) {
          return;
        }

    // 塌缩模式：左键点便签不进入拖拽，交给 click 处理
    if (activePipeTool === 'collapse' && event.button === 0) {
      const noteEl = event.target?.closest?.('.note');
      if (noteEl) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    // 手绘模式：画线 / 擦除；右键退出
    if (inkTool) {
      if (inkDown(event)) {
        return;
      }
    }

    // 工具条展开但还没选工具：点板子收起工具条
    if (inkPanelOpen && !inkTool) {
      setInkPanel(false);
      return;
    }

    // 绳子模式：左键点端点，不进入其它交互
    if (ropeMode) {
      if (event.button !== 0) {
        exitRopeMode();
        return;
      }
      event.preventDefault();
      pointer = { x: event.clientX, y: event.clientY };
      pickAnchor(event);
      return;
    }

    // 中键：平移镜头
    if (event.button === 1) {
      event.preventDefault();
      cancelAnimation();
      cancelFocusTimer();
      lastClick = null;
      hideMenu();
      pointer = { x: event.clientX, y: event.clientY };
      drag = {
        pointerId: event.pointerId,
        kind: 'pan',
        lastX: event.clientX,
        lastY: event.clientY,
        moved: 0,
        noteEl: null,
        titleEl: null,
        grabX: 0,
        grabY: 0,
        additive: false,
        baseSelection: new Set(),
        startWorld: null,
      };
      viewportEl.setPointerCapture(event.pointerId);
      viewportEl.classList.add('is-panning');
      startEdgeLoop();
      return;
    }

    if (event.button !== 0) {
      return;
    }

    cancelAnimation();
    cancelFocusTimer();
    pointer = { x: event.clientX, y: event.clientY };

    const target = /** @type {HTMLElement} */ (event.target);
    const inkBoxEl = target.closest?.('.ink-select-box') ?? null;
    const inkEl = target.closest?.('path.ink-stroke') ?? null;
    const ropeEl = target.closest('.rope');
    const pinEl = target.closest('.pin');
    const noteEl = target.closest('.note');
    const gripEl = target.closest('.note__grip');
    const titleEl = target.closest('.title');
    const additive = event.ctrlKey || event.metaKey;

    // 框选起点要存世界坐标：拖到边缘时画面会平移，起点必须跟着内容走
    const viewRect = viewportEl.getBoundingClientRect();

    drag = {
      pointerId: event.pointerId,
      // 绳子 → 只负责点选；图钉 → 直接拖动；钉子 → 拖动便签；便签其他部位/标题 → 单击聚焦、双击编辑；空白 → 框选
      kind: inkEl || inkBoxEl ? 'ink' : ropeEl ? 'rope' : pinEl ? 'pin' : gripEl && noteEl ? 'drag' : noteEl ? 'note' : titleEl ? 'title' : 'marquee',
      lastX: event.clientX,
      lastY: event.clientY,
      moved: 0,
      noteEl,
      titleEl,
      grabX: 0,
      grabY: 0,
      additive,
      baseSelection: additive ? new Set(selectedIds) : new Set(),
      startWorld: {
        x: (event.clientX - viewRect.left - camera.x) / camera.zoom,
        y: (event.clientY - viewRect.top - camera.y) / camera.zoom,
      },
    };

    if (inkBoxEl) {
      // 点在包围盒上：保持当前选择，直接进入整组拖动
      drag.inkEl = inkBoxEl;
    } else if (inkEl) {
      drag.inkEl = inkEl;
      const inkId = idOf(inkEl);
      if (additive) {
        toggleSelected(inkId);
      } else if (!selectedIds.has(inkId)) {
        selectOnly(inkId);
      }
    } else if (ropeEl) {
      // 记下来：松手时用它做单击/双击判定（指针捕获后 click 拿不到目标）
      drag.ropeEl = ropeEl;
      const ropeId = idOf(ropeEl);
      if (additive) {
        toggleSelected(ropeId);
      } else if (!selectedIds.has(ropeId)) {
        selectOnly(ropeId);
      }
    } else if (pinEl) {
      const pinId = pinEl.dataset.id ?? '';
      if (additive) {
        toggleSelected(pinId);
      } else if (!selectedIds.has(pinId)) {
        selectOnly(pinId);
      }
    } else if (noteEl && (drag.kind === 'drag' || drag.kind === 'note')) {
      const id = noteEl.dataset.id ?? '';
      if (additive) {
        // Ctrl 点击：切换这一张的选中状态
        toggleSelected(id);
      } else if (!selectedIds.has(id)) {
        // 点在未选中的便签上：先只选它；点已选中的保持整组
        selectOnly(id);
      }
    } else if (drag.kind === 'marquee' && !additive) {
      clearSelection();
    }

    // 图钉与便签钉子都走「整组拖动」
    const pressedEl = pinEl ?? (drag.kind === 'drag' ? noteEl : null);
    if (pressedEl) {
      // 记录「抓在物体内部的哪个世界坐标点」，之后不管相机怎么动都能跟手
      const rect = viewportEl.getBoundingClientRect();
      const worldX = (event.clientX - rect.left - camera.x) / camera.zoom;
      const worldY = (event.clientY - rect.top - camera.y) / camera.zoom;
      drag.grabX = worldX - parseFloat(pressedEl.style.left);
      drag.grabY = worldY - parseFloat(pressedEl.style.top);
      drag.noteLeft = parseFloat(pressedEl.style.left);
      drag.noteTop = parseFloat(pressedEl.style.top);
      // 多选时整组一起动（笔迹也一起走）
      drag.group = collectDragGroup(pressedEl);
      drag.inkIds = selectedInkIds();
      for (const member of drag.group) {
        member.el.classList.add('is-dragging');
      }
      document.body.classList.add('is-dragging');
    }

    // 从笔迹起手：把选中的便签/图钉也并成一组
    if (drag.kind === 'ink') {
      drag.group = collectSelectedDraggables();
      drag.inkIds = selectedInkIds();
      for (const member of drag.group) {
        member.el.classList.add('is-dragging');
      }
      if (drag.group.length > 0) {
        document.body.classList.add('is-dragging');
      }
    }

    // 中/高档：被按住的那张绕抓取点摆动（只动这一张，其余刚体跟随）
      if (drag.kind === 'drag' && motionLevel !== 'low') {
        const swayEl = drag.noteEl;
        if (swayEl) {
          drag.swayEl = swayEl;
          drag.sway = 0;
          // 旋转中心就在图钉/抓取点上，纸才会像挂着的
          swayEl.style.setProperty('--note-origin-x', `${drag.grabX}px`);
          swayEl.style.setProperty('--note-origin-y', `${drag.grabY}px`);
          // 图钉在左/右哪边，决定摆动偏向哪一侧
          const noteWidth = Number(swayEl.offsetWidth) || 220;
          drag.pinSide = drag.grabX < noteWidth * 0.4 ? 'left' : drag.grabX > noteWidth * 0.6 ? 'right' : 'center';
          swayEl.classList.add('is-swaying');

          // 高档：再挂上四角弯曲
          // 高档与极高都有「四角弹簧 + 法向倾斜」，极高再多一层纸面卷起
          if (motionLevel === 'high' || motionLevel === 'extreme') {
            const noteHeight = Number(swayEl.offsetHeight) || 160;
            drag.bend = {
              w: noteWidth,
              h: noteHeight,
              tilt: parseFloat(swayEl.dataset?.tilt ?? '0') || 0,
              last: performance.now(),
              corners: [
                { dx: 0, dy: 0, vx: 0, vy: 0 },
                { dx: 0, dy: 0, vx: 0, vy: 0 },
                { dx: 0, dy: 0, vx: 0, vy: 0 },
                { dx: 0, dy: 0, vx: 0, vy: 0 },
              ],
            };
            swayEl.classList.add('is-bending');
          }
        }
      }

    viewportEl.setPointerCapture(event.pointerId);
    startEdgeLoop();
  });

  window.addEventListener('pointermove', (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    if (ropeMode) {
      moveRopeCursor(event.clientX, event.clientY);
      updateDraft(event.clientX, event.clientY);
    }
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.moved += Math.hypot(dx, dy);
    // 拖拽速度（指数平滑）：松手时用它算回弹的幅度和方向
    if (drag.kind === 'drag' || drag.kind === 'pin') {
      drag.vx = (drag.vx ?? 0) * 0.55 + dx * 0.45;
      drag.vy = (drag.vy ?? 0) * 0.55 + dy * 0.45;
    }

    if (drag.kind === 'pan') {
      camera.x += dx;
      camera.y += dy;
      applyCamera();
    } else if (drag.kind === 'drag' || drag.kind === 'pin' || drag.kind === 'ink') {
      scheduleDragUpdate();
    } else if (drag.kind === 'marquee') {
      updateMarquee(event.clientX, event.clientY);
    }
  });

  /**
   * 排队一次回弹：位移沿松手方向，幅度按速度衰减。
   * 拖得很慢就不播，免得「轻轻一挪」也晃一下。
   */
  function queueSettle(group, vx, vy, sway = 0) {
    const ids = new Set();
    for (const member of group) {
      const id = idOf(member.el);
      if (id) {
        ids.add(id);
      }
    }
    if (ids.size === 0) {
      return;
    }
    const speed = Math.hypot(vx, vy);
    if (speed < 1.5) {
      return;
    }
    const limit = 14;
    const zoom = camera.zoom || 1;
    // 「落地波纹」：把松手瞬间的摆角带进回弹，中/高档才有
    const rot = motionLevel === 'low' ? 0 : Math.max(-3.5, Math.min(3.5, sway * 0.9));
    pendingSettle = {
      ids,
      // 速度是屏幕像素，回弹位移要用世界坐标，所以除掉缩放
      x: Math.max(-limit, Math.min(limit, (vx * 0.8) / zoom)),
      y: Math.max(-limit, Math.min(limit, (vy * 0.8) / zoom)),
      rot,
      at: performance.now(),
    };
  }

  function endDrag(event) {
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    // 松手前把最后一帧的位置补上，避免提交的坐标落后于指针
    if (dragFrame) {
      cancelDragFrame();
      updateDragGeometry();
    }

    const { kind, moved, noteEl, titleEl, additive, group, vx, vy, swayEl, ropeEl, inkIds, lastDx, lastDy } = drag;

    if (kind === 'ink') {
      if (moved >= MOVE_SLOP) {
        const dx = Math.round((lastDx ?? 0) * 10) / 10;
        const dy = Math.round((lastDy ?? 0) * 10) / 10;
        commitSelectionMove(group, inkIds, dx, dy);
      }
      // 收尾：和常规拖动一样把状态清干净，否则下一次按下会被"还有拖拽"挡住
      drag = null;
      cancelDragFrame();
      stopEdgeLoop();
      viewportEl.classList.remove('is-panning');
      document.body.classList.remove('is-dragging');
      hideMarquee();
      return;
    }
    // 松手回弹：先排好队，等整板重渲染时给新元素套上
    if (kind === 'drag' && moved >= MOVE_SLOP && group && group.length > 0) {
      queueSettle(group, vx ?? 0, vy ?? 0, drag.sway ?? 0);
    }
    if (swayEl) {
      swayEl.classList.remove('is-swaying');
      swayEl.classList.remove('is-bending');
      swayEl.classList.remove('is-billowing');
      // 高档的 transform 是 inline 写的，松手要清掉，否则会盖住 CSS 里的静止变换
      swayEl.style.transform = '';
      swayEl.style.removeProperty?.('--note-sway');
      swayEl.style.removeProperty?.('--note-origin-x');
      swayEl.style.removeProperty?.('--note-origin-y');
      swayEl.style.removeProperty?.('--note-shadow-x');
      swayEl.style.removeProperty?.('--note-shadow-alpha');
      swayEl.style.removeProperty?.('--note-shadow-blur');
      swayEl.style.removeProperty?.('--billow-cut');
      swayEl.style.removeProperty?.('--billow-skew');
      swayEl.style.removeProperty?.('--billow-shadow');
    }
    drag = null;
    cancelDragFrame();
    stopEdgeLoop();
    viewportEl.classList.remove('is-panning');
    document.body.classList.remove('is-dragging');
    hideMarquee();
    for (const member of group ?? []) {
      member.el.classList.remove('is-dragging');
    }
    if (noteEl) {
      noteEl.classList.remove('is-dragging');
    }

    /*
     * 绳子：单击/双击判定放在这里而不是 click 事件里。
     * pointerdown 时 viewport 抢了指针捕获，后面的 click 目标会变成 #viewport，
     * 靠 event.target.closest('.rope') 是拿不到绳子的。
     */
    if (kind === 'rope') {
      if (moved < CLICK_SLOP && ropeEl) {
        handleRopeClick(ropeEl);
      }
      return;
    }

    // 框选：选中态在拖动过程中就实时更新了，抬手时不用再做别的
    if (kind === 'marquee' || kind === 'pan') {
      return;
    }

    // 裸图钉：点一下只是选中（已在按下时处理过），拖过才提交坐标
    if (kind === 'pin') {
      if (moved >= MOVE_SLOP) {
        lastClick = null;
        cancelFocusTimer();
        commitSelectionMove(group, inkIds, lastDx ?? 0, lastDy ?? 0);
      }
      return;
    }

    // 标题：单击不做什么（避免误聚焦），双击编辑
    if (kind === 'title' && titleEl && titleEl.isConnected && moved < CLICK_SLOP) {
      handleClick(titleEl, event.clientX, event.clientY, () => openTitleEditor());
      return;
    }

    // 元素可能在拖拽途中被重新渲染替换掉了，此时不再提交
    if (!noteEl || !noteEl.isConnected) {
      return;
    }

    // Ctrl 点击只用来增删选择，不触发「单击聚焦」
    if (kind === 'note' && moved < CLICK_SLOP && !additive) {
      handleClick(noteEl, event.clientX, event.clientY, () => openEditor(noteEl));
      return;
    }

    if (kind === 'drag') {
      // 抓着钉子点一下（没挪动）也走单击/双击判定
      if (moved < MOVE_SLOP) {
        if (!additive) {
          handleClick(noteEl, event.clientX, event.clientY, () => openEditor(noteEl));
        }
      } else {
        // 真的拖动过，之前的单击序列不再成立，避免之后误判成双击
        lastClick = null;
        cancelFocusTimer();
        commitSelectionMove(group, inkIds, lastDx ?? 0, lastDy ?? 0);
      }
    }
  }

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  /** 把第 index 个任务方括号翻一下（[ ] ↔ [x]），其余行原样保留 */
  function toggleTaskInText(text, index) {
    const lines = String(text ?? '').split('\n');
    let seen = 0;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const match = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\].*)$/.exec(lines[lineIndex]);
      if (!match) {
        continue;
      }
      if (seen === index) {
        lines[lineIndex] = match[1] + (match[2] === ' ' ? 'x' : ' ') + match[3];
        return lines.join('\n');
      }
      seen += 1;
    }
    return text;
  }

  // 便签里的链接：不在 webview 内导航，交给扩展用系统方式打开
  viewportEl.addEventListener('click', (event) => {
    // 塌缩模式：只处理便签
    if (activePipeTool === 'collapse') {
      const noteEl = event.target?.closest?.('.note');
      const id = noteEl?.dataset?.id;
      if (id) {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({ type: 'collapseGhostNote', id });
        return;
      }
    }

    // 语法结果按钮：有缓存直接开弹窗，没有就先请求一次单行分析
    const syntaxButton = event.target?.closest?.('.note__syntax-button');
    if (syntaxButton) {
      event.preventDefault();
      event.stopPropagation();
      const noteEl = syntaxButton.closest?.('.note');
      const id = noteEl?.dataset?.id || syntaxButton.dataset?.id;
      if (!id) {
        return;
      }
      if (noteAnalyses.has(id)) {
        openSyntaxDialog(id);
      } else {
        pendingSyntaxNoteId = id;
        showToast('正在分析这一行…');
        vscode.postMessage({ type: 'reanalyzeNote', id });
      }
      return;
    }

    // 着色器便签的播放按钮：播放 / 暂停，同一时刻只允许一张在动
    const playEl = event.target?.closest?.('.note__shader-play');
    if (playEl) {
      event.preventDefault();
      event.stopPropagation();
      const noteEl = playEl.closest?.('.note');
      const state = shaderNotes.get(noteEl?.dataset?.id);
      if (state) {
        toggleShaderPlayback(state);
      }
      return;
    }

    // Markdown 任务框：点一下翻转，并把新正文写回文件
    const taskEl = event.target?.closest?.('.md-task');
    if (taskEl) {
      event.preventDefault();
      event.stopPropagation();
      const noteEl = taskEl.closest?.('.note');
      const id = noteEl?.dataset?.id;
      const taskIndex = Number(taskEl.dataset?.taskIndex);
      if (id && Number.isFinite(taskIndex)) {
        const current = noteTexts.get(noteEl) ?? '';
        const next = toggleTaskInText(current, taskIndex);
        if (next !== current) {
          noteTexts.set(noteEl, next);
          vscode.postMessage({ type: 'setText', id, text: next });
        }
      }
      return;
    }

    // 绳子的单击/双击在 endDrag 里判定：pointerdown 抢了指针捕获，
    // 这里的 event.target 会变成 #viewport，拿不到绳子。

    // 附属标签：单击聚焦，双击打开它自己的小弹窗
    const tagStrip = event.target?.closest?.('.note__tag');
    if (tagStrip) {
      event.preventDefault();
      event.stopPropagation();
      selectTag(tagStrip);

      const now = performance.now();
      if (
        lastTagClick &&
        lastTagClick.el === tagStrip &&
        now - lastTagClick.at < DOUBLE_MS
      ) {
        lastTagClick = null;
        openTagDialog(tagStrip);
      } else {
        lastTagClick = { el: tagStrip, at: now };
      }
      return;
    }

    // 图片便签的空状态方框：点一下去选图
    const empty = event.target?.closest?.('.note__photo-empty');
    if (empty) {
      event.preventDefault();
      event.stopPropagation();
      const noteEl = empty.closest?.('.note');
      const id = noteEl?.dataset?.id;
      if (id) {
        vscode.postMessage({ type: 'pickImage', id });
      }
      return;
    }

    const link = event.target?.closest?.('.md-link');
    if (!link) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const url = link.dataset.href;
    if (url) {
      vscode.postMessage({ type: 'openLink', url });
    }
  });

  // ---------- 交互：滚轮缩放 ----------

  viewportEl.addEventListener(
    'wheel',
    (event) => {
      if (dialogOpen) {
        return;
      }

      event.preventDefault();
      cancelAnimation();
      cancelFocusTimer();
      lastClick = null;
      hideMenu();

      const rect = viewportEl.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;

      // 指数缩放：不论滚轮设备一次给多少 delta，手感都线性
      const factor = Math.exp(-event.deltaY * 0.0015);
      const nextZoom = Math.min(Math.max(camera.zoom * factor, MIN_ZOOM), MAX_ZOOM);
      if (nextZoom === camera.zoom) {
        return;
      }

      // 让光标下的那个世界点保持不动
      const k = nextZoom / camera.zoom;
      camera.x = px - (px - camera.x) * k;
      camera.y = py - (py - camera.y) * k;
      camera.zoom = nextZoom;

      applyCamera();
      updateHud();
    },
    { passive: false },
  );

  // ---------- 消息 ----------

  // 复制：写一份文本到系统剪贴板（保证 paste 事件会触发、也能粘到外部软件），
  // 同时把完整对象交给扩展（跨标签页粘贴用）
  document.addEventListener('copy', (event) => {
    if (dialogOpen || isTypingTarget(event.target)) {
      return;
    }
    const payload = buildClipboardPayload();
    if (!payload) {
      return;
    }
    event.preventDefault();
    hasInternalCopy = true;
    vscode.postMessage({ type: 'copy', payload });

    const parts = [];
    if (payload.notes.length > 0) {
      const first = payload.notes[0];
      parts.push(typeof first.text === 'string' && first.text.trim() ? first.text.trim() : '（空便签）');
      if (payload.notes.length > 1) {
        parts.push(`…等 ${payload.notes.length} 张便签`);
      }
    }
    if (payload.ropes.length > 0) {
      parts.push(`${payload.ropes.length} 条绳子`);
    }
    if (payload.pins.length > 0) {
      parts.push(`${payload.pins.length} 颗图钉`);
    }
    if (payload.ink.length > 0) {
      parts.push(`${payload.ink.length} 条手绘`);
    }
    const summary = parts.join(' ');
    lastCopiedText = summary;
    if (event.clipboardData) {
      event.clipboardData.setData('text/plain', summary);
      const built = buildClipboardHtml(payload, summary);
      event.clipboardData.setData('text/html', built.html);
      if (built.degraded) {
        showToast('图片过多：这次复制只带了文字与结构，图片粘贴后是空框');
      }
    }
    showToast(`已复制 ${payload.notes.length + payload.pins.length + payload.ropes.length + payload.ink.length} 项`);
  });

  // ---------- 剪贴板 HTML 载荷（跨窗口/跨机器） ----------

  /** 标记：text/html 里的一段注释，外部软件看不见，我们粘贴时读出来 */
  const CLIPBOARD_HTML_PREFIX = '<!--ncnote:v1:';
  const CLIPBOARD_HTML_SUFFIX = '-->';
  /** 载荷上限：超过就只带结构（图片留空占位） */
  const CLIPBOARD_MAX_PAYLOAD = 8 * 1024 * 1024;

  /** 32 位 FNV-1a，用来判断载荷有没有被截断/篡改 */
  function clipboardChecksum(text) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
  }

  function base64ToUtf8(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder().decode(bytes);
  }

  /** 去掉原图，只留显示版：跨窗口不携带无损原图 */
  function stripOriginalImages(payload) {
    return {
      notes: payload.notes.map((note) => {
        if (!note || typeof note !== 'object' || !note.image) {
          return note;
        }
        const { full, ...display } = note.image;
        void full;
        return { ...note, image: display };
      }),
      pins: payload.pins,
      ropes: payload.ropes,
      ink: payload.ink ?? [],
    };
  }

  /** 图片全部去掉，只留结构与文字（超限降级） */
  function dropImages(payload) {
    return {
      notes: payload.notes.map((note) => {
        if (!note || typeof note !== 'object' || !note.image) {
          return note;
        }
        const next = { ...note };
        delete next.image;
        return next;
      }),
      pins: payload.pins,
      ropes: payload.ropes,
      ink: payload.ink ?? [],
    };
  }

  /**
   * 生成 text/html 载荷。
   * 返回 { html, degraded }：degraded 表示图片因为太大被丢掉了。
   */
  function buildClipboardHtml(payload, summary) {
    let exported = stripOriginalImages(payload);
    let json = JSON.stringify(exported);
    let degraded = false;

    if (json.length > CLIPBOARD_MAX_PAYLOAD) {
      degraded = true;
      exported = dropImages(exported);
      json = JSON.stringify(exported);
    }

    const envelope = {
      v: 1,
      kind: 'nickelCodeNotes.board',
      checksum: clipboardChecksum(json),
      payload: exported,
    };
    const encoded = utf8ToBase64(JSON.stringify(envelope));
    const text = String(summary ?? '').replace(/[&<>]/g, (ch) =>
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;',
    );
    return {
      html: `<div>${text}</div>${CLIPBOARD_HTML_PREFIX}${encoded}${CLIPBOARD_HTML_SUFFIX}`,
      degraded,
    };
  }

  /**
   * 从 text/html 里取出载荷。
   * 返回 payload 对象、'invalid'（找到了标记但解析失败）、或 null（没有标记）。
   */
  function readClipboardHtml(html) {
    if (!html || typeof html !== 'string') {
      return null;
    }
    const start = html.indexOf(CLIPBOARD_HTML_PREFIX);
    if (start < 0) {
      return null;
    }
    const end = html.indexOf(CLIPBOARD_HTML_SUFFIX, start);
    if (end < 0) {
      return 'invalid';
    }

    const encoded = html.slice(start + CLIPBOARD_HTML_PREFIX.length, end).trim();
    if (!encoded) {
      return 'invalid';
    }

    try {
      const json = base64ToUtf8(encoded);
      if (json.length > CLIPBOARD_MAX_PAYLOAD * 2) {
        return 'invalid';
      }
      const envelope = JSON.parse(json);
      if (!envelope || envelope.v !== 1 || envelope.kind !== 'nickelCodeNotes.board') {
        return 'invalid';
      }
      const payload = envelope.payload;
      if (!payload || typeof payload !== 'object') {
        return 'invalid';
      }
      const notes = Array.isArray(payload.notes) ? payload.notes : null;
      const pins = Array.isArray(payload.pins) ? payload.pins : null;
      const ropes = Array.isArray(payload.ropes) ? payload.ropes : null;
      const ink = Array.isArray(payload.ink) ? payload.ink : [];
      if (!notes || !pins || !ropes) {
        return 'invalid';
      }
      if (notes.length + pins.length + ropes.length + ink.length === 0) {
        return 'invalid';
      }
      if (notes.length + pins.length + ropes.length + ink.length > CLIPBOARD_MAX_ITEMS) {
        return 'invalid';
      }
      if (clipboardChecksum(JSON.stringify(payload)) !== envelope.checksum) {
        return 'invalid';
      }
      return { notes, pins, ropes, ink };
    } catch {
      return 'invalid';
    }
  }

  /** 最近一次 paste 事件的时间：keydown 兜底用它判断事件有没有到 */
  let lastPasteEventAt = -Infinity;

  /** 从 paste 事件里收集所有图片（items 与 files 两种都算） */
  function collectPasteImages(event) {
    const out = [];
    const items = Array.from(event.clipboardData?.items ?? []);
    for (const item of items) {
      if (item.kind !== 'file' || !String(item.type).startsWith('image/')) {
        continue;
      }
      const file = item.getAsFile?.();
      if (file) {
        out.push({ kind: 'file', type: item.type, getAsFile: () => file });
      }
    }
    for (const file of Array.from(event.clipboardData?.files ?? [])) {
      if (String(file.type).startsWith('image/')) {
        out.push({ kind: 'file', type: file.type, getAsFile: () => file });
      }
    }
    return out;
  }

  /** 兜底：paste 事件没到（某些宿主会把 Ctrl+V 吃掉）时，直接读系统剪贴板 */
  async function readClipboardImages() {
    try {
      const api = navigator.clipboard;
      if (!api || typeof api.read !== 'function') {
        return [];
      }
      const entries = await api.read();
      const out = [];
      for (const entry of entries) {
        const type = entry.types.find((value) => String(value).startsWith('image/'));
        if (!type) {
          continue;
        }
        const blob = await entry.getType(type);
        out.push({ kind: 'file', type, getAsFile: () => blob });
      }
      return out;
    } catch {
      return [];
    }
  }

  // 系统剪贴板粘贴：优先把图片接住，其余交给内部复制粘贴
  document.addEventListener('paste', (event) => {
    lastPasteEventAt = performance.now();
    if (dialogOpen || isTypingTarget(event.target)) {
      return;
    }
    const images = collectPasteImages(event);
    if (images.length > 0) {
      event.preventDefault();
      void pasteClipboardImages(images);
      return;
    }
    // 我们自己的跨窗口载荷：text/html 里的注释段
    const html = String(event.clipboardData?.getData?.('text/html') ?? '');
    const htmlPayload = readClipboardHtml(html);
    if (htmlPayload === 'invalid') {
      event.preventDefault();
      showToast('剪贴板里的画板数据无法解析（可能被截断或被改写）');
      return;
    }
    if (htmlPayload) {
      event.preventDefault();
      hasInternalCopy = false;
      vscode.postMessage({
        type: 'pastePayload',
        payload: htmlPayload,
        at: screenToWorld(pointer.x, pointer.y),
      });
      return;
    }

    // 剪贴板里的文本和我们复制时写的不一样：说明中间被外部复制过，交还给系统
    const text = String(event.clipboardData?.getData?.('text/plain') ?? '');
    if (!hasInternalCopy || text !== lastCopiedText) {
      hasInternalCopy = false;
      return;
    }
    event.preventDefault();
    pasteClipboard();
  });

  window.addEventListener('message', (event) => {
    const payload = event.data;
    if (!payload) {
      return;
    }

    // 粘贴：内部复制的内容已经写进文件，这里只恢复选中
    if (payload.type === 'pasted') {
      const ids = Array.isArray(payload.ids) ? payload.ids.filter((id) => typeof id === 'string') : [];
      selectedIds = new Set(ids);
      applySelection();
      if (ids.length > 0) {
        showToast(
          `已粘贴 ${payload.noteCount ?? 0} 张便签、${payload.ropeCount ?? 0} 条绳子、${payload.inkCount ?? 0} 条手绘`,
        );
      }
      return;
    }

    if (payload.type === 'pasteEmpty') {
      hasInternalCopy = false;
      showToast('没有可粘贴的内容：先在板子上复制一些对象');
      return;
    }

    // 粘贴「绳子」：带着它原来的样式进入结绳模式
    if (payload.type === 'pasteRopeTemplate' && payload.rope) {
      ropeTemplate = payload.rope;
      if (!ropeMode) {
        enterRopeMode();
      }
      showToast('已带上绳子样式：点两个锚点放置（Esc 取消）');
      return;
    }

    // 扩展把用户选的图片读成 data URL 送回来，这里压缩后再写回去
    if (payload.type === 'imagePicked') {
      if (!payload.ok || typeof payload.dataUrl !== 'string') {
        return;
      }
      if (dialogOpen && dialogTarget?.el?.dataset?.id === payload.id && dialogImage) {
        const preview = document.createElement('img');
        preview.className = 'dialog__image-img';
        preview.alt = '便签图片';
        preview.src = payload.dataUrl;
        dialogImage.replaceChildren(preview);
      }
      void storePickedImage(payload.id, payload.dataUrl);
      return;
    }

    if (payload.type === 'noteAnalysis' && typeof payload.id === 'string') {
      noteAnalyses.set(payload.id, payload);
      noteFeatureActions.set(
        payload.id,
        Array.isArray(payload.actions) ? payload.actions : [],
      );
      if (pendingSyntaxNoteId === payload.id) {
        openSyntaxDialog(payload.id);
      } else if (payload.silent !== true) {
        const count = Array.isArray(payload.refs) ? payload.refs.length : 0;
        showToast(`已重新分析：${count} 个符号`);
      }
      return;
    }

    if (
      payload.type === 'featureResult' &&
      Array.isArray(payload.locations) &&
      payload.locations.length > 0
    ) {
      const first = payload.locations[0];
      const suffix =
        payload.locations.length > 1 ? `（共 ${payload.locations.length} 处）` : '';
      showToast(
        `下一步骤：${String(first.path ?? '')}:${first.line ?? '?'}:${first.column ?? '?'}${suffix}`,
      );
      return;
    }

    if (payload.type === 'toast') {
      showToast(String(payload.text ?? ''), 6000);
      return;
    }

    if (payload.type !== 'render') {
      return;
    }
    render(payload);
    // 页面被销毁重建时可以先画缓存，不用等扩展侧再推一次
    vscode.setState(payload);
  });

  const cached = vscode.getState();
  if (cached) {
    render(cached);
  }

  vscode.postMessage({ type: 'ready' });
})();
