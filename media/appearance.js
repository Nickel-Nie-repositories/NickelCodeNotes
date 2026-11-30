// @ts-check
/**
 * 外观面板页面。
 *
 * 页面不认识「图钉」「阴影」这些概念——它只按扩展侧发来的 controls 渲染：
 *   kind: 'select' → 下拉框，值变成 class
 *   kind: 'range'  → 滑块，值变成 CSS 变量
 * 上方只有一张示例便签，任何改动都只反映在它身上。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  const previewEl = /** @type {HTMLElement} */ (document.getElementById('preview-note'));
  const fieldsEl = /** @type {HTMLElement} */ (document.getElementById('fields'));
  const summaryEl = /** @type {HTMLElement} */ (document.getElementById('summary'));

  /** @type {{ controls: Array<any>, values: Record<string, string|number> } | null} */
  let state = null;
  let built = false;
  /** @type {Map<string, {control: any, input: HTMLSelectElement | HTMLInputElement, valueEl?: HTMLElement}>} */
  const refs = new Map();

  /** 只建一次：以后刷新只改值，避免每次重建丢失焦点 */
  function buildControls() {
    for (const control of state.controls) {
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

        select.addEventListener('change', () => {
          commit(control.key, select.value);
        });

        fieldsEl.appendChild(label);
        fieldsEl.appendChild(select);
        refs.set(control.key, { control, input: select });
        continue;
      }

      // 数值型：滑块 + 当前值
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
        applyVars(state.values);
      });

      input.addEventListener('change', () => {
        commit(control.key, Number(input.value));
      });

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

  /** 示例便签的 class：只来自枚举型设置 */
  function previewClass(values) {
    const parts = state.controls
      .filter((control) => control.kind === 'select')
      .map((control) => `preview-note--${control.prefix}-${values[control.key]}`);
    return ['preview-note', ...parts].join(' ');
  }

  /** 示例便签的 CSS 变量：来自数值型设置 */
  function applyVars(values) {
    for (const control of state.controls) {
      if (control.kind === 'range') {
        previewEl.style.setProperty(control.cssVar, `${values[control.key]}${control.unit}`);
      }
    }
  }

  function summarize(values) {
    return state.controls.map((control) => {
      if (control.kind === 'select') {
        const current = control.options.find((option) => option.value === values[control.key]);
        return current ? current.label : String(values[control.key]);
      }
      return `${values[control.key]}${control.unit}`;
    });
  }

  function sync() {
    previewEl.className = previewClass(state.values);
    applyVars(state.values);

    for (const { control, input, valueEl } of refs.values()) {
      if (control.kind === 'select') {
        /** @type {HTMLSelectElement} */ (input).value = String(state.values[control.key]);
      } else {
        /** @type {HTMLInputElement} */ (input).value = String(state.values[control.key]);
        if (valueEl) {
          valueEl.textContent = `${state.values[control.key]}${control.unit}`;
        }
      }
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
