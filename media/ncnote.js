// @ts-check
/**
 * 画板页面：只负责把扩展侧推来的 board 画出来。
 *
 * 约定：页面不理解文件格式，也不做校验——它收到的 notes 已经是补全过默认值的数据。
 * 阶段 1 没有交互，后续加平移/缩放/拖动时，改动都集中在这个文件。
 */
(function () {
  // @ts-ignore acquireVsCodeApi 由 VS Code 注入
  const vscode = acquireVsCodeApi();

  const viewportEl = /** @type {HTMLElement} */ (document.getElementById('viewport'));
  const worldEl = /** @type {HTMLElement} */ (document.getElementById('world'));
  const hudEl = /** @type {HTMLElement} */ (document.getElementById('hud'));
  const errorEl = /** @type {HTMLElement} */ (document.getElementById('error'));

  /** 网格间距（世界单位） */
  const GRID = 24;

  /**
   * 相机就是「世界容器」的一次 CSS 变换：
   *   screen = world * zoom + pan
   * 阶段 1 相机是只读的，值来自文件里的 camera 字段。
   * @param {{ x: number, y: number, zoom: number }} camera
   */
  function applyCamera(camera) {
    const zoom = camera.zoom || 1;
    worldEl.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${zoom})`;
    // 网格跟着相机走，否则便签会在"背景不动"的错觉里漂移
    viewportEl.style.backgroundSize = `${GRID * zoom}px ${GRID * zoom}px`;
    viewportEl.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
  }

  /**
   * 把便签逐个建出来。用 DocumentFragment 攒好再一次性挂上，
   * 避免逐个 append 引起的多次重排。
   * @param {Array<{x:number,y:number,w:number,color:string,text:string}>} notes
   * @param {string[]} decoration 扩展侧算好的装饰 class（图钉、阴影、倾斜、卷边、压痕）
   */
  function renderNotes(notes, decoration) {
    const fragment = document.createDocumentFragment();
    const extra = decoration.join(' ');

    for (const note of notes) {
      const el = document.createElement('div');
      el.className = `note note--${note.color} ${extra}`;
      el.style.left = `${note.x}px`;
      el.style.top = `${note.y}px`;
      el.style.width = `${note.w}px`;
      // 只用 textContent：便签里出现 <b>、</script> 之类都当纯文本，避免注入
      el.textContent = note.text;
      fragment.appendChild(el);
    }

    worldEl.replaceChildren(fragment);
  }

  /** @param {{ name: string, board?: any, decoration: string[], error?: string, warnings?: string[] }} payload */
  function render(payload) {
    const board = payload.board;

    if (!board) {
      worldEl.replaceChildren();
      errorEl.hidden = false;
      errorEl.textContent = `无法解析 ${payload.name}\n\n${payload.error ?? '未知错误'}`;
      hudEl.textContent = payload.name;
      return;
    }

    errorEl.hidden = true;
    applyCamera(board.camera);
    renderNotes(board.notes, payload.decoration ?? []);

    const warnings = payload.warnings ?? [];
    hudEl.textContent =
      `${payload.name} · ${board.notes.length} 条便签` + (warnings.length ? ` · ${warnings.length} 个警告` : '');
    hudEl.title = warnings.join('\n');
  }

  window.addEventListener('message', (event) => {
    const payload = event.data;
    if (!payload || payload.type !== 'render') {
      return;
    }
    render(payload);
    // 页面被销毁重建时可以先画缓存，不用等扩展侧再推一次
    vscode.setState(payload);
  });

  // 先画缓存（如果有），再通知扩展侧可以发数据了
  const cached = vscode.getState();
  if (cached) {
    render(cached);
  }

  vscode.postMessage({ type: 'ready' });
})();
