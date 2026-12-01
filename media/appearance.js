// @ts-check
/**
 * 外观面板页面。
 *
 * 页面不认识「图钉」「背景」这些概念——它只按扩展侧发来的 controls 渲染：
 *   kind: 'select' → 下拉框，值变成 class
 *   kind: 'range'  → 滑块，值变成 CSS 变量
 *   kind: 'color'  → 取色器，值变成底色
 * 上方的预览框同时展示便签和背景。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  const frameEl = /** @type {HTMLElement} */ (document.getElementById('preview'));
  const previewEl = /** @type {HTMLElement} */ (document.getElementById('preview-note'));
  const fieldsEl = /** @type {HTMLElement} */ (document.getElementById('fields'));
  const summaryEl = /** @type {HTMLElement} */ (document.getElementById('summary'));

  /** @type {{ controls: Array<any>, values: Record<string, string|number>, background: {color:string,image:string,gridCell:number,textureSize:number}, title: any } | null} */
  let state = null;
  let built = false;
  /** @type {Map<string, {control: any, input: HTMLInputElement|HTMLSelectElement, valueEl: HTMLElement}>} */
  const refs = new Map();

  /** 只建一次：以后刷新只改值，避免每次重建丢失焦点 */
  function buildControls() {
    let section = '';

    for (const control of state.controls) {
      if (control.section !== section) {
        section = control.section;
        const heading = document.createElement('h2');
        heading.className = 'section';
        heading.textContent = section;
        fieldsEl.appendChild(heading);
      }

      const label = document.createElement('label');
      label.htmlFor = `field-${control.key}`;
      label.textContent = control.title;

      if (control.kind === 'select') {
        const select = /** @type {HTMLSelectElement} */ (document.createElement('select'));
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

        select.addEventListener('change', () => commit(control.key, select.value));

        fieldsEl.appendChild(label);
        fieldsEl.appendChild(select);
        refs.set(control.key, { control, input: select, valueEl: label });
        continue;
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
            applyVars(state.values);
          }
        });

        input.addEventListener('change', () => commit(control.key, Number(input.value)));

        wrap.appendChild(input);
        wrap.appendChild(valueEl);
        fieldsEl.appendChild(label);
        fieldsEl.appendChild(wrap);
        refs.set(control.key, { control, input, valueEl });
        continue;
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
      fieldsEl.appendChild(label);
      fieldsEl.appendChild(wrap);
      refs.set(control.key, { control, input, valueEl });
    }

    built = true;
  }

  function commit(key, value) {
    vscode.postMessage({ type: 'set', key, value });
  }

  /** 预览便签的 class：只取「便签」小节的枚举项 */
  function previewClass(values) {
    const parts = state.controls
      .filter((control) => control.kind === 'select' && control.section === '便签')
      .map((control) => `preview-note--${control.prefix}-${values[control.key]}`);
    return ['preview-note', ...parts].join(' ');
  }

  /** 数值型设置进 CSS 变量 */
  function applyVars(values) {
    for (const control of state.controls) {
      if (control.kind === 'range' && control.cssVar) {
        previewEl.style.setProperty(control.cssVar, `${values[control.key]}${control.unit}`);
      }
    }
  }

  /** 预览框的背景：底色 + 网格 + 纹理，由扩展侧生成好 */
  function applyBackground() {
    const background = state.background;
    if (!background) {
      return;
    }
    const cell = background.gridCell ?? 24;
    const texture = background.textureSize ?? 12;

    frameEl.style.backgroundColor = background.color;
    frameEl.style.backgroundImage = background.image;
    frameEl.style.backgroundSize = `${cell}px ${cell}px, ${texture}px ${texture}px`;
    frameEl.style.backgroundPosition = '0 0, 0 0';
  }

  /** 预览框里的标题栏：结构与画板各自独立，但参数同源 */
  const previewTitleEl = document.createElement('div');
  if (frameEl) {
    frameEl.appendChild(previewTitleEl);
  }

  function applyTitle() {
    const title = state.title;
    if (!title) {
      return;
    }

    previewTitleEl.className =
      'preview-title' +
      ` preview-title--align-${title.align}` +
      ` preview-title--border-${title.border}` +
      ` preview-title--mat-${title.material}`;
    previewTitleEl.style.setProperty('--title-width', `${title.width}px`);
    previewTitleEl.style.setProperty('--title-size', `${title.size}px`);
    previewTitleEl.style.setProperty('--title-border', title.color);
    previewTitleEl.style.setProperty('--title-alpha', String(title.opacity));

    const bars = ['top', 'bottom', 'left', 'right'].map((edge) => {
      const bar = document.createElement('span');
      bar.className = `preview-title__bar preview-title__bar--${edge}`;
      return bar;
    });

    const text = document.createElement('span');
    text.className = 'preview-title__text';
    text.textContent = '页面标题';

    previewTitleEl.replaceChildren(...bars, text);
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

  function sync() {
    previewEl.className = previewClass(state.values);
    applyVars(state.values);
    applyBackground();
    applyTitle();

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
