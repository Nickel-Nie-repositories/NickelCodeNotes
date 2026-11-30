// @ts-check
/**
 * 外观面板页面。
 *
 * 页面不认识「图钉风格」这类概念——它只按扩展侧发来的 groups 渲染：
 * 一组设置项 = 一行「标签 + 下拉框」，顺序和文案都由扩展侧决定。
 * 上方只有一张示例便签，任何改动都只反映在它身上。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  const previewEl = /** @type {HTMLElement} */ (document.getElementById('preview-note'));
  const fieldsEl = /** @type {HTMLElement} */ (document.getElementById('fields'));
  const summaryEl = /** @type {HTMLElement} */ (document.getElementById('summary'));

  /** @type {{ groups: Array<any>, values: Record<string, string> } | null} */
  let state = null;
  let built = false;

  /** @param {Record<string, string>} values */
  function previewClass(values) {
    const parts = state.groups.map((group) => `preview-note--${group.prefix}-${values[group.key]}`);
    return ['preview-note', ...parts].join(' ');
  }

  /** 只建一次：以后刷新只改值，避免每次重建丢失焦点 */
  function buildFields() {
    for (const group of state.groups) {
      const label = document.createElement('label');
      label.htmlFor = `field-${group.key}`;
      label.textContent = group.title;

      const select = document.createElement('select');
      select.id = `field-${group.key}`;
      select.dataset.key = group.key;

      for (const option of group.options) {
        const item = document.createElement('option');
        item.value = option.value;
        item.textContent = option.label;
        if (option.hint) {
          item.title = option.hint;
        }
        select.appendChild(item);
      }

      select.addEventListener('change', () => {
        vscode.postMessage({ type: 'set', key: group.key, value: select.value });
      });

      fieldsEl.appendChild(label);
      fieldsEl.appendChild(select);
    }

    built = true;
  }

  function sync() {
    previewEl.className = previewClass(state.values);

    for (const select of fieldsEl.querySelectorAll('select')) {
      const key = /** @type {HTMLSelectElement} */ (select).dataset.key;
      if (key && state.values[key] !== undefined) {
        /** @type {HTMLSelectElement} */ (select).value = state.values[key];
      }
    }

    const parts = state.groups.map((group) => {
      const current = group.options.find((option) => option.value === state.values[group.key]);
      return current ? current.label : String(state.values[group.key]);
    });
    summaryEl.textContent = `当前：${parts.join(' · ')}（已保存到用户设置）`;
  }

  window.addEventListener('message', (event) => {
    const payload = event.data;
    if (!payload || payload.type !== 'state') {
      return;
    }
    state = payload;
    if (!built) {
      buildFields();
    }
    sync();
  });

  vscode.postMessage({ type: 'ready' });
})();
