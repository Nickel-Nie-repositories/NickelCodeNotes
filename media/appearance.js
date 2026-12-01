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
  let ropePreviewLine = null;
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
      const rope = document.createElement('div');
      rope.className = 'preview-rope preview-rope--braid';
      const line = document.createElement('span');
      line.className = 'preview-rope__line';
      rope.appendChild(line);
      container.appendChild(rope);
      ropePreview = rope;
      ropePreviewLine = line;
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

    const body = svgEl('path', { fill: '#b98b5e', stroke: '#b98b5e', 'stroke-width': '1', 'stroke-linejoin': 'round' });
    const edgeLeft = svgEl('path', { fill: 'none', stroke: '#7a5232', 'stroke-width': '2.6', 'stroke-linecap': 'round' });
    const edgeRight = svgEl('path', { fill: 'none', stroke: '#7a5232', 'stroke-width': '2.6', 'stroke-linecap': 'round' });
    const glint = svgEl('path', { fill: 'none', stroke: '#ffffff', 'stroke-width': '2.2', 'stroke-linecap': 'round' });

    svg.appendChild(body);
    svg.appendChild(edgeLeft);
    svg.appendChild(edgeRight);
    svg.appendChild(glint);

    ribbonPreview = { body, edgeLeft, edgeRight, glint };
    return svg;
  }

  /** 和画板同一套扭转几何：中心线 → 两条边缘 → 高光 */
  function ribbonPreviewPaths(sagPercent, curve) {
    const x0 = 16;
    const x1 = 204;
    const y = 40;
    const width = 13;
    const sag = (Math.max(0, Math.min(100, Number(sagPercent) || 0)) / 100) * 30;

    const center = [];
    for (let i = 0; i <= 24; i += 1) {
      const s = i / 24;
      const f =
        curve === 'parabola'
          ? 4 * s * (1 - s)
          : (Math.cosh(4.5 * (s - 0.5)) - Math.cosh(2.25)) / (1 - Math.cosh(2.25));
      center.push({ x: x0 + (x1 - x0) * s, y: y + sag * f });
    }

    const turns = 2;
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
      const phase = s * Math.PI * 2 * turns;
      const half = (width / 2) * (0.72 + 0.28 * Math.cos(phase));

      left.push({ x: center[i].x + nx * half, y: center[i].y + ny * half });
      right.push({ x: center[i].x - nx * half, y: center[i].y - ny * half });

      const offset = half * 0.55 * Math.cos(phase);
      glint.push({ x: center[i].x + nx * offset, y: center[i].y + ny * offset });
    }

    const toPath = (points) =>
      points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');

    const body = `${toPath(left)}${toPath(right.slice().reverse()).replace(/^M/, 'L')}Z`;
    return { body, left: toPath(left), right: toPath(right), glint: toPath(glint) };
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
    if (!ropePreviewLine || mode === 'none') {
      return;
    }

    ropePreviewLine.classList.remove('is-wobbling-spring', 'is-wobbling-chain');
    // 强制回流一次，动画才能从头重播
    void ropePreviewLine.offsetWidth;
    ropePreviewLine.classList.add(mode === 'chain' ? 'is-wobbling-chain' : 'is-wobbling-spring');

    if (wobbleTimer) {
      clearTimeout(wobbleTimer);
    }
    wobbleTimer = setTimeout(() => {
      wobbleTimer = null;
      ropePreviewLine.classList.remove('is-wobbling-spring', 'is-wobbling-chain');
    }, 900);
  }

  function applyRopePreview(values) {
    if (!ropePreview) {
      return;
    }
    const style = ['braid', 'ribbon', 'chain'].includes(values.ropeStyle) ? values.ropeStyle : 'braid';
    ropePreview.className = `preview-rope preview-rope--${style}`;
    ropePreview.style.setProperty('--rope-color', String(values.ropeColor));
    ropePreview.style.setProperty('--rope-accent', String(values.ropeAccent));
    ropePreview.style.setProperty('--rope-width', `${values.ropeWidth}px`);
  }

  function applyRibbonPreview(values) {
    if (!ribbonPreview) {
      return;
    }

    const paths = ribbonPreviewPaths(values.ribbonSag, values.ribbonCurve);
    ribbonPreview.body.setAttribute('d', paths.body);
    ribbonPreview.edgeLeft.setAttribute('d', paths.left);
    ribbonPreview.edgeRight.setAttribute('d', paths.right);
    ribbonPreview.glint.setAttribute('d', paths.glint);

    const color = String(values.ropeColor ?? '#b98b5e');
    const accent = String(values.ropeAccent ?? '#7a5232');
    ribbonPreview.body.setAttribute('fill', color);
    ribbonPreview.body.setAttribute('stroke', color);
    ribbonPreview.edgeLeft.setAttribute('stroke', accent);
    ribbonPreview.edgeRight.setAttribute('stroke', accent);

    const gloss = Math.max(0, Math.min(100, Number(values.ribbonGloss) || 0)) / 100;
    ribbonPreview.glint.setAttribute('opacity', String(Math.round(gloss * 55) / 100));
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
