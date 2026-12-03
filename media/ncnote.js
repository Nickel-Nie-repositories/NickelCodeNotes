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
  const ropeHintEl = /** @type {HTMLElement} */ (
    document.getElementById('rope-hint') ??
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
  const dialogImage = /** @type {HTMLElement} */ (document.getElementById('dialog-image'));
  const dialogTagsField = /** @type {HTMLElement} */ (document.getElementById('dialog-tags-field'));
  const dialogColorField = /** @type {HTMLElement} */ (document.getElementById('dialog-color-field'));
  const dialogColorEl = /** @type {HTMLInputElement} */ (document.getElementById('dialog-color'));
  const tagDialogEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog'));
  const tagDialogBackdropEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-backdrop'));
  const tagDialogTextEl = /** @type {HTMLInputElement} */ (document.getElementById('tag-dialog-text'));
  const tagDialogColorEl = /** @type {HTMLInputElement} */ (document.getElementById('tag-dialog-color'));
  const tagDialogSaveEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-save'));
  const tagDialogCancelEl = /** @type {HTMLElement} */ (document.getElementById('tag-dialog-cancel'));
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
  /** 绳头/绳尾可用的箭头形状（与 format.ts 的白名单保持一致） */
  const ROPE_ENDS = ['none', 'chevron', 'chevronIn', 'triangle', 'triangleFill', 'diamond', 'diamondFill'];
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

  /** 图片便签原图替换的缩放阈值（预留：目前导入只存显示版本，不会触发） */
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
      const el = document.createElement('div');
      el.className =
        `note note--${note.color} ${extra}` +
        (isTable ? ' note--table' : '') +
        (isPhoto ? ' note--photo' : '') +
        (note.tint ? ' note--custom' : '') +
        ` note--paper-${kindStyle.paper}` +
        ` note--pin-${kindStyle.pin}` +
        ` note--pos-${kindStyle.pos}` +
        ` note--shadow-${kindStyle.shadow}` +
        ` note--rotate-${kindStyle.rotate}` +
        ` note--press-${kindStyle.press}` +
        ` note--font-${kindStyle.font}`;
      el.style.left = `${note.x}px`;
      el.style.top = `${note.y}px`;
      // 表格便签和图片便签的尺寸由内容决定（CSS 里 fit-content + 上限），不写死宽度
      if (!isTable && !isPhoto) {
        el.style.width = `${note.w}px`;
      }
      el.dataset.id = note.id;
      // 用户自己挑的纸色：覆盖预设颜色（CSS 里 --note-tint）
      if (note.tint) {
        el.style.setProperty('--note-tint', note.tint);
      }

      // 每张自己的倾斜角：由 id 决定，所以重渲染不会变
      const tilt = isTable ? 0 : tiltForNote(note.id, kindStyle.rotate);
      el.style.setProperty('--note-tilt', `${tilt.toFixed(2)}deg`);
      el.dataset.tilt = tilt.toFixed(2);
      // 纸色：卷边层拿它画纸背的渐变
      el.style.setProperty(
        '--note-paper-color',
        note.tint || PRESET_TINTS[note.color] || DEFAULT_TINT,
      );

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

      // 抓取点是真实元素：图钉 / 活页环 / 无钉时的一条胶带，由 CSS 按装饰类切换外观
      const grip = document.createElement('span');
      grip.className = 'note__grip';

      // 光圈单独一层，方便 hover / 选中时叠加而不和投影打架
      const ring = document.createElement('span');
      ring.className = 'note__ring';

      // 极高动效：下缘卷起的纸面（只卷纸面，文字不参与）
      let billow = null;
      if (motionLevel === 'extreme') {
        billow = document.createElement('span');
        billow.className = 'note__billow';
      }

      const text = document.createElement('span');
      text.className = 'note__text';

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
          // 预留：原始清晰度版本，镜头放大到阈值时替换显示
          if (note.image.full) {
            img.dataset.full = `data:${note.image.mime};base64,${note.image.full.data}`;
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
        el.classList.add('note--shader');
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

      el.appendChild(ring);
      el.appendChild(grip);
      el.appendChild(text);
      if (billow) {
        el.appendChild(billow);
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

  /** 便签「聚焦箭头」：一圈大小不一的箭头围在四周，一起朝内推 */
  function makeFocusOverlay(width, height) {
    const pad = 26;
    const boxW = width + pad * 2;
    const boxH = height + pad * 2;
    const svg = svgNode('svg', {
      class: 'note__focus',
      viewBox: `${num(-pad)} ${num(-pad)} ${num(boxW)} ${num(boxH)}`,
      width: String(boxW),
      height: String(boxH),
      style: `left: ${num(-pad)}px; top: ${num(-pad)}px; width: ${num(boxW)}px; height: ${num(boxH)}px;`,
      'aria-hidden': 'true',
    });

    const cx = width / 2;
    const cy = height / 2;
    const rx = width / 2 + 10;
    const ry = height / 2 + 10;
    const count = 10;

    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(angle) * rx;
      const py = cy + Math.sin(angle) * ry;
      // 箭头指向中心：本地画一支朝右的折线，再转到"指向圆心"的方向
      const heading = angle + Math.PI;
      const size = 6 + (index % 3) * 2.5;
      const half = size * 0.55;

      // 外层只负责摆位置和方向；内层挂动画，避免 CSS transform 覆盖 transform 属性
      const placed = svgNode('g', {
        transform: `translate(${num(px)} ${num(py)}) rotate(${num((heading * 180) / Math.PI)})`,
      });
      const arrow = svgNode('g', { class: 'note__focus-arrow' });
      arrow.appendChild(
        svgNode('path', {
          d: `M${num(-size * 0.6)} ${num(-half)}L${num(size * 0.6)} 0L${num(-size * 0.6)} ${num(half)}`,
          fill: 'none',
        }),
      );
      placed.appendChild(arrow);
      svg.appendChild(placed);
    }

    return svg;
  }

  /** 便签「描边流光」：一圈圆角矩形，用一小段虚线绕着跑 */
  function makeFlowOverlay(width, height) {
    const box = 12;
    const svg = svgNode('svg', {
      class: 'note__flow',
      viewBox: `${num(-box)} ${num(-box)} ${num(width + box * 2)} ${num(height + box * 2)}`,
      width: String(width + box * 2),
      height: String(height + box * 2),
      style: `left: ${num(-box)}px; top: ${num(-box)}px; width: ${num(width + box * 2)}px; height: ${num(height + box * 2)}px;`,
      'aria-hidden': 'true',
    });
    svg.appendChild(
      svgNode('rect', {
        x: '0',
        y: '0',
        width: String(num(width)),
        height: String(num(height)),
        rx: '6',
        ry: '6',
        pathLength: '100',
        fill: 'none',
      }),
    );
    return svg;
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

  /** 生成一个"手绘"的圆角框路径：控制点按 id 做伪随机抖动 */
  function sketchPath(width, height, seed) {
    const noise = (index) => {
      const value = Math.sin((seed.length + 1) * 12.9898 + index * 78.233) * 43758.5453;
      return (value - Math.floor(value) - 0.5) * 5;
    };
    const pad = 5;
    const x0 = -pad;
    const y0 = -pad;
    const x1 = width + pad;
    const y1 = height + pad;
    const n = (index) => num(noise(index));

    // 从右侧偏上起笔，绕一圈后多画一小段，像手抖的收笔
    return [
      `M${num(x1 - 12 + noise(0))} ${n(1) + y0 + 14}`,
      `Q${num(x1 + 2 + noise(2))} ${num(y0 - 2 + noise(3))} ${num(x1 - 18 + noise(4))} ${num(y0)}`,
      `L${num(x0 + 20 + noise(5))} ${num(y0 + noise(6))}`,
      `Q${num(x0 - 3 + noise(7))} ${num(y0 + 1 + noise(8))} ${num(x0)} ${num(y0 + 22 + noise(9))}`,
      `L${num(x0 + noise(10))} ${num(y1 - 24 + noise(11))}`,
      `Q${num(x0 - 2 + noise(12))} ${num(y1 + 2 + noise(13))} ${num(x0 + 22 + noise(14))} ${num(y1)}`,
      `L${num(x1 - 20 + noise(15))} ${num(y1 + noise(16))}`,
      `Q${num(x1 + 3 + noise(17))} ${num(y1 - 1 + noise(18))} ${num(x1)} ${num(y1 - 22 + noise(19))}`,
      `L${num(x1 + noise(20))} ${num(y0 + 18 + noise(21))}`,
    ].join('');
  }

  function makeSketchOverlay(width, height, seed) {
    const box = 12;
    const svg = svgNode('svg', {
      class: 'note__sketch',
      viewBox: `${num(-box)} ${num(-box)} ${num(width + box * 2)} ${num(height + box * 2)}`,
      width: String(width + box * 2),
      height: String(height + box * 2),
      style: `left: ${num(-box)}px; top: ${num(-box)}px; width: ${num(width + box * 2)}px; height: ${num(height + box * 2)}px;`,
      'aria-hidden': 'true',
    });
    svg.appendChild(
      svgNode('path', {
        d: sketchPath(width, height, seed),
        pathLength: '100',
        fill: 'none',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return svg;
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
  function allObjects() {
    return [
      ...Array.from(notesLayerEl.children),
      ...Array.from(pinsLayerEl.children),
      ...(ropesLayerEl ? Array.from(ropesLayerEl.children) : []),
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

  function svgNode(name, attrs) {
    const node = document.createElementNS(SVG_NS, name);
    for (const key of Object.keys(attrs)) {
      node.setAttribute(key, String(attrs[key]));
    }
    return node;
  }

  function num(value) {
    return Math.round(value * 100) / 100;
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

  /** 每种绳子用自己的形状设置 */
  function curveConfigFor(style) {
    if (style === 'ribbon') {
      return ribbonSettings;
    }
    if (style === 'chain') {
      return chainSettings;
    }
    if (style === 'cable') {
      return cableSettings;
    }
    if (style === 'twisted') {
      return twistedSettings;
    }
    if (style === 'tape') {
      return tapeSettings;
    }
    if (style.startsWith('duo')) {
      return duoSettings;
    }
    if (style === 'line' || style === 'dash' || style === 'double') {
      return lineSettings;
    }
    return braidSettings;
  }

  /** 归一化的下垂形状：s ∈ [0,1]，中点 1、两端 0 */
  function sagShape(s, curve) {
    if (curve === 'parabola') {
      return 4 * s * (1 - s);
    }

    // 悬链线：把 cosh 曲线归一化到中点垂度为 1
    const k = 4.5;
    const denominator = 1 - Math.cosh(k / 2);
    return (Math.cosh(k * (s - 0.5)) - Math.cosh(k / 2)) / denominator;
  }

  /**
   * 中心线采样：沿两点连线走，再按设置的下垂形状**竖直向下**偏移。
   *
   * 为什么不用「垂直于连线的法线」：那样竖直的绳子会朝左/右鼓出去，
   * 而且两端上下颠倒时法线会翻转，中间出现一次方向跳变。
   * 重力方向永远是向下，所以统一朝下偏移，并按水平跨度缩放——
   * 越接近竖直，水平跨度越小，下垂自然收敛到 0。
   */
  function ropeCurve(from, to, config) {
    const settings = config ?? braidSettings;
    const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const ux = (to.x - from.x) / dist;
    const uy = (to.y - from.y) / dist;

    // 水平跨度：绳子的「有效下垂长度」
    const span = Math.abs(ux) * dist;
    const maxSag = Math.min(140, span * 0.22);
    const sag = maxSag * ((Number(settings.sag) || 0) / 100);
    const steps = Math.max(24, Math.round(dist / 6));
    const points = [];

    for (let i = 0; i <= steps; i += 1) {
      const s = i / steps;
      const offset = sag * sagShape(s, settings.curve);
      points.push({
        x: from.x + ux * dist * s,
        y: from.y + uy * dist * s + offset,
      });
    }

    return points;
  }

  /**
   * 中心线 → 之字形顶点：每隔一小段左右交替偏移。
   * 描边后边缘是波浪的，而不是一根直筒——这是麻绳质感的关键。
   */
  function ropeZigzag(points, width) {
    // 腿长 > 绳宽：每段斜边足够宽，叠起来才是圆柱而不是一条细 Z
    const amp = width * 0.15;
    const step = Math.max(4, width * 1.5);
    const verts = [{ x: points[0].x, y: points[0].y }];
    let sign = 1;
    let total = 0;
    let nextAt = step;

    for (let i = 1; i < points.length; i += 1) {
      const ax = points[i - 1].x;
      const ay = points[i - 1].y;
      const bx = points[i].x;
      const by = points[i].y;
      const segLen = Math.hypot(bx - ax, by - ay);
      if (segLen < 1e-6) {
        continue;
      }

      const tx = (bx - ax) / segLen;
      const ty = (by - ay) / segLen;

      // nextAt 每次严格 +step，所以循环一定收敛
      while (nextAt <= total + segLen) {
        const d = nextAt - total;
        const px = ax + tx * d;
        const py = ay + ty * d;
        verts.push({ x: px - ty * amp * sign, y: py + tx * amp * sign });
        sign = -sign;
        nextAt += step;
      }

      total += segLen;
    }

    const last = points[points.length - 1];
    verts.push({ x: last.x, y: last.y });
    return verts;
  }

  function polylinePath(points) {
    return points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${num(point.x)} ${num(point.y)}`)
      .join('');
  }

  /** 一条绳子的全部图元（不含外层 <g>）；拖动时整组替换即可 */
  function ropeChildren(rope, from, to, centerOverride) {
    const width = Math.max(1, Number(rope.width) || 5);
    const parts = [];
    const center = centerOverride ?? ropeCurve(from, to, curveConfigFor(rope.style));

    /*
     * 端头箭头：先按箭头长度把线身裁短一截，箭头画在端点上，
     * 这样线头不会从空心箭头里穿出来。
     */
    const headType = ROPE_ENDS.includes(rope.head) ? rope.head : 'none';
    const tailType = ROPE_ENDS.includes(rope.tail) ? rope.tail : 'none';
    const arrowSize = arrowLength(width);
    const body = trimCenter(
      center,
      headType === 'none' ? 0 : arrowSize * 0.85,
      tailType === 'none' ? 0 : arrowSize * 0.85,
    );
    const finish = (styleParts) => {
      const all = parts.concat(styleParts);
      if (headType !== 'none') {
        all.push(...arrowParts(rope, center, width, headType, true));
      }
      if (tailType !== 'none') {
        all.push(...arrowParts(rope, center, width, tailType, false));
      }
      return all;
    };
    const centerPath = polylinePath(body);

    // 影子：同一根线偏移一点、画得粗一点。锁链的环之间有缝，垫一条实线会露出来
    const shadowOn = curveConfigFor(rope.style).shadow !== false;
    if (rope.style !== 'chain' && shadowOn) {
      parts.push(
        svgNode('path', {
          d: centerPath,
          fill: 'none',
          stroke: 'rgba(0, 0, 0, 0.22)',
          'stroke-width': width * 1.4,
          'stroke-linecap': 'round',
          transform: 'translate(2 3)',
        }),
      );
    }

    // 命中区：透明的粗描边，绳子里只有它会响应指针事件
    parts.push(
      svgNode('path', {
        d: centerPath,
        class: 'rope__hit',
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': width + 14,
        'stroke-linecap': 'round',
        'pointer-events': 'stroke',
      }),
    );

    if (rope.style === 'chain') {
      return finish(chainParts(rope, body, width, shadowOn));
    }

    if (rope.style === 'ribbon') {
      return finish(ribbonParts(rope, body, width));
    }

    if (rope.style === 'cable') {
      return finish(cableParts(rope, body, width));
    }

    if (rope.style === 'twisted') {
      return finish(twistedParts(rope, body, width));
    }

    if (rope.style === 'tape') {
      return finish(tapeParts(rope, body, width));
    }

    if (rope.style.startsWith('duo') || rope.style === 'line' || rope.style === 'dash' || rope.style === 'double') {
      return finish(simpleLineParts(rope, body, width));
    }

    // 编织麻绳：之字形折线，奇偶段交替用主色 / 辅色
    const verts = ropeZigzag(body, width);
    const even = [];
    const odd = [];
    for (let i = 0; i < verts.length - 1; i += 1) {
      const seg = `M${num(verts[i].x)} ${num(verts[i].y)}L${num(verts[i + 1].x)} ${num(verts[i + 1].y)}`;
      (i % 2 === 0 ? even : odd).push(seg);
    }

    // 描边比振幅宽很多：整体是一根圆柱，边缘只留两股绳交替的轻微起伏
    const strokeWidth = Math.max(1, width * 0.8);

    // 毛糙度：用 feTurbulence 位移把两股绳的边揉毛（只在编织麻绳上）
    const rough = Math.max(0, Math.min(100, Number(braidSettings.rough) || 0));
    const strands = svgNode('g', {});

    if (rough > 0) {
      const filterId = `rope-rough-${String(rope.id).replace(/[^\w-]/g, '')}`;
      const defs = svgNode('defs', {});
      const filter = svgNode('filter', {
        id: filterId,
        x: '-20%',
        y: '-20%',
        width: '140%',
        height: '140%',
      });
      filter.appendChild(
        svgNode('feTurbulence', {
          type: 'fractalNoise',
          baseFrequency: '0.9',
          numOctaves: '2',
          seed: '7',
          result: 'noise',
        }),
      );
      filter.appendChild(
        svgNode('feDisplacementMap', {
          in: 'SourceGraphic',
          in2: 'noise',
          scale: String(Math.round((rough / 100) * width * 1.4 * 100) / 100),
          xChannelSelector: 'R',
          yChannelSelector: 'G',
        }),
      );
      defs.appendChild(filter);
      parts.push(defs);
      strands.setAttribute('filter', `url(#${filterId})`);
    }

    strands.appendChild(
      svgNode('path', {
        d: odd.join(''),
        fill: 'none',
        stroke: rope.accent,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    strands.appendChild(
      svgNode('path', {
        d: even.join(''),
        fill: 'none',
        stroke: rope.color,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    parts.push(strands);

    // 上沿高光：让绳股看起来是圆的而不是扁带
    parts.push(
      svgNode('path', {
        d: centerPath,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.2)',
        'stroke-width': Math.max(1, width * 0.16),
        'stroke-linecap': 'round',
        transform: `translate(0 ${num(-width * 0.2)})`,
      }),
    );

    return finish([]);
  }

  /** 两个颜色按比例混合（用于条带的明暗分段） */
  function mixHex(color, target, amount) {
    const parse = (value) => {
      const match = /^#?([0-9a-f]{6})$/i.exec(String(value));
      if (!match) {
        return [128, 128, 128];
      }
      const int = parseInt(match[1], 16);
      return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
    };

    const from = parse(color);
    const to = parse(target);
    const k = Math.max(0, Math.min(1, amount));
    const r = Math.round(from[0] + (to[0] - from[0]) * k);
    const g = Math.round(from[1] + (to[1] - from[1]) * k);
    const b = Math.round(from[2] + (to[2] - from[2]) * k);
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }

  /**
   * 条带：一层光滑的薄带 + 两条窄边（辅色）+ 随扭转摆动的高光。
   * 带的宽度沿长度轻微变化，看起来像被拧过一个角度。
   */
  function ribbonParts(rope, center, width) {
    const parts = [];
    const count = center.length;
    if (count < 2) {
      return parts;
    }

    const gloss = Math.max(0, Math.min(100, Number(ribbonSettings.gloss) || 0)) / 100;
    // 扭转幅度：0 = 平直的一条，1 = 收窄到 0.4 倍宽
    const twist = Math.max(0, Math.min(100, Number(ribbonSettings.twist) || 0)) / 100;
    const drop = 0.6 * twist;

    let total = 0;
    for (let i = 1; i < count; i += 1) {
      total += Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y);
    }
    // 扭转次数跟着长度走：太长会糊，太短看不出
    const turns = Math.max(1, Math.round(total / 200));

    const left = [];
    const right = [];
    const glint = [];

    for (let i = 0; i < count; i += 1) {
      const prev = center[Math.max(0, i - 1)];
      const next = center[Math.min(count - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;

      const s = i / (count - 1);
      const phase = s * Math.PI * 2 * turns;
      // 扭转：这个位置带子收窄或放回，两侧边缘因此有宽窄变化
      const half = (width / 2) * (1 - drop + drop * Math.cos(phase));

      left.push({ x: center[i].x + nx * half, y: center[i].y + ny * half });
      right.push({ x: center[i].x - nx * half, y: center[i].y - ny * half });
      // 高光跟着扭转在两侧之间摆动；扭转关掉时光滑地走在中间
      const offset = half * 0.55 * Math.cos(phase) * twist;
      glint.push({ x: center[i].x + nx * offset, y: center[i].y + ny * offset });
    }

    /*
     * 带身：切成若干段，每段按扭转相位给不同亮度。
     * 只有「宽窄变化」看起来只是细了一点；只有明暗交替才读得出"带子被拧了一个角度"。
     */
    const segmentCount = Math.max(6, Math.min(20, Math.round((count - 1) / 4)));
    const span = Math.max(1, Math.floor((count - 1) / segmentCount));

    for (let start = 0; start < count - 1; start += span) {
      const end = Math.min(count - 1, start + span);
      const mid = (start + end) / 2 / (count - 1);
      const phase = mid * Math.PI * 2 * turns;
      const shade = 0.5 + 0.5 * Math.cos(phase); // 1 = 正对光，0 = 侧棱
      // 明暗强度也跟着扭转幅度走：扭转 0 时是一条纯色平带
      const strength = Math.abs(shade - 0.5) * 2 * twist;

      const fill =
        shade >= 0.5
          ? mixHex(rope.color, '#ffffff', strength * 0.275)
          : mixHex(rope.color, '#000000', strength * 0.3);

      parts.push(
        svgNode('path', {
          d:
            `M${num(left[start].x)} ${num(left[start].y)}` +
            `L${num(left[end].x)} ${num(left[end].y)}` +
            `L${num(right[end].x)} ${num(right[end].y)}` +
            `L${num(right[start].x)} ${num(right[start].y)}Z`,
          fill,
          stroke: fill,
          'stroke-width': 0.6,
        }),
      );
    }

    // 两端收圆，避免出现齐口的硬边
    for (const point of [center[0], center[count - 1]]) {
      parts.push(
        svgNode('circle', {
          cx: num(point.x),
          cy: num(point.y),
          r: num(width * 0.36),
          fill: rope.color,
        }),
      );
    }

    // 两侧窄边：条带的双色就体现在这里，辅色只占边缘一窄条
    const edgeWidth = Math.max(1, width * 0.2);
    for (const edge of [left, right]) {
      parts.push(
        svgNode('path', {
          d: polylinePath(edge),
          fill: 'none',
          stroke: rope.accent,
          'stroke-width': edgeWidth,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    // 光泽度：贴着一侧打的高光
    if (gloss > 0) {
      parts.push(
        svgNode('path', {
          d: polylinePath(glint),
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': Math.max(1, width * 0.16),
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: num(gloss * 0.55),
        }),
      );
    }

    return parts;
  }

  /** 沿折线按弧长取点，附带切线角度（度） */
  function pointAlong(points, distances, distance) {
    const total = distances[distances.length - 1] || 0;
    const d = Math.max(0, Math.min(total, distance));

    let i = 1;
    while (i < distances.length - 1 && distances[i] < d) {
      i += 1;
    }

    const prev = points[i - 1];
    const next = points[i];
    const span = Math.max(1e-6, distances[i] - distances[i - 1]);
    const t = (d - distances[i - 1]) / span;

    return {
      x: prev.x + (next.x - prev.x) * t,
      y: prev.y + (next.y - prev.y) * t,
      angle: (Math.atan2(next.y - prev.y, next.x - prev.x) * 180) / Math.PI,
    };
  }

  /**
   * 锁链：一串交替主色 / 辅色的椭圆环。
   * 环之间略有重叠，相邻环一大一小，看起来才是环环相扣。
   */
  /** 沿中心线取法线与弧长（三个新样式共用） */
  function ropeFrame(center) {
    const count = center.length;
    const normals = [];
    const dist = [0];
    let total = 0;
    for (let i = 0; i < count; i += 1) {
      const prev = center[Math.max(0, i - 1)];
      const next = center[Math.min(count - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      normals.push({ x: -ty / len, y: tx / len });
      if (i > 0) {
        total += Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y);
        dist.push(total);
      }
    }
    return { normals, dist, total: total || 1 };
  }

  /** 线缆：圆柱体——本体 + 下缘暗边 + 上部亮面 + 一条高光 + 辅色走线 */
  function cableParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const d = polylinePath(center);
    const gloss = Math.max(0, Math.min(100, Number(cableSettings.gloss) || 0)) / 100;

    const stroke = (color, w, transform, opacity) =>
      svgNode('path', {
        d,
        fill: 'none',
        stroke: color,
        'stroke-width': w,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        ...(transform ? { transform } : {}),
        ...(opacity === undefined ? {} : { opacity: String(opacity) }),
      });

    // 圆柱本体
    parts.push(stroke(rope.color, width));
    // 下缘暗边：往右下偏，制造厚度
    parts.push(
      stroke(
        `rgba(0, 0, 0, ${(0.2 + gloss * 0.2).toFixed(2)})`,
        width * 0.55,
        `translate(${(width * 0.16).toFixed(2)} ${(width * 0.22).toFixed(2)})`,
      ),
    );
    // 上部亮面
    parts.push(
      stroke(
        `rgba(255, 255, 255, ${(0.18 + gloss * 0.32).toFixed(2)})`,
        width * 0.48,
        `translate(${(-width * 0.12).toFixed(2)} ${(-width * 0.2).toFixed(2)})`,
      ),
    );
    // 高光细线（塑料外皮的那条反光）
    parts.push(
      stroke(
        `rgba(255, 255, 255, ${(0.3 + gloss * 0.5).toFixed(2)})`,
        Math.max(0.6, width * 0.12),
        `translate(${(-width * 0.16).toFixed(2)} ${(-width * 0.3).toFixed(2)})`,
      ),
    );
    // 辅色走线，贴着下半侧
    parts.push(
      stroke(rope.accent, Math.max(0.8, width * 0.14), `translate(0 ${(width * 0.1).toFixed(2)})`, 0.95),
    );
    return parts;
  }

  /** 双绞线：两股线交缠，外面罩一层半透明护套 */
  function twistedParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const d = polylinePath(center);
    const pitch = Math.max(0, Math.min(100, Number(twistedSettings.pitch) || 0)) / 100;
    const frame = ropeFrame(center);
    // 缠得紧一点：同样长度下圈数更多
    const turns = Math.max(2, (frame.total / 170) * (0.9 + pitch * 2.8));
    const amp = width * 0.3;
    const strandWidth = Math.max(1, width * 0.34);

    const strandA = [];
    const strandB = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      const phase = (frame.dist[i] / frame.total) * Math.PI * 2 * turns;
      const offset = Math.sin(phase) * amp;
      strandA.push({ x: center[i].x + n.x * offset, y: center[i].y + n.y * offset });
      strandB.push({ x: center[i].x - n.x * offset, y: center[i].y - n.y * offset });
    }

    const strokeOf = (points, color, w) =>
      svgNode('path', {
        d: polylinePath(points),
        fill: 'none',
        stroke: color,
        'stroke-width': w,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });

    /*
     * 分段交替绘制：每段里"后画的那股"显在上面。
     * 段与段之间交换上下顺序，看上去才是互相缠绕，
     * 而不是一条永远压着另一条。
     */
    const segments = Math.max(4, Math.round(turns * 2));
    for (let seg = 0; seg < segments; seg += 1) {
      const start = Math.floor(((center.length - 1) * seg) / segments);
      const end = Math.min(
        center.length,
        Math.floor(((center.length - 1) * (seg + 1)) / segments) + 2,
      );
      // 颜色是固定的：A 永远是主色、B 永远是辅色；
      // 只有「谁后画」在交替，这样上层在换，但每根线自身不是拼接的
      if (seg % 2 === 0) {
        parts.push(strokeOf(strandA.slice(start, end), rope.color, strandWidth));
        parts.push(strokeOf(strandB.slice(start, end), rope.accent, strandWidth));
      } else {
        parts.push(strokeOf(strandB.slice(start, end), rope.accent, strandWidth));
        parts.push(strokeOf(strandA.slice(start, end), rope.color, strandWidth));
      }
    }

    // 护套叠在线的外面：暗边 + 半透明管壁 + 一条高光
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(16, 20, 28, 0.18)',
        'stroke-width': width,
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.13)',
        'stroke-width': width * 0.82,
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.3)',
        'stroke-width': Math.max(0.6, width * 0.11),
        'stroke-linecap': 'round',
        transform: `translate(0 ${(-width * 0.28).toFixed(2)})`,
      }),
    );
    return parts;
  }

  /** 彩带：金属光泽的宽条 + 细碎反光 + 辅色带缠绕 */
  function tapeParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const gloss = Math.max(0, Math.min(100, Number(tapeSettings.gloss) || 0)) / 100;
    const frame = ropeFrame(center);
    const half = width / 2;

    const left = [];
    const right = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      left.push({ x: center[i].x + n.x * half, y: center[i].y + n.y * half });
      right.push({ x: center[i].x - n.x * half, y: center[i].y - n.y * half });
    }
    // 左边界正向 + 右边界反向，闭合才是一条带子（正向拼会自交成一个弓形）
    const band =
      polylinePath(left) +
      polylinePath(right.slice().reverse()).replace(/^M/, 'L') +
      'Z';

    parts.push(svgNode('path', { d: band, fill: rope.color, stroke: 'none' }));

    // 上下边缘各压一条暗边，带子才有厚度
    parts.push(
      svgNode('path', {
        d: polylinePath(left),
        fill: 'none',
        stroke: 'rgba(0, 0, 0, 0.22)',
        'stroke-width': Math.max(0.6, width * 0.08),
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d: polylinePath(right),
        fill: 'none',
        stroke: 'rgba(0, 0, 0, 0.18)',
        'stroke-width': Math.max(0.6, width * 0.08),
        'stroke-linecap': 'round',
      }),
    );

    /*
     * 细碎反光：一小片一小片的四边形碎屑（金箔那种）。
     * 亮片用白色低透明度，暗片用黑色，交错分布；
     * 位置用下标做伪随机，保证每次渲染都落在同一处。
     */
    const flakes = Math.max(10, Math.round(center.length / 3));
    for (let k = 0; k < flakes; k += 1) {
      const i = Math.floor(((k + 0.5) / flakes) * (center.length - 1));
      const n = frame.normals[i];
      const t = { x: -n.y, y: n.x };
      const noise = Math.abs(Math.sin(i * 12.9898 + k * 78.233));
      const noise2 = Math.abs(Math.sin(i * 45.11 + k * 13.7));

      const along = (noise2 - 0.5) * width * 0.9;
      const across = (noise - 0.5) * half * 1.1;
      const base = {
        x: center[i].x + n.x * across + t.x * along,
        y: center[i].y + n.y * across + t.y * along,
      };
      const size = width * (0.16 + noise2 * 0.2);

      const quad = [
        { x: base.x - t.x * size * 0.75 - n.x * size * 0.4, y: base.y - t.y * size * 0.75 - n.y * size * 0.4 },
        { x: base.x + t.x * size * 0.9 - n.x * size * 0.3, y: base.y + t.y * size * 0.9 - n.y * size * 0.3 },
        { x: base.x + t.x * size * 0.55 + n.x * size * 0.42, y: base.y + t.y * size * 0.55 + n.y * size * 0.42 },
        { x: base.x - t.x * size * 0.6 + n.x * size * 0.36, y: base.y - t.y * size * 0.6 + n.y * size * 0.36 },
      ];
      const points = quad.map((point) => `${num(point.x)} ${num(point.y)}`).join('L');
      const bright = noise > 0.35;
      parts.push(
        svgNode('path', {
          d: `M${points}Z`,
          fill: bright
            ? `rgba(255, 255, 255, ${(0.12 + gloss * 0.5 * noise).toFixed(2)})`
            : `rgba(0, 0, 0, ${(0.1 + 0.14 * noise).toFixed(2)})`,
          stroke: 'none',
        }),
      );
    }

    // 辅色缠绕：沿带子走一条正弦曲线
    const turns = Math.max(1, frame.total / 90);
    const wrap = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      const phase = (frame.dist[i] / frame.total) * Math.PI * 2 * turns;
      const offset = Math.cos(phase) * half * 0.92;
      wrap.push({ x: center[i].x + n.x * offset, y: center[i].y + n.y * offset });
    }
    parts.push(
      svgNode('path', {
        d: polylinePath(wrap),
        fill: 'none',
        stroke: rope.accent,
        'stroke-width': Math.max(0.8, width * 0.17),
        'stroke-linecap': 'round',
        opacity: '0.92',
      }),
    );
    return parts;
  }

  /**
   * 七种简单线：
   *   单色族（line / dash / double）直接用描边，虚线用 stroke-dasharray；
   *   双色族（duoXxx）沿曲线切段，一段段填色，才做得出"平行四边形"的倾斜。
   */
  function simpleLineParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const style = rope.style;
    const duo = style.startsWith('duo');
    const dashed = style === 'dash' || style === 'duoDash' || style === 'duoDoubleDash';
    const double = style === 'double' || style === 'duoDouble' || style === 'duoDoubleDash';
    const frame = ropeFrame(center);

    const offsetPoints = (offset) =>
      center.map((point, index) => ({
        x: point.x + frame.normals[index].x * offset,
        y: point.y + frame.normals[index].y * offset,
      }));

    if (!duo) {
      const dash = Math.max(0, Math.min(100, Number(lineSettings.dash) || 0)) / 100;
      const dashLength = 4 + dash * 42;
      const dashArray = dashed ? `${num(dashLength)} ${num(dashLength * 0.8)}` : '';
      const strokeWidth = double ? Math.max(1, width * 0.3) : width;
      const offsets = double ? [width * 0.26, -width * 0.26] : [0];

      for (const offset of offsets) {
        parts.push(
          svgNode('path', {
            d: polylinePath(offsetPoints(offset)),
            fill: 'none',
            stroke: rope.color,
            'stroke-width': strokeWidth,
            // 虚线用平头：圆头会让每段看起来像胶囊
            'stroke-linecap': dashed ? 'butt' : 'round',
            ...(dashArray ? { 'stroke-dasharray': dashArray } : {}),
          }),
        );
      }
      return parts;
    }

    // 双色族：按弧长切成等长的段，交替填主色 / 辅色
    const periodRaw = Math.max(0, Math.min(100, Number(duoSettings.period) || 0)) / 100;
    const slantRaw = Math.max(0, Math.min(100, Number(duoSettings.slant) || 0)) / 100;
    const segmentLength = 12 + periodRaw * 76;
    const count = Math.max(2, Math.round(frame.total / segmentLength));
    const slash = slantRaw * width * 1.1;
    const dash = Math.max(0, Math.min(100, Number(lineSettings.dash) || 0)) / 100;
    const fillRatio = 0.4 + dash * 0.5;

    const rows = double ? [width * 0.3, -width * 0.3] : [0];
    const halfWidth = double ? width * 0.16 : width / 2;

    for (const rowOffset of rows) {
      for (let index = 0; index < count; index += 1) {
        const from = Math.round((index / count) * (center.length - 1));
        const to = Math.round(((index + 1) / count) * (center.length - 1));
        if (to <= from) {
          continue;
        }
        const end = dashed ? from + Math.max(1, Math.round((to - from) * fillRatio)) : to;
        const clampedEnd = Math.min(end, to);

        const base = (pointIndex) => ({
          x: center[pointIndex].x + frame.normals[pointIndex].x * rowOffset,
          y: center[pointIndex].y + frame.normals[pointIndex].y * rowOffset,
        });
        const start = base(from);
        const stop = base(clampedEnd);
        const n0 = frame.normals[from];
        const n1 = frame.normals[clampedEnd];
        const t0 = { x: -n0.y, y: n0.x };
        const t1 = { x: -n1.y, y: n1.x };
        /*
         * 斜截面：每条切分边的"上角前移、下角后移"，切分线就不再垂直于绳子。
         * 起边与终边用同样的斜法，相邻两段共用同一条切口，拼起来无缝。
         */
        const quad = [
          { x: start.x + n0.x * halfWidth + t0.x * slash, y: start.y + n0.y * halfWidth + t0.y * slash },
          { x: start.x - n0.x * halfWidth - t0.x * slash, y: start.y - n0.y * halfWidth - t0.y * slash },
          { x: stop.x - n1.x * halfWidth - t1.x * slash, y: stop.y - n1.y * halfWidth - t1.y * slash },
          { x: stop.x + n1.x * halfWidth + t1.x * slash, y: stop.y + n1.y * halfWidth + t1.y * slash },
        ];

        parts.push(
          svgNode('path', {
            d: `M${quad.map((point) => `${num(point.x)} ${num(point.y)}`).join('L')}Z`,
            fill: index % 2 === 0 ? rope.color : rope.accent,
            stroke: 'none',
          }),
        );
      }
    }
    return parts;
  }

  /** 箭头长度：跟随绳子粗细，细绳也不会缩成一粒 */
  function arrowLength(width) {
    return Math.max(width * 2.4, width + 10);
  }

  /** 按长度裁掉折线两端（0 表示不裁），用于给箭头让位 */
  function trimCenter(center, headLength, tailLength) {
    const trim = (points, length, fromStart) => {
      let remaining = length;
      const out = points.slice();
      while (remaining > 0.01 && out.length > 2) {
        const a = fromStart ? out[0] : out[out.length - 1];
        const b = fromStart ? out[1] : out[out.length - 2];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        if (remaining >= d) {
          remaining -= d;
          if (fromStart) {
            out.shift();
          } else {
            out.pop();
          }
        } else {
          const t = remaining / d;
          const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          if (fromStart) {
            out[0] = point;
          } else {
            out[out.length - 1] = point;
          }
          remaining = 0;
        }
      }
      return out;
    };

    let points = center;
    if (headLength > 0) {
      points = trim(points, headLength, true);
    }
    if (tailLength > 0) {
      points = trim(points, tailLength, false);
    }
    return points;
  }

  /**
   * 绳子端头的箭头：尖端点落在锚点上，形状朝绳内展开。
   * chevron 系列是描边的折线，其余是闭合多边形（空心/实心）。
   */
  function arrowParts(rope, center, width, type, atStart) {
    if (center.length < 2) {
      return [];
    }

    const tip = atStart ? center[0] : center[center.length - 1];
    const before = atStart ? center[1] : center[center.length - 2];
    const dx = tip.x - before.x;
    const dy = tip.y - before.y;
    const len = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / len, y: dy / len };
    const normal = { x: -dir.y, y: dir.x };

    const size = arrowLength(width);
    // 半宽至少是绳子的半粗，箭头不会比绳子还窄
    const half = Math.max(size * 0.5, width * 0.95);
    // 折线箭头的笔画也不比绳子细
    const strokeWidth = Math.max(1.5, width);

    const at = (along, across) => ({
      x: tip.x - dir.x * along + normal.x * across,
      y: tip.y - dir.y * along + normal.y * across,
    });

    if (type === 'chevron' || type === 'chevronIn') {
      const points =
        type === 'chevron'
          ? [at(size, half), at(0, 0), at(size, -half)]
          : [at(0, half), at(size, 0), at(0, -half)];
      return [
        svgNode('path', {
          d: points.map((point) => `${num(point.x)} ${num(point.y)}`).join('L').replace(/^/, 'M'),
          fill: 'none',
          stroke: rope.color,
          'stroke-width': strokeWidth,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      ];
    }

    const filled = type === 'triangleFill' || type === 'diamondFill';
    const points =
      type === 'triangle' || type === 'triangleFill'
        ? [at(0, 0), at(size, half), at(size, -half)]
        : [at(0, 0), at(size * 0.5, half * 0.9), at(size, 0), at(size * 0.5, -half * 0.9)];

    return [
      svgNode('path', {
        d: `M${points.map((point) => `${num(point.x)} ${num(point.y)}`).join('L')}Z`,
        fill: filled ? rope.color : 'none',
        stroke: filled ? 'none' : rope.color,
        'stroke-width': filled ? 0 : Math.max(1.2, width * 0.7),
        'stroke-linejoin': 'round',
      }),
    ];
  }

  function chainParts(rope, center, width, shadowOn) {
    const parts = [];
    const count = center.length;
    if (count < 2) {
      return parts;
    }

    const distances = [0];
    for (let i = 1; i < count; i += 1) {
      distances.push(
        distances[i - 1] + Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y),
      );
    }

    const total = distances[count - 1];
    if (!(total > 0.5)) {
      return parts;
    }

    const linkLength = Math.max(6, width * 2.2);
    const step = Math.max(4, linkLength * 0.62);
    const strokeWidth = Math.max(1, width * 0.3);

    // 环心位置：两端各留半个环长，中间均分
    const positions = [];
    if (total <= linkLength) {
      positions.push(total / 2);
    } else {
      const span = total - linkLength;
      const links = Math.max(1, Math.round(span / step) + 1);
      for (let i = 0; i < links; i += 1) {
        positions.push(linkLength / 2 + (links === 1 ? 0 : (span * i) / (links - 1)));
      }
    }

    positions.forEach((distance, index) => {
      const at = pointAlong(center, distances, distance);
      const even = index % 2 === 0;

      parts.push(
        svgNode('ellipse', {
          cx: num(at.x),
          cy: num(at.y),
          rx: num((linkLength / 2) * (even ? 1 : 0.8)),
          ry: num(width / 2),
          fill: 'none',
          stroke: even ? rope.color : rope.accent,
          'stroke-width': num(strokeWidth),
          // 环要顺着绳子方向躺下
          transform: `rotate(${num(at.angle)} ${num(at.x)} ${num(at.y)})`,
        }),
      );
    });

    if (!shadowOn) {
      return parts;
    }

    /*
     * 锁链的环之间有缝：垫一条实线影子会从缝里露出来，所以用 feDropShadow
     * 按环的轮廓投影，缝隙自然透光。
     */
    const filterId = `chain-shadow-${String(rope.id).replace(/[^\w-]/g, '')}`;
    const defs = svgNode('defs', {});
    const filter = svgNode('filter', {
      id: filterId,
      x: '-20%',
      y: '-20%',
      width: '140%',
      height: '140%',
    });
    filter.appendChild(
      svgNode('feDropShadow', {
        dx: '2',
        dy: '3',
        stdDeviation: '1.4',
        'flood-color': '#000',
        'flood-opacity': '0.35',
      }),
    );
    defs.appendChild(filter);

    const group = svgNode('g', { filter: `url(#${filterId})` });
    group.replaceChildren(...parts);

    return [defs, group];
  }

  /** 一条绳子的包围盒（含描边和投影的余量） */
  function ropeBox(rope, from, to, centerOverride) {
    const width = Math.max(1, Number(rope.width) || 5);
    const pad = width * 1.8 + 10;
    const center = centerOverride ?? ropeCurve(from, to, curveConfigFor(rope.style));

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of center) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }

    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(1, maxX - minX + pad * 2),
      h: Math.max(1, maxY - minY + pad * 2),
    };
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
   * 拖动中让绳子跟手：只重算挂在被拖对象上的那几条，其余绳子完全不碰。
   * 开销和「被拖动的绳子数」成正比，不是全量重绘。
   */
  function refreshRopesFor(ids) {
    if (!ropesLayerEl || ids.size === 0) {
      return;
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

    vscode.postMessage({
      type: 'addRope',
      rope: {
        id,
        from: { kind: from.kind, id: from.id },
        to: { kind: to.kind, id: to.id },
        style: ropeDefaults.style,
        color: ropeDefaults.color,
        accent: ropeDefaults.accent,
        width: ropeDefaults.width,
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
    renderNotes(board.notes, payload.decoration ?? []);
    renderPins(board.pins ?? []);
    // 绳子要在便签之后画：它需要读便签上的钉子位置
    renderRopes(board.ropes ?? [], board);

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
    if (!drag || (drag.kind !== 'drag' && drag.kind !== 'pin') || !drag.group) {
      return;
    }

    const rect = viewportEl.getBoundingClientRect();
    const worldX = (pointer.x - rect.left - camera.x) / camera.zoom;
    const worldY = (pointer.y - rect.top - camera.y) / camera.zoom;

    // 以「被按住的那张」为基准算位移，再整组平移
    const dx = worldX - drag.grabX - drag.noteLeft;
    const dy = worldY - drag.grabY - drag.noteTop;

    const moved = new Set();
    for (const member of drag.group) {
      member.el.style.left = `${member.left + dx}px`;
      member.el.style.top = `${member.top + dy}px`;
      const id = idOf(member.el);
      if (id) {
        moved.add(id);
      }
    }

    // 绳子立刻跟着动，而不是等提交后的整板重绘
    refreshRopesFor(moved);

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

  /** 松手时提交一次编辑：整组坐标一起写，仍然是一个撤销步 */
  function commitMove(group) {
    const moves = [];

    for (const member of group ?? []) {
      const id = idOf(member.el);
      if (!id) {
        continue;
      }
      moves.push({
        id,
        x: Math.round(parseFloat(member.el.style.left) * 10) / 10,
        y: Math.round(parseFloat(member.el.style.top) * 10) / 10,
      });
    }

    if (moves.length > 0) {
      vscode.postMessage({ type: 'moveItems', items: moves });
    }
  }

  // ---------- 选中 ----------

  /** 选中态的类名：便签 / 绳子 / 裸图钉各不相同 */
  function selectionClassOf(objectEl) {
    if (objectEl.classList.contains('pin')) {
      return 'pin--selected';
    }
    return isRope(objectEl) ? 'rope--selected' : 'note--selected';
  }

  /** 把选中态贴到当前 DOM 上（重渲染后调用一次即可恢复） */
  function applySelection() {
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
    dialogColorField.hidden = isTitle;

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

    showDialog({ kind: 'note', el });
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
        // 图片便签：标题 + 说明，正文不参与
        vscode.postMessage({ type: 'setText', id, title, caption: text, tags, tint });
        return;
      }
      vscode.postMessage({
        type: 'setText',
        id,
        text,
        tags,
        tint,
        ...(isTable || isShader ? { title } : {}),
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
  dialogResetEl.addEventListener('click', () => resetEditor());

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
    if (event.key !== 'Escape') {
      return;
    }

    if (dialogOpen) {
      event.preventDefault();
      closeEditor();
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

  viewportEl.addEventListener('contextmenu', (event) => {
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

      const items = [{ label: '删除', run: () => removeItems([id]) }];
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

    const world = screenToWorld(event.clientX, event.clientY);
    showMenu(event.clientX, event.clientY, [
      { label: '聚焦原点', run: () => focusOrigin() },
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

        // 点在附属标签 / 任务框 / 着色器播放按钮上：不进入拖拽，交给 click 处理
        if (
          event.button === 0 &&
          (event.target?.closest?.('.note__tag') ||
            event.target?.closest?.('.md-task') ||
            event.target?.closest?.('.note__shader-play'))
        ) {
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
      kind: ropeEl ? 'rope' : pinEl ? 'pin' : gripEl && noteEl ? 'drag' : noteEl ? 'note' : titleEl ? 'title' : 'marquee',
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

    if (ropeEl) {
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
      // 多选时整组一起动
      drag.group = collectDragGroup(pressedEl);
      for (const member of drag.group) {
        member.el.classList.add('is-dragging');
      }
      document.body.classList.add('is-dragging');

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
    } else if (drag.kind === 'drag' || drag.kind === 'pin') {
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

    const { kind, moved, noteEl, titleEl, additive, group, vx, vy, swayEl, ropeEl } = drag;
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
        commitMove(group);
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
        commitMove(group);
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

  window.addEventListener('message', (event) => {
    const payload = event.data;
    if (!payload) {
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
