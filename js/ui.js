/* Nook — dialogs, toasts, sheets, file helpers */
(function () {
  const N = window.Nook, icon = N.icon, esc = N.esc;
  const UI = (N.ui = {});
  const layer = () => document.getElementById('layer');

  /* generic modal. body: html string or element. returns {el, close} */
  UI.modal = function ({ title = '', body = '', actions = [], cls = '', onClose, dismissable = true }) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">
      ${title ? `<div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>` : ''}
      <div class="modal-body"></div>
      ${actions.length ? `<div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}" data-a="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>`;
    const bodyEl = wrap.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else bodyEl.appendChild(body);
    let closed = false;
    const close = (val) => {
      if (closed) return;
      closed = true;
      wrap.classList.add('out');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => wrap.remove(), 160);
      onClose && onClose(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(null); }
    };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap && dismissable) close(null); });
    wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => close(null)));
    wrap.querySelectorAll('[data-a]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = actions[+b.dataset.a];
        const r = a.onClick ? a.onClick() : undefined;
        if (r !== false) close(a.value);
      })
    );
    layer().appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    return { el: wrap, body: bodyEl, close };
  };

  UI.prompt = function (title, value = '', placeholder = '', okLabel = 'Save') {
    return new Promise((resolve) => {
      let result = null;
      const m = UI.modal({
        title,
        body: `<input class="input" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`,
        actions: [{ label: 'Cancel' }, { label: okLabel, primary: true, onClick: () => { result = input.value.trim(); } }],
        onClose: () => resolve(result || null),
      });
      const input = m.el.querySelector('input');
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { result = input.value.trim(); m.close(); } });
      setTimeout(() => { input.focus(); input.select(); }, 30);
    });
  };

  UI.confirm = function (message, okLabel = 'Delete', danger = true) {
    return new Promise((resolve) => {
      let ok = false;
      UI.modal({
        title: 'Are you sure?',
        body: `<p class="muted">${esc(message)}</p>`,
        actions: [{ label: 'Cancel' }, { label: okLabel, primary: !danger, danger, onClick: () => { ok = true; } }],
        onClose: () => resolve(ok),
      });
    });
  };

  let toastTimer = null;
  UI.toast = function (msg, action) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
    if (action) t.querySelector('button').addEventListener('click', () => { action.fn(); t.remove(); });
    layer().appendChild(t);
    requestAnimationFrame(() => t.classList.add('in'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 200); }, action ? 5000 : 2500);
  };

  /* bottom sheet (mobile friendly menu) */
  UI.sheet = function ({ title, html, onClick }) {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet">${title ? `<div class="sheet-title">${esc(title)}</div>` : ''}<div class="sheet-body">${html}</div></div>`;
    const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 180); };
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b) { close(); onClick(b.dataset.v); }
    });
    layer().appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    return { close };
  };

  UI.pickFile = function (accept, multiple = false) {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = accept;
      inp.multiple = multiple;
      inp.style.display = 'none';
      inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
      document.body.appendChild(inp);
      inp.click();
    });
  };

  /* downscale images so the saved data stays small */
  UI.readImage = function (file, max = 1400) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * s));
        c.height = Math.max(1, Math.round(img.height * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let src = c.toDataURL('image/webp', 0.85);
        if (!src.startsWith('data:image/webp')) src = c.toDataURL('image/jpeg', 0.85);
        resolve({ src, w: c.width, h: c.height });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  };

  UI.download = function (filename, text, type = 'application/json') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  /* edit a board's name / icon / colour */
  UI.editBoard = function (boardId) {
    const S = N.store;
    const b = S.state.boards[boardId];
    return new Promise((resolve) => {
      let changed = false;
      const draft = { name: b.name, icon: b.icon, color: b.color };
      const body = document.createElement('div');
      body.innerHTML = `
        <div class="board-edit-preview"><div class="board-tile" style="background:${b.color}">${icon(b.icon)}</div></div>
        <label class="field"><span>Name</span><input class="input" data-f="name" value="${esc(b.name)}"></label>
        <div class="field"><span>Icon</span><div class="icon-grid">${N.BOARD_ICONS.map((i) => `<button class="icon-pick ${i === b.icon ? 'on' : ''}" data-icon="${i}">${icon(i)}</button>`).join('')}</div></div>
        <div class="field"><span>Colour</span><div class="swatches">${N.BOARD_COLORS.map((c) => `<button class="swatch ${c === b.color ? 'on' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}</div></div>`;
      const preview = body.querySelector('.board-tile');
      const sync = () => { preview.style.background = draft.color; preview.innerHTML = icon(draft.icon); };
      body.addEventListener('click', (e) => {
        const ic = e.target.closest('[data-icon]'), co = e.target.closest('[data-color]');
        if (ic) { draft.icon = ic.dataset.icon; body.querySelectorAll('.icon-pick').forEach((x) => x.classList.toggle('on', x === ic)); }
        if (co) { draft.color = co.dataset.color; body.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === co)); }
        sync();
      });
      body.querySelector('input').addEventListener('input', (e) => (draft.name = e.target.value));
      UI.modal({
        title: 'Edit board',
        body,
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: () => {
          S.checkpoint();
          b.name = draft.name.trim() || 'Untitled';
          b.icon = draft.icon;
          b.color = draft.color;
          S.save();
          changed = true;
        } }],
        onClose: () => resolve(changed),
      });
      setTimeout(() => body.querySelector('input').focus(), 30);
    });
  };
})();
