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
  let notePreview = null;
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
      const svg = svgEl('svg', { class: 'preview-rope', viewBox: '0 0 220 96' });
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

    if (name === '表格便签') {
      const note = document.createElement('div');
      note.className = 'preview-note preview-note--kind';
      const table = document.createElement('div');
      table.className = 'preview-mini-table';
      table.textContent = '项目 | 数量';
      note.appendChild(table);
      container.appendChild(note);
      return;
    }

    if (name === '图片便签') {
      const note = document.createElement('div');
      note.className = 'preview-note preview-note--kind';
      const frame = document.createElement('div');
      frame.className = 'preview-mini-photo';
      frame.textContent = '+';
      note.appendChild(frame);
      container.appendChild(note);
      return;
    }

    const note = document.createElement('div');
    note.className = 'preview-note';
    const grip = document.createElement('span');
    grip.className = 'preview-note__grip';
    note.appendChild(grip);
    note.appendChild(document.createTextNode('这是一张示例便签'));
    container.appendChild(note);
    notePreview = note;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const key of Object.keys(attrs ?? {})) {
      el.setAttribute(key, String(attrs[key]));
    }
    return el;
  }

  /** 编织麻绳示意图：一条垂下来的双色绳，毛糙度用同样的 feTurbulence 位移 */
  function buildBraidPreview() {
    const svg = svgEl('svg', { class: 'preview-braid', viewBox: '0 0 220 96' });

    const defs = svgEl('defs', {});
    const filter = svgEl('filter', {
      id: 'preview-braid-rough',
      x: '-20%',
      y: '-20%',
      width: '140%',
      height: '140%',
    });
    filter.appendChild(
      svgEl('feTurbulence', {
        type: 'fractalNoise',
        baseFrequency: '0.9',
        numOctaves: '2',
        seed: '7',
        result: 'noise',
      }),
    );
    const displacement = svgEl('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'noise',
      scale: '0',
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    });
    filter.appendChild(displacement);
    defs.appendChild(filter);
    svg.appendChild(defs);

    const group = svgEl('g', {});
    const primary = svgEl('path', {
      fill: 'none',
      stroke: '#b98b5e',
      'stroke-width': '9',
      'stroke-linecap': 'round',
    });
    const accent = svgEl('path', {
      fill: 'none',
      stroke: '#7a5232',
      'stroke-width': '4',
      'stroke-linecap': 'round',
      'stroke-dasharray': '7 6',
    });
    group.appendChild(primary);
    group.appendChild(accent);
    svg.appendChild(group);

    braidPreview = { group, primary, accent, displacement };
    return svg;
  }

  /** 预览用的下垂路径：和画板里同一套归一化形状 */
  function braidPreviewPath(sagPercent, curve) {
    const x0 = 16;
    const x1 = 204;
    const y = 34;
    const sag = (Math.max(0, Math.min(100, Number(sagPercent) || 0)) / 100) * 32;
    const parts = [];

    for (let i = 0; i <= 24; i += 1) {
      const s = i / 24;
      const f =
        curve === 'parabola'
          ? 4 * s * (1 - s)
          : (Math.cosh(4.5 * (s - 0.5)) - Math.cosh(2.25)) / (1 - Math.cosh(2.25));
      parts.push(`${i === 0 ? 'M' : 'L'}${(x0 + (x1 - x0) * s).toFixed(1)} ${(y + sag * f).toFixed(1)}`);
    }

    return parts.join('');
  }

  /** 条带示意图：薄带 + 两侧窄边 + 会摆动的高光 */
  function buildRibbonPreview() {
    const svg = svgEl('svg', { class: 'preview-ribbon', viewBox: '0 0 220 96' });
    const group = svgEl('g', {});
    svg.appendChild(group);
    ribbonPreview = { group };
    return svg;
  }

  /** 两个颜色按比例混合（条带的明暗分段用） */
  function mixPreviewColor(color, target, amount) {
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

  /** 锁链示意图：一串交替主辅色的椭圆环 */
  function buildChainPreview() {
    const svg = svgEl('svg', { class: 'preview-chain', viewBox: '0 0 220 96' });
    const group = svgEl('g', {});
    svg.appendChild(group);
    chainPreview = { group };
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

  /** 便签示意图的 class：只取「便签」小节的枚举 */
  function applyNotePreview(values) {
    if (!notePreview) {
      return;
    }
    const parts = state.controls
      .filter((control) => control.kind === 'select' && control.section === '便签')
      .map((control) => `preview-note--${control.prefix}-${values[control.key]}`);
    notePreview.className = ['preview-note', ...parts].join(' ');
  }

  function applyNoteVars(values) {
    if (!notePreview) {
      return;
    }
    for (const control of state.controls) {
      if (control.kind === 'range' && control.cssVar) {
        notePreview.style.setProperty(control.cssVar, `${values[control.key]}${control.unit}`);
      }
    }
  }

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

  /** 默认绳子示意图：按当前样式画成真正绳子的样子 */
  function applyRopePreview(values) {
    if (!ropePreviewGroup) {
      return;
    }

    const style = ['braid', 'ribbon', 'chain'].includes(values.ropeStyle) ? values.ropeStyle : 'braid';
    const width = Math.max(6, Math.min(22, (Number(values.ropeWidth) || 5) * 1.9));
    const color = String(values.ropeColor ?? '#b98b5e');
    const accent = String(values.ropeAccent ?? '#7a5232');

    const sagPercent =
      style === 'ribbon' ? values.ribbonSag : style === 'chain' ? values.chainSag : values.ropeSag;
    const curve =
      style === 'ribbon' ? values.ribbonCurve : style === 'chain' ? values.chainCurve : values.ropeCurve;

    const center = previewCenterline(sagPercent, curve);
    const gloss = Math.max(0, Math.min(100, Number(values.ribbonGloss) || 0)) / 100;
    const twist = Math.max(0, Math.min(100, Number(values.ribbonTwist) || 0)) / 100;

    let nodes;
    if (style === 'chain') {
      nodes = previewChainNodes(center, width, color, accent);
    } else if (style === 'ribbon') {
      nodes = previewRibbonNodes(center, width, color, accent, gloss, twist);
    } else {
      nodes = previewBraidNodes(center, width, color, accent);
    }

    ropePreviewGroup.replaceChildren(...nodes);
  }

  /** 麻绳：之字形折线，奇偶段交替主色 / 辅色 */
  function previewBraidNodes(center, width, color, accent) {
    const amp = width * 0.15;
    const step = Math.max(4, width * 1.3);
    const verts = [{ x: center[0].x, y: center[0].y }];
    let total = 0;
    let nextAt = step;
    let sign = 1;

    for (let i = 1; i < center.length; i += 1) {
      const a = center[i - 1];
      const b = center[i];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 1e-6) {
        continue;
      }
      const tx = (b.x - a.x) / segLen;
      const ty = (b.y - a.y) / segLen;
      while (nextAt <= total + segLen) {
        const d = nextAt - total;
        verts.push({ x: a.x + tx * d - ty * amp * sign, y: a.y + ty * d + tx * amp * sign });
        sign = -sign;
        nextAt += step;
      }
      total += segLen;
    }
    verts.push({ x: center[center.length - 1].x, y: center[center.length - 1].y });

    const even = [];
    const odd = [];
    for (let i = 0; i < verts.length - 1; i += 1) {
      const seg = `M${verts[i].x.toFixed(1)} ${verts[i].y.toFixed(1)}L${verts[i + 1].x.toFixed(1)} ${verts[i + 1].y.toFixed(1)}`;
      (i % 2 === 0 ? even : odd).push(seg);
    }

    const strokeWidth = Math.max(2, width * 0.8);
    return [
      svgEl('path', {
        d: odd.join(''),
        fill: 'none',
        stroke: accent,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
      svgEl('path', {
        d: even.join(''),
        fill: 'none',
        stroke: color,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    ];
  }

  /** 条带：薄带 + 两侧窄边 + 高光 */
  function previewRibbonNodes(center, width, color, accent, gloss, twist) {
    const paths = ribbonPreviewPathsFrom(center, width, twist);
    const edgeWidth = Math.max(1.5, width * 0.2);

    // 带身分段上色：亮段向白提、暗段压黑，读起来才是扭转
    const nodes = paths.segments.map((segment) => {
      const fill =
        segment.shade >= 0.5
          ? mixPreviewColor(color, '#ffffff', segment.strength * 0.275)
          : mixPreviewColor(color, '#000000', segment.strength * 0.3);
      return svgEl('path', { d: segment.d, fill, stroke: fill, 'stroke-width': '0.6' });
    });

    nodes.push(
      svgEl('path', {
        d: paths.left,
        fill: 'none',
        stroke: accent,
        'stroke-width': edgeWidth,
        'stroke-linecap': 'round',
      }),
      svgEl('path', {
        d: paths.right,
        fill: 'none',
        stroke: accent,
        'stroke-width': edgeWidth,
        'stroke-linecap': 'round',
      }),
    );

    if (gloss > 0) {
      nodes.push(
        svgEl('path', {
          d: paths.glint,
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': Math.max(1, width * 0.16),
          'stroke-linecap': 'round',
          opacity: String(Math.round(gloss * 55) / 100),
        }),
      );
    }

    return nodes;
  }

  /** 锁链：沿中心线排布的椭圆环，主辅色交替 */
  function previewChainNodes(center, width, color, accent) {
    const linkLength = Math.max(8, width * 2.2);
    const step = Math.max(5, linkLength * 0.62);
    const total = center.length - 1;
    const count = Math.max(2, Math.round((196 / step)));
    const nodes = [];

    for (let i = 0; i <= count; i += 1) {
      const t = i / count;
      const scaled = t * total;
      const index = Math.min(center.length - 2, Math.floor(scaled));
      const frac = scaled - index;
      const a = center[index];
      const b = center[index + 1];
      const cx = a.x + (b.x - a.x) * frac;
      const cy = a.y + (b.y - a.y) * frac;
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const even = i % 2 === 0;

      nodes.push(
        svgEl('ellipse', {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          rx: ((linkLength / 2) * (even ? 1 : 0.8)).toFixed(1),
          ry: (width / 2).toFixed(1),
          fill: 'none',
          stroke: even ? color : accent,
          'stroke-width': Math.max(2, width * 0.3),
          transform: `rotate(${angle.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})`,
        }),
      );
    }

    return nodes;
  }

  /** 给定中心线，算出条带的带身分段 / 两侧边缘 / 高光路径 */
  function ribbonPreviewPathsFrom(center, width, twist) {
    const drop = 0.6 * twist;
    const left = [];
    const right = [];
    const glint = [];

    for (let i = 0; i < center.length; i += 1) {
      const prev = center[Math.max(0, i - 1)];
      const next = center[Math.min(center.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;

      const s = i / (center.length - 1);
      const phase = s * Math.PI * 2 * 2;
      const half = (width / 2) * (1 - drop + drop * Math.cos(phase));

      left.push({ x: center[i].x + nx * half, y: center[i].y + ny * half });
      right.push({ x: center[i].x - nx * half, y: center[i].y - ny * half });

      const offset = half * 0.55 * Math.cos(phase) * twist;
      glint.push({ x: center[i].x + nx * offset, y: center[i].y + ny * offset });
    }

    const toPath = (points) =>
      points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');

    // 带身按扭转相位分段，每段一个亮度（和画板一致）
    const segments = [];
    const span = Math.max(1, Math.floor((center.length - 1) / 10));
    for (let start = 0; start < center.length - 1; start += span) {
      const end = Math.min(center.length - 1, start + span);
      const mid = (start + end) / 2 / (center.length - 1);
      const shade = 0.5 + 0.5 * Math.cos(mid * Math.PI * 2 * 2);
      segments.push({
        shade,
        strength: Math.abs(shade - 0.5) * 2 * twist,
        d:
          `M${left[start].x.toFixed(1)} ${left[start].y.toFixed(1)}` +
          `L${left[end].x.toFixed(1)} ${left[end].y.toFixed(1)}` +
          `L${right[end].x.toFixed(1)} ${right[end].y.toFixed(1)}` +
          `L${right[start].x.toFixed(1)} ${right[start].y.toFixed(1)}Z`,
      });
    }

    return { segments, left: toPath(left), right: toPath(right), glint: toPath(glint) };
  }

  function applyRibbonPreview(values) {
    if (!ribbonPreview) {
      return;
    }

    const color = String(values.ropeColor ?? '#b98b5e');
    const accent = String(values.ropeAccent ?? '#7a5232');
    const gloss = Math.max(0, Math.min(100, Number(values.ribbonGloss) || 0)) / 100;
    const twist = Math.max(0, Math.min(100, Number(values.ribbonTwist) || 0)) / 100;

    const center = previewCenterline(values.ribbonSag, values.ribbonCurve);
    const nodes = previewRibbonNodes(center, 13, color, accent, gloss, twist);
    ribbonPreview.group.replaceChildren(...nodes);
  }

  function applyBraidPreview(values) {
    if (!braidPreview) {
      return;
    }

    const d = braidPreviewPath(values.ropeSag, values.ropeCurve);
    braidPreview.primary.setAttribute('d', d);
    braidPreview.accent.setAttribute('d', d);
    braidPreview.primary.setAttribute('stroke', String(values.ropeColor ?? '#b98b5e'));
    braidPreview.accent.setAttribute('stroke', String(values.ropeAccent ?? '#7a5232'));

    const rough = Math.max(0, Math.min(100, Number(values.ropeRough) || 0));
    if (rough > 0) {
      braidPreview.displacement.setAttribute('scale', String(Math.round(rough * 0.05 * 10) / 10));
      braidPreview.group.setAttribute('filter', 'url(#preview-braid-rough)');
    } else {
      braidPreview.group.setAttribute('filter', 'none');
    }
  }

  function applyChainPreview(values) {
    if (!chainPreview) {
      return;
    }

    const x0 = 18;
    const x1 = 202;
    const y = 44;
    const sag = (Math.max(0, Math.min(100, Number(values.chainSag) || 0)) / 100) * 26;
    const curve = values.chainCurve;

    const center = [];
    for (let i = 0; i <= 20; i += 1) {
      const s = i / 20;
      const f =
        curve === 'parabola'
          ? 4 * s * (1 - s)
          : (Math.cosh(4.5 * (s - 0.5)) - Math.cosh(2.25)) / (1 - Math.cosh(2.25));
      center.push({ x: x0 + (x1 - x0) * s, y: y + sag * f });
    }

    const linkLength = 24;
    const step = 15;
    const links = Math.floor((x1 - x0) / step);

    const nodes = [];
    for (let i = 0; i <= links; i += 1) {
      const s = i / links;
      const t = s * (center.length - 1);
      const index = Math.min(center.length - 2, Math.floor(t));
      const frac = t - index;
      const a = center[index];
      const b = center[index + 1];
      const cx = a.x + (b.x - a.x) * frac;
      const cy = a.y + (b.y - a.y) * frac;
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const even = i % 2 === 0;

      nodes.push(
        svgEl('ellipse', {
          cx,
          cy,
          rx: (linkLength / 2) * (even ? 1 : 0.8),
          ry: 8,
          fill: 'none',
          stroke: even ? String(values.ropeColor ?? '#b98b5e') : String(values.ropeAccent ?? '#7a5232'),
          'stroke-width': 4.5,
          transform: `rotate(${angle} ${cx} ${cy})`,
        }),
      );
    }

    chainPreview.group.replaceChildren(...nodes);
  }

  function sync() {
    applyNotePreview(state.values);
    applyNoteVars(state.values);
    applyBackgroundPreview();
    applyTitlePreview();
    applyBarePinPreview(state.values);
    applyRopePreview(state.values);
    applyBraidPreview(state.values);
    applyRibbonPreview(state.values);
    applyChainPreview(state.values);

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
