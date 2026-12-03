// @ts-check
/**
 * 外观面板页面。
 *
 * 页面不认识「图钉」「背景」这些概念——它只按扩展侧发来的 controls 渲染：
 *   kind: 'select' → 下拉框，值变成 class
 *   kind: 'range'  → 滑块，值变成 CSS 变量
 *   kind: 'color'  → 取色器，值变成底色
 *
 * 每个设置小节是一张卡片：该组自己的示意图 + 该组的控件。
 * 卡片用响应式网格排列，宽窗口时并排，避免整页只有细长一列。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  const sectionsEl = /** @type {HTMLElement} */ (document.getElementById('sections'));
  const summaryEl = /** @type {HTMLElement} */ (document.getElementById('summary'));

  /** @type {{ controls: Array<any>, values: Record<string, string|number>, background: any, title: any } | null} */
  let state = null;
  let built = false;

  /** key → 控件引用 */
  const refs = new Map();
  /** 各部门的示意图元素 */
  let backgroundPreview = null;
  let titlePreview = null;
  let barePinPreview = null;
  let ropePreview = null;
  let ropePreviewGroup = null;
  let braidPreview = null;
  let ribbonPreview = null;
  let chainPreview = null;

  // ---------- 构建 ----------

  function buildControls() {
    const groups = [];
    for (const control of state.controls) {
      let group = groups.find((candidate) => candidate.name === control.section);
      if (!group) {
        group = { name: control.section, controls: [] };
        groups.push(group);
      }
      group.controls.push(control);
    }

    for (const group of groups) {
      sectionsEl.appendChild(buildCard(group));
    }

    built = true;
  }

  /** @param {{ name: string, controls: Array<any> }} group */
  function buildCard(group) {
    const card = document.createElement('section');
    card.className = 'card';

    const heading = document.createElement('h2');
    heading.className = 'card__title';
    heading.textContent = group.name;
    card.appendChild(heading);

    const preview = document.createElement('div');
    preview.className = 'card__preview card__preview--' + slug(group.name);
    card.appendChild(preview);
    buildPreview(group.name, preview);

    const fields = document.createElement('div');
    fields.className = 'card__fields';
    for (const control of group.controls) {
      fields.appendChild(buildField(control));
    }
    card.appendChild(fields);

    return card;
  }

  function slug(name) {
    if (name === '便签') {
      return 'note';
    }
    if (name === '背景') {
      return 'background';
    }
    if (name === '裸图钉') {
      return 'barePin';
    }
    if (name === '绳子（默认）') {
      return 'rope';
    }
    if (name === '编织麻绳') {
      return 'braid';
    }
    if (name === '条带') {
      return 'ribbon';
    }
    if (name === '锁链') {
      return 'chain';
    }
    return 'title';
  }

  /** 每个小节各自的示意图 */
  function buildPreview(name, container) {
    if (name === '背景') {
      const frame = document.createElement('div');
      frame.className = 'preview-frame';
      container.appendChild(frame);
      backgroundPreview = frame;
      return;
    }

    if (name === '标题') {
      const title = document.createElement('div');
      title.className = 'preview-title';
      container.appendChild(title);
      titlePreview = title;
      return;
    }

    if (name === '裸图钉') {
      const pin = document.createElement('div');
      pin.className = 'preview-bare-pin preview-bare-pin--round';
      container.appendChild(pin);
      barePinPreview = pin;
      return;
    }

    if (name === '绳子（默认）') {
      const svg = svgEl('svg', { class: 'preview-rope', viewBox: '0 0 220 160' });
      const group = svgEl('g', {});
      svg.appendChild(group);
      container.appendChild(svg);
      ropePreview = svg;
      ropePreviewGroup = group;
      return;
    }

    if (name === '编织麻绳') {
      container.appendChild(buildBraidPreview());
      return;
    }

    if (name === '条带') {
      container.appendChild(buildRibbonPreview());
      return;
    }

    if (name === '锁链') {
      container.appendChild(buildChainPreview());
      return;
    }

    if (name === '待办便签') {
      container.appendChild(buildTodoPreview());
      return;
    }

    if (name === '注释便签') {
      container.appendChild(buildAnnotationPreview());
      return;
    }

    if (name === '着色器便签（实验性）') {
      container.appendChild(buildShaderPreview());
      return;
    }

    if (name === '便签动效') {
      container.appendChild(buildMotionPreview());
      return;
    }

    if (name === '标签') {
      container.appendChild(buildTagPreview());
      return;
    }

    if (name === '线') {
      const preview = buildLinePreview();
      container.appendChild(preview);
      return;
    }

    if (name === '双色线') {
      const preview = buildDuoPreview();
      container.appendChild(preview);
      return;
    }

    if (name === '线缆') {
      const preview = buildRopeFamilyPreview('cable');
      container.appendChild(preview);
      return;
    }

    if (name === '双绞线') {
      const preview = buildRopeFamilyPreview('twisted');
      container.appendChild(preview);
      return;
    }

    if (name === '彩带') {
      const preview = buildRopeFamilyPreview('tape');
      container.appendChild(preview);
      return;
    }

    if (name === '默认箭头') {
      container.appendChild(buildArrowPreview());
      return;
    }

    if (name === '便签选中效果' || name === '绳子选中效果' || name === '裸图钉选中效果') {
      container.appendChild(buildSelectionPreview(name));
      return;
    }

    if (name === '表格便签') {
      container.appendChild(
        buildLiveNote('table', 'table', (text) => {
          const scroll = document.createElement('div');
          scroll.className = 'note__table-scroll';
          const table = document.createElement('table');
          table.innerHTML =
            '<thead><tr><th>项目</th><th>数量</th></tr></thead><tbody><tr><td>咖啡豆</td><td>2</td></tr><tr><td>滤纸</td><td>1</td></tr></tbody>';
          scroll.appendChild(table);
          text.appendChild(scroll);
        }),
      );
      return;
    }

    if (name === '图片便签') {
      container.appendChild(
        buildLiveNote('photo', 'photo', (text) => {
          const frame = document.createElement('div');
          frame.className = 'note__photo-frame';
          const empty = document.createElement('div');
          empty.className = 'note__photo-empty';
          const plus = document.createElement('span');
          plus.className = 'note__photo-plus';
          plus.textContent = '+';
          empty.appendChild(plus);
          frame.appendChild(empty);
          text.appendChild(frame);
        }),
      );
      return;
    }

    container.appendChild(
      buildLiveNote('note', 'text', (text) => {
        text.appendChild(document.createTextNode('这是一张示例便签'));
      }),
    );
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const key of Object.keys(attrs ?? {})) {
      el.setAttribute(key, String(attrs[key]));
    }
    return el;
  }

  /** 预览用绳子：直接调共享渲染模块，和画板同一套绘制 */
  function previewRopeSettings(values) {
    return {
      braid: { curve: values.ropeCurve, sag: values.ropeSag, rough: values.braidRough ?? 0 },
      ribbon: { curve: values.ribbonCurve, sag: values.ribbonSag, gloss: values.ribbonGloss, twist: values.ribbonTwist },
      chain: { curve: values.chainCurve, sag: values.chainSag },
      cable: { curve: values.cableCurve, sag: values.cableSag, gloss: values.cableGloss },
      twisted: { curve: values.twistedCurve, sag: values.twistedSag, pitch: values.twistedPitch },
      tape: { curve: values.tapeCurve, sag: values.tapeSag, gloss: values.tapeGloss },
      line: { curve: values.lineCurve, sag: values.lineSag, dash: values.lineDash },
      duo: { curve: values.duoCurve, sag: values.duoSag, period: values.duoPeriod, slant: values.duoSlant },
    };
  }

  const PREVIEW_FROM = { x: 18, y: 28 };
  const PREVIEW_TO = { x: 202, y: 92 };

  /** 画一条预览绳子 */
  function drawPreviewRope(group, values, spec) {
    if (!window.NcNoteRender || !group) {
      return;
    }
    window.NcNoteRender.setRopeSettings(previewRopeSettings(values));
    group.replaceChildren(...window.NcNoteRender.ropeChildren(spec, PREVIEW_FROM, PREVIEW_TO));
  }

  /** 造一个绳子示意图容器；spec 由 specFor(values) 决定 */
  function buildRopePreview(className, specFor) {
    const svg = svgEl('svg', { class: `preview-${className}`, viewBox: '0 0 220 160' });
    const group = svgEl('g', {});
    svg.appendChild(group);
    registerPreview((values) => drawPreviewRope(group, values, specFor(values)));
    return svg;
  }

  function spec(style, color, accent, width, head, tail) {
    return { id: 'preview', style, color, accent, width, head: head ?? 'none', tail: tail ?? 'none' };
  }

  function buildBraidPreview() {
    return buildRopePreview('braid', () => spec('braid', '#b98b5e', '#7a5232', 11));
  }


  function buildRibbonPreview() {
    return buildRopePreview('ribbon', () => spec('ribbon', '#b98b5e', '#7a5232', 11));
  }


  function buildChainPreview() {
    return buildRopePreview('chain', () => spec('chain', '#b98b5e', '#7a5232', 11));
  }

  /** 预览里用到的更新函数，sync 时统一调用 */
  const previewUpdaters = [];

  function registerPreview(update) {
    previewUpdaters.push(update);
    return update;
  }

  /** 折线转 path */
  function previewPath(points) {
    return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join('');
  }

  /** 沿中心线求法线 */
  function previewNormals(center) {
    return center.map((point, index) => {
      const prev = center[Math.max(0, index - 1)];
      const next = center[Math.min(center.length - 1, index + 1)];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: -dy / len, y: dx / len };
    });
  }


  /** 面板里的便签预览：用共享外壳 + 画板 CSS，外观与画板一致 */
  function panelNoteStyle(prefix, values) {
    return {
      paper: String(values[`${prefix}Paper`] ?? 'note'),
      pin: String(values[`${prefix}Pin`] ?? 'pin'),
      pos: String(values[`${prefix}Pos`] ?? 'center'),
      shadow: String(values[`${prefix}Shadow`] ?? 'double'),
      rotate: String(values[`${prefix}Rotate`] ?? 'slight'),
      press: String(values[`${prefix}Press`] ?? 'on'),
      font: String(values[`${prefix}Font`] ?? 'board'),
    };
  }

  function buildLiveNote(prefix, kind, fill) {
    const stage = document.createElement('div');
    stage.className = 'preview-note-stage';
    stage.style.position = 'relative';
    stage.style.width = '170px';
    stage.style.height = '112px';

    registerPreview((values) => {
      for (const control of state.controls) {
        if (control.kind === 'range' && control.cssVar) {
          stage.style.setProperty(control.cssVar, `${values[control.key]}${control.unit}`);
        }
      }
      const note = {
        id: `preview-${prefix}`,
        x: 0,
        y: 0,
        w: 170,
        color: 'yellow',
        tint: '',
        text: '',
        kind,
      };
      const shell = window.NcNoteRender.buildNoteShell(note, {
        style: panelNoteStyle(prefix, values),
        kind,
        tilt: kind === 'table' ? 0 : -2.5,
        motionLevel: 'low',
      });
      shell.el.style.position = 'relative';
      shell.el.style.left = '0';
      shell.el.style.top = '0';
      fill(shell.text, values);
      stage.replaceChildren(shell.el);
    });

    return stage;
  }

  /** 待办便签：用共享外壳 + 勾选行 */
  function buildTodoPreview() {
    return buildLiveNote('todo', 'todo', (text) => {
      for (const [label, done] of [['买咖啡豆', true], ['修一下抽屉', false], ['给花浇水', false]]) {
        const row = document.createElement('div');
        row.className = 'preview-todo-row';
        const box = document.createElement('span');
        box.className = 'preview-todo-box' + (done ? ' is-done' : '');
        box.textContent = done ? '✓' : '';
        const name = document.createElement('span');
        name.textContent = label;
        if (done) {
          name.style.textDecoration = 'line-through';
          name.style.opacity = '0.55';
        }
        row.appendChild(box);
        row.appendChild(name);
        text.appendChild(row);
      }
    });
  }


  /** 注释便签：共享外壳 + 引文 */
  function buildAnnotationPreview() {
    return buildLiveNote('annotation', 'annotation', (text) => {
      text.style.fontStyle = 'italic';
      text.appendChild(document.createTextNode('“线索就在第三页的折角上。”'));
    });
  }


  /** 着色器便签：共享外壳 + 深色画面 */
  function buildShaderPreview() {
    return buildLiveNote('shader', 'shader', (text) => {
      const screen = document.createElement('div');
      screen.className = 'preview-shader-screen';
      const play = document.createElement('span');
      play.className = 'preview-shader-play';
      play.textContent = '▶';
      screen.appendChild(play);
      text.appendChild(screen);
    });
  }


  /** 动效：一张便签 + 几下晃动示意 */
  function buildMotionPreview() {
    const wrap = document.createElement('div');
    wrap.className = 'preview-motion';
    for (let index = 0; index < 3; index += 1) {
      const ghost = document.createElement('span');
      ghost.className = 'preview-motion-ghost';
      ghost.style.setProperty('--i', String(index));
      wrap.appendChild(ghost);
    }
    const note = document.createElement('div');
    note.className = 'preview-note preview-note--motion';
    wrap.appendChild(note);
    return wrap;
  }

  /** 标签：不要便签，只放一张大标签，长度/厚度/形状都跟着设置走 */
  function buildTagPreview() {
    const wrap = document.createElement('div');
    wrap.className = 'preview-tag-stage';
    const tag = document.createElement('div');
    tag.className = 'preview-tag-big';
    tag.textContent = '线索';
    wrap.appendChild(tag);

    registerPreview((values) => {
      const length = Math.max(40, Math.min(160, Number(values.tagLength) || 88));
      const thickness = Math.max(16, Math.min(36, Number(values.tagThickness) || 22));
      tag.style.width = `${length * 1.6}px`;
      tag.style.height = `${thickness * 1.8}px`;
      tag.style.fontSize = `${Math.round(thickness * 0.62)}px`;
      tag.className = `preview-tag-big preview-tag-big--${String(values.tagShape ?? 'round')}`;
    });

    return wrap;
  }

  function buildLinePreview() {
    return buildRopePreview('line', () => spec('dash', '#e0b25e', '#7a5232', 7));
  }

  function buildDuoPreview() {
    return buildRopePreview('duo', () => spec('duoLine', '#e0b25e', '#7a5232', 10));
  }

  function buildRopeFamilyPreview(kind) {
    const style = kind === 'cable' ? 'cable' : kind === 'twisted' ? 'twisted' : 'tape';
    const color = kind === 'tape' ? '#d9a441' : '#c0c6cf';
    const accent = kind === 'twisted' ? '#d24b4b' : '#3a4152';
    return buildRopePreview(style, () => spec(style, color, accent, 12));
  }


  function buildArrowPreview() {
    return buildRopePreview('arrow', (values) =>
      spec(
        String(values.arrowStyle ?? 'line'),
        String(values.arrowColor ?? '#d24b4b'),
        String(values.arrowAccent ?? '#4a8ad2'),
        Number(values.arrowWidth) || 8,
        String(values.arrowHead ?? 'triangleFill'),
        String(values.arrowTail ?? 'chevron'),
      ),
    );
  }

  /** 三种选中效果的示意：用同一个样品，样式通过 class 切换 */
  function buildSelectionPreview(name) {
    const target = name.includes('绳子') ? 'rope' : name.includes('图钉') ? 'pin' : 'note';

    if (target === 'note') {
      const wrap = document.createElement('div');
      wrap.className = 'preview-sel preview-sel--note';

      const note = document.createElement('div');
      note.className = 'preview-note preview-sel-note';
      wrap.appendChild(note);

      const svg = svgEl('svg', { class: 'preview-sel-art', viewBox: '0 0 200 120' });
      const group = svgEl('g', {});
      svg.appendChild(group);
      wrap.appendChild(svg);

      return wrap;
    }
    if (target === 'pin') {
      const pin = document.createElement('div');
      pin.className = 'preview-bare-pin preview-sel preview-sel--pin';
      return pin;
    }

    const svg = svgEl('svg', { class: 'preview-sel preview-sel--rope', viewBox: '0 0 220 96' });
    const group = svgEl('g', {});
    svg.appendChild(group);
    group.appendChild(
      svgEl('path', {
        d: previewPath(previewCenterline(45, 'catenary')),
        fill: 'none',
        stroke: '#c0c6cf',
        'stroke-width': 8,
        'stroke-linecap': 'round',
      }),
    );
    return svg;
  }

  /** 一个控件 = 一行「标签 + 控件」，不建里层网格 */
  function buildField(control) {
    const row = document.createElement('div');
    row.className = 'field';

    const label = document.createElement('label');
    label.className = 'field__label';
    label.htmlFor = `field-${control.key}`;
    label.textContent = control.title;
    row.appendChild(label);

    if (control.kind === 'select') {
      const select = /** @type {HTMLSelectElement} */ (document.createElement('select'));
      select.className = 'field__select';
      select.id = `field-${control.key}`;

      for (const option of control.options) {
        const item = document.createElement('option');
        item.value = option.value;
        item.textContent = option.label;
        if (option.hint) {
          item.title = option.hint;
        }
        select.appendChild(item);
      }

      select.addEventListener('change', () => {
      commit(control.key, select.value);
      // 选了抖动方式就抖一下上面的示意图，直观看看效果
      if (control.key === 'ropePhysics') {
        playRopeWobble(select.value);
      }
    });
      row.appendChild(select);
      refs.set(control.key, { control, input: select, valueEl: label });
      return row;
    }

    if (control.kind === 'range') {
      const wrap = document.createElement('div');
      wrap.className = 'range';

      const input = /** @type {HTMLInputElement} */ (document.createElement('input'));
      input.type = 'range';
      input.id = `field-${control.key}`;
      input.min = String(control.min);
      input.max = String(control.max);
      input.step = String(control.step);

      const valueEl = document.createElement('span');
      valueEl.className = 'range__value';

      // 拖动过程中只改本地预览，松手（change）才写配置
      input.addEventListener('input', () => {
        state.values[control.key] = Number(input.value);
        valueEl.textContent = `${input.value}${control.unit}`;
        if (control.cssVar) {
          applyNoteVars(state.values);
        }
      });

      input.addEventListener('change', () => commit(control.key, Number(input.value)));

      wrap.appendChild(input);
      wrap.appendChild(valueEl);
      row.appendChild(wrap);
      refs.set(control.key, { control, input, valueEl });
      return row;
    }

    // 颜色
    const wrap = document.createElement('div');
    wrap.className = 'color';

    const input = /** @type {HTMLInputElement} */ (document.createElement('input'));
    input.type = 'color';
    input.id = `field-${control.key}`;

    const valueEl = document.createElement('span');
    valueEl.className = 'color__value';

    input.addEventListener('input', () => {
      valueEl.textContent = input.value;
    });
    input.addEventListener('change', () => commit(control.key, input.value));

    wrap.appendChild(input);
    wrap.appendChild(valueEl);
    row.appendChild(wrap);
    refs.set(control.key, { control, input, valueEl });
    return row;
  }

  function commit(key, value) {
    vscode.postMessage({ type: 'set', key, value });
  }

  // ---------- 同步 ----------



  function applyBackgroundPreview() {
    if (!backgroundPreview || !state.background) {
      return;
    }
    const background = state.background;
    const cell = background.gridCell ?? 32;
    const texture = background.textureSize ?? 16;

    backgroundPreview.style.backgroundColor = background.color;
    backgroundPreview.style.backgroundImage = background.image;
    backgroundPreview.style.backgroundSize = `${cell}px ${cell}px, ${texture}px ${texture}px`;
    backgroundPreview.style.backgroundPosition = '0 0, 0 0';
  }

  function applyTitlePreview() {
    if (!titlePreview || !state.title) {
      return;
    }
    const title = state.title;

    titlePreview.className =
      'preview-title' +
      ` preview-title--align-${title.align}` +
      ` preview-title--border-${title.border}` +
      ` preview-title--mat-${title.material}` +
      (title.collapsed ? ' preview-title--collapsed' : '');
    titlePreview.style.setProperty('--title-width', `${title.width}px`);
    titlePreview.style.setProperty('--title-size', `${title.size}px`);
    titlePreview.style.setProperty('--title-border', title.color);
    titlePreview.style.setProperty('--title-alpha', String(title.opacity));

    const bars = ['top', 'bottom', 'left', 'right'].map((edge) => {
      const bar = document.createElement('span');
      bar.className = `preview-title__bar preview-title__bar--${edge}`;
      return bar;
    });

    const text = document.createElement('span');
    text.className = 'preview-title__text';
    text.textContent = '页面标题';

    titlePreview.replaceChildren(...bars, text);
  }

  function summarize(values) {
    return state.controls.map((control) => {
      if (control.kind === 'select') {
        const current = control.options.find((option) => option.value === values[control.key]);
        return current ? current.label : String(values[control.key]);
      }
      if (control.kind === 'range') {
        return `${values[control.key]}${control.unit}`;
      }
      return String(values[control.key]);
    });
  }

  function applyBarePinPreview(values) {
    if (!barePinPreview) {
      return;
    }
    const style = values.barePinStyle === 'thumbtack' ? 'thumbtack' : 'round';
    barePinPreview.className = `preview-bare-pin preview-bare-pin--${style}`;
  }

  let wobbleTimer = null;

  /** 切换抖动方式时，让上面的示意图抖一下 */
  function playRopeWobble(mode) {
    if (!ropePreview || mode === 'none') {
      return;
    }

    ropePreview.classList.remove('is-wobbling-spring', 'is-wobbling-chain');
    // 强制回流一次，动画才能从头重播
    void ropePreview.offsetWidth;
    ropePreview.classList.add(mode === 'chain' ? 'is-wobbling-chain' : 'is-wobbling-spring');

    if (wobbleTimer) {
      clearTimeout(wobbleTimer);
    }
    wobbleTimer = setTimeout(() => {
      wobbleTimer = null;
      ropePreview.classList.remove('is-wobbling-spring', 'is-wobbling-chain');
    }, 900);
  }

  /** 预览用的中心线：一条带下垂的水平线 */
  function previewCenterline(sagPercent, curve) {
    const x0 = 18;
    const x1 = 202;
    const y = 46;
    const sag = (Math.max(0, Math.min(100, Number(sagPercent) || 0)) / 100) * 26;
    const points = [];

    for (let i = 0; i <= 24; i += 1) {
      const s = i / 24;
      const f =
        curve === 'parabola'
          ? 4 * s * (1 - s)
          : (Math.cosh(4.5 * (s - 0.5)) - Math.cosh(2.25)) / (1 - Math.cosh(2.25));
      points.push({ x: x0 + (x1 - x0) * s, y: y + sag * f });
    }

    return points;
  }

  function applyRopePreview(values) {
    if (!ropePreviewGroup) {
      return;
    }
    drawPreviewRope(
      ropePreviewGroup,
      values,
      spec(
        String(values.ropeStyle ?? 'braid'),
        String(values.ropeColor ?? '#b98b5e'),
        String(values.ropeAccent ?? '#7a5232'),
        Math.max(6, Math.min(22, (Number(values.ropeWidth) || 5) * 1.9)),
      ),
    );
  }








  /** 面板里 sketch / flow / focus 直接用画板的覆盖层，保证和画板一模一样 */
  function updateNoteSelectionOverlay(wrap, style) {
    const existing = wrap.querySelector('.preview-sel-overlay');
    const needed = style === 'sketch' || style === 'flow' || style === 'focus';
    if (!needed) {
      existing?.remove?.();
      return;
    }
    if (existing && existing.dataset.style === style) {
      return;
    }
    existing?.remove?.();

    const layer = document.createElement('div');
    layer.className = 'preview-sel-overlay';
    layer.dataset.style = style;
    const width = 176;
    const height = 96;

    // 这一层正好等于样品便签的盒子；覆盖层自己带 -12/-26 的留白（相对便签左上角）
    layer.style.position = 'absolute';
    layer.style.left = '50%';
    layer.style.top = '50%';
    layer.style.width = `${width}px`;
    layer.style.height = `${height}px`;
    layer.style.transform = 'translate(-50%, -50%)';
    layer.style.pointerEvents = 'none';

    const kit = window.NcNoteRender;
    const overlay =
      style === 'sketch'
        ? kit.buildSketchOverlay(width, height, 'preview-note')
        : style === 'flow'
          ? kit.buildFlowOverlay(width, height)
          : kit.buildFocusOverlay(width, height);
    layer.appendChild(overlay);
    wrap.appendChild(layer);
  }

  /** 便签选中效果：按样式画一组 SVG 图元 */
  function renderNoteSelArt(style, color, strokeWidth, offset) {
    // sketch / flow / focus 用画板的覆盖层（见 updateNoteSelectionOverlay）
    if (style === 'sketch' || style === 'flow' || style === 'focus') {
      return [];
    }
    const w = 176;
    const h = 96;
    const x = 12;
    const y = 12;
    const nodes = [];
    const pad = Math.max(0, Math.min(16, offset));

    const rect = (extra) =>
      svgEl('rect', {
        x: String(x - pad),
        y: String(y - pad),
        width: String(w + pad * 2),
        height: String(h + pad * 2),
        rx: '5',
        fill: 'none',
        stroke: color,
        'stroke-width': String(strokeWidth),
        ...extra,
      });

    if (style === 'ring' || style === 'pulse') {
      nodes.push(rect({ class: style === 'pulse' ? 'sel-art-pulse' : 'sel-art-ring' }));
    } else if (style === 'dash') {
      nodes.push(rect({ 'stroke-dasharray': `${strokeWidth * 3} ${strokeWidth * 2.4}`, 'stroke-linecap': 'butt' }));
    } else if (style === 'march') {
      nodes.push(
        rect({
          class: 'sel-art-march',
          'stroke-dasharray': `${strokeWidth * 3} ${strokeWidth * 3}`,
          'stroke-linecap': 'butt',
        }),
      );
    } else if (style === 'flow') {
      nodes.push(
        rect({
          class: 'sel-art-flow',
          pathLength: '100',
          'stroke-dasharray': '16 100',
          'stroke-dashoffset': '116',
          'stroke-linecap': 'round',
        }),
      );
    } else if (style === 'scan') {
      nodes.push(rect({ 'stroke-width': String(strokeWidth * 0.8), opacity: '0.55' }));
      nodes.push(
        svgEl('rect', {
          class: 'sel-art-scan',
          x: String(x),
          y: String(y),
          width: String(w * 0.35),
          height: String(h),
          fill: color,
          opacity: '0.35',
        }),
      );
    } else if (style === 'brackets') {
      const len = 16;
      const corners = [
        [x - pad, y - pad, 1, 1],
        [x + w + pad, y - pad, -1, 1],
        [x - pad, y + h + pad, 1, -1],
        [x + w + pad, y + h + pad, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        nodes.push(
          svgEl('path', {
            d: `M${cx + dx * len} ${cy}H${cx}V${cy + dy * len}`,
            fill: 'none',
            stroke: color,
            'stroke-width': String(strokeWidth),
            'stroke-linecap': 'square',
          }),
        );
      }
    } else if (style === 'focus') {
      const count = 10;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rx = w / 2 + 12 + pad;
      const ry = h / 2 + 12 + pad;
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(angle) * rx;
        const py = cy + Math.sin(angle) * ry;
        const heading = ((angle + Math.PI) * 180) / Math.PI;
        const size = 6 + (index % 3) * 2;
        nodes.push(
          svgEl('g', {
            transform: `translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${heading.toFixed(1)})`,
            class: 'sel-art-arrow',
          }),
        );
        nodes[nodes.length - 1].appendChild(
          svgEl('path', {
            d: `M${(-size * 0.6).toFixed(1)} ${(-size * 0.55).toFixed(1)}L${(size * 0.6).toFixed(1)} 0L${(-size * 0.6).toFixed(1)} ${(size * 0.55).toFixed(1)}`,
            fill: 'none',
            stroke: color,
            'stroke-width': String(strokeWidth),
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          }),
        );
      }
    } else {
      // sketch：一圈歪歪扭扭的手绘线
      const points = [];
      const steps = 40;
      for (let index = 0; index <= steps; index += 1) {
        const t = index / steps;
        const angle = t * Math.PI * 2 - Math.PI / 2;
        const wobble = 1 + Math.sin(t * Math.PI * 6) * 0.035;
        points.push({
          x: cx_(x, w, angle, pad, wobble),
          y: cy_(y, h, angle, pad, wobble),
        });
      }
      nodes.push(
        svgEl('path', {
          class: 'sel-art-sketch',
          d: previewPath(points),
          fill: 'none',
          stroke: color,
          'stroke-width': String(strokeWidth),
          'stroke-linecap': 'round',
          pathLength: '100',
          'stroke-dasharray': '100',
          'stroke-dashoffset': '100',
        }),
      );
    }

    return nodes;
  }

  function cx_(x, w, angle, pad, wobble) {
    return x + w / 2 + Math.cos(angle) * (w / 2 + 6 + pad) * wobble;
  }

  function cy_(y, h, angle, pad, wobble) {
    return y + h / 2 + Math.sin(angle) * (h / 2 + 6 + pad) * wobble;
  }

  /** 选中效果预览：便签重画 SVG，绳子/图钉换样式 class */
  function applySelectionPreviews(values) {
    const styles = ['ring', 'dash', 'brackets', 'pulse', 'march', 'sketch', 'scan', 'flow', 'focus'];

    const noteWrap = document.querySelector('.preview-sel--note');
    if (noteWrap) {
      noteWrap.style.setProperty('--note-sel', String(values.noteSelectionColor ?? '#ffd666'));
      noteWrap.style.setProperty('--note-sel-width', `${Number(values.noteSelectionWidth) || 2}px`);
      noteWrap.style.setProperty('--note-sel-offset', `${Number(values.noteSelectionOffset) || 0}px`);
      updateNoteSelectionOverlay(noteWrap, String(values.noteSelectionStyle ?? 'ring'));
      const group = noteWrap.querySelector('.preview-sel-art')?.children?.[0];
      if (group) {
        const nodes = renderNoteSelArt(
          String(values.noteSelectionStyle ?? 'ring'),
          String(values.noteSelectionColor ?? '#ffd666'),
          Number(values.noteSelectionWidth) || 2,
          Number(values.noteSelectionOffset) || 0,
        );
        group.replaceChildren(...nodes);
      }
    }

    const targets = [
      ['preview-sel--rope', values.ropeSelectionStyle, values.ropeSelectionColor, values.ropeSelectionWidth, values.ropeSelectionOffset],
      ['preview-sel--pin', values.pinSelectionStyle, values.pinSelectionColor, values.pinSelectionWidth, values.pinSelectionOffset],
    ];
    for (const [base, style, color, width, offset] of targets) {
      const el = document.querySelector('.' + base);
      if (!el) continue;
      for (const value of styles) el.classList.remove('sel-preview--' + value);
      el.classList.add('sel-preview--' + String(style ?? 'ring'));
      el.style.setProperty('--sel-color', String(color ?? '#ffd666'));
      el.style.setProperty('--sel-width', `${Number(width) || 2}px`);
      el.style.setProperty('--sel-offset', `${Number(offset) || 0}px`);
    }
  }

  function sync() {
    for (const update of previewUpdaters) {
      update(state.values);
    }
    applySelectionPreviews(state.values);
    applyBackgroundPreview();
    applyTitlePreview();
    applyBarePinPreview(state.values);
    applyRopePreview(state.values);

    for (const { control, input, valueEl } of refs.values()) {
      const value = state.values[control.key];
      /** @type {HTMLInputElement|HTMLSelectElement} */ (input).value = String(value);

      if (control.kind === 'select') {
        continue;
      }
      valueEl.textContent = control.kind === 'range' ? `${value}${control.unit}` : String(value);
    }

    summaryEl.textContent = `当前：${summarize(state.values).join(' · ')}（已保存到用户设置）`;
  }

  window.addEventListener('message', (event) => {
    const payload = event.data;
    if (!payload || payload.type !== 'state') {
      return;
    }
    state = payload;
    if (!built) {
      buildControls();
    }
    sync();
  });

  vscode.postMessage({ type: 'ready' });
})();
