/* Nook — infinite canvas boards
   Selection is a list of card ids. Cards that share a `group` id are selected and moved together.
   Arrow ends can attach to a card's anchor points ({id, fx, fy}) and follow it when it moves. */
(function () {
  const N = window.Nook, S = N.store, icon = N.icon, esc = N.esc;
  const C = (N.canvas = {});

  const TOOLS = [
    { type: 'note', label: 'Note', icon: 'note' },
    { type: 'sticky', label: 'Sticky', icon: 'sticky' },
    { type: 'todo', label: 'To-do', icon: 'todo' },
    { type: 'board', label: 'Board', icon: 'board' },
    { type: 'project', label: 'Project', icon: 'project' },
    { type: 'sketch', label: 'Sketch', icon: 'sketch' },
    { type: 'image', label: 'Image', icon: 'image' },
    { type: 'link', label: 'Link', icon: 'link' },
    { type: 'line', label: 'Arrow', icon: 'line' },
  ];
  const MIN = { note: [160, 0], todo: [180, 0], sticky: [110, 110], sketch: [160, 110], image: [80, 0], link: [200, 0], project: [220, 0] };
  const HAS_H = { sticky: 1, sketch: 1 };
  const GRID = 24;
  const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];

  const views = {};          // remembered pan/zoom per board
  let st = null;             // mounted DOM refs
  let view = { x: 0, y: 0, z: 1 };
  let sel = [];              // selected ids
  let gesture = null;
  const pointers = new Map();
  let pendingFocus = null;
  let addCount = 0;
  let mode = localStorage.getItem('nook-canvas-mode') || 'pan'; // 'pan' | 'select'
  let spaceDown = false;
  let snapView = null;       // {id, fx, fy} anchor highlight while dragging an arrow end

  const board = () => S.state.boards[st.boardId];
  const item = (id) => board().items.find((i) => i.id === id);
  const elOf = (id) => st.itemsEl.querySelector(`.item[data-id="${id}"]`);
  const nextZ = () => board().items.reduce((m, i) => Math.max(m, i.z || 0), 0) + 1;
  const isSel = (id) => sel.includes(id);
  const single = () => (sel.length === 1 ? item(sel[0]) : null);
  function expand(ids) {
    const out = new Set();
    ids.forEach((id) => {
      const it = item(id);
      if (!it) return;
      out.add(id);
      if (it.group) board().items.forEach((o) => { if (o.group === it.group) out.add(o.id); });
    });
    return [...out];
  }

  /* ---------------- mount / unmount ---------------- */
  C.mount = function (container, boardId) {
    C.unmount();
    if (!S.state.boards[boardId]) { location.hash = '#/b/' + S.state.rootBoardId; return; }
    sel = [];
    container.innerHTML = `<div class="board-view mode-${mode}">
      <div class="tool-rail">
        <div class="mode-toggle">
          <button class="mode-btn" data-mode="pan" title="Hand — drag to move around the board (H)">${icon('hand')}</button>
          <button class="mode-btn" data-mode="select" title="Select — drag to select several cards (V). Tip: Shift + drag works in either mode">${icon('pointer')}</button>
        </div>
        <span class="rail-sep"></span>
        ${TOOLS.map((t) => `<button class="tool" data-tool="${t.type}" title="Add ${t.label} — click or drag onto the board">${icon(t.icon)}<span>${t.label}</span></button>`).join('')}
      </div>
      <div class="viewport" tabindex="-1">
        <div class="world">
          <svg class="lines" width="1" height="1"><defs><marker id="nook-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrow-head"/></marker></defs><g class="lines-g"></g></svg>
          <div class="items"></div>
          <svg class="lines overlay" width="1" height="1"><g class="over-g"></g></svg>
        </div>
        <div class="marquee hidden"></div>
        <div class="empty-hint hidden"><div>${icon('board')}</div><p>This board is empty.</p><p class="muted">Drag a card from the toolbar or double-click to add a note.</p></div>
      </div>
      <div class="zoom-ctl">
        <button data-z="out" title="Zoom out">${icon('minus')}</button>
        <button class="zl" data-z="reset" title="Reset zoom">100%</button>
        <button data-z="in" title="Zoom in">${icon('plus')}</button>
        <button data-z="fit" title="Fit to content">${icon('fit')}</button>
      </div>
      <div class="item-bar hidden"></div>
    </div>`;
    const root = container.querySelector('.board-view');
    st = {
      boardId, root,
      vp: root.querySelector('.viewport'),
      world: root.querySelector('.world'),
      itemsEl: root.querySelector('.items'),
      linesG: root.querySelector('.lines-g'),
      overG: root.querySelector('.over-g'),
      marquee: root.querySelector('.marquee'),
      bar: root.querySelector('.item-bar'),
      listeners: [],
    };
    const on = (target, ev, fn, opts) => { target.addEventListener(ev, fn, opts); st.listeners.push([target, ev, fn, opts]); };

    on(st.vp, 'pointerdown', onDown);
    on(window, 'pointermove', onMove);
    on(window, 'pointerup', onUp);
    on(window, 'pointercancel', onCancel);
    on(st.vp, 'wheel', onWheel, { passive: false });
    on(st.vp, 'dblclick', onDblClick);
    on(st.vp, 'contextmenu', onContext);
    on(st.vp, 'dragover', (e) => { e.preventDefault(); });
    on(st.vp, 'drop', onDrop);
    on(st.itemsEl, 'focusin', onFocusIn);
    on(st.itemsEl, 'focusout', onFocusOut);
    on(st.itemsEl, 'input', onInput);
    on(st.itemsEl, 'keydown', onItemKey);
    on(st.itemsEl, 'paste', onItemPaste);
    on(st.itemsEl, 'click', onItemClick);
    on(document, 'paste', onPaste);
    on(document, 'keydown', onKey);
    on(document, 'keyup', (e) => { if (e.code === 'Space') { spaceDown = false; st && st.root.classList.remove('space-pan'); } });
    on(window, 'resize', () => positionBar());
    on(st.bar, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    on(st.bar, 'click', onBarClick);
    on(root.querySelector('.zoom-ctl'), 'click', onZoomClick);
    on(root.querySelector('.mode-toggle'), 'click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
    root.querySelectorAll('.tool').forEach((b) => on(b, 'pointerdown', onToolDown));

    render();
    if (views[boardId]) view = { ...views[boardId] };
    else { view = { x: 0, y: 0, z: 1 }; fitView(true); }
    applyView();
    if (pendingFocus) { const f = pendingFocus; pendingFocus = null; requestAnimationFrame(() => centerOn(f.itemId)); }
  };

  C.unmount = function () {
    if (!st) return;
    views[st.boardId] = { ...view };
    st.listeners.forEach(([t, ev, fn, opts]) => t.removeEventListener(ev, fn, opts));
    st = null;
    gesture = null;
    snapView = null;
    pointers.clear();
    document.body.classList.remove('is-dragging');
  };
  C.focusItem = (boardId, itemId) => { pendingFocus = { itemId }; location.hash = '#/b/' + boardId; };
  C.isMounted = () => !!st;
  C.rerender = () => { if (st) render(); };

  function setMode(m) {
    mode = m;
    localStorage.setItem('nook-canvas-mode', m);
    st.root.classList.toggle('mode-pan', m === 'pan');
    st.root.classList.toggle('mode-select', m === 'select');
  }

  /* ---------------- view ---------------- */
  const rect = () => st.vp.getBoundingClientRect();
  function toWorld(cx, cy) {
    const r = rect();
    return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
  }
  function applyView() {
    st.world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    st.vp.style.backgroundSize = `${GRID * view.z}px ${GRID * view.z}px`;
    st.vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
    st.root.querySelector('.zl').textContent = Math.round(view.z * 100) + '%';
    views[st.boardId] = { ...view };
    if (sel.length || snapView) renderOverlay();
    positionBar();
  }
  function zoomAt(cx, cy, nz) {
    nz = N.clamp(nz, 0.15, 3);
    const p = toWorld(cx, cy), r = rect();
    view.z = nz;
    view.x = cx - r.left - p.x * nz;
    view.y = cy - r.top - p.y * nz;
    applyView();
  }
  function itemBox(it) {
    if (it.type === 'line') return { x1: Math.min(it.x1, it.x2), y1: Math.min(it.y1, it.y2), x2: Math.max(it.x1, it.x2), y2: Math.max(it.y1, it.y2) };
    const el = elOf(it.id);
    const w = el ? el.offsetWidth : it.w || 200, h = el ? el.offsetHeight : it.h || 150;
    return { x1: it.x, y1: it.y, x2: it.x + w, y2: it.y + h };
  }
  function bounds(items) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    items.forEach((it) => { const b = itemBox(it); x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2); });
    return { x1, y1, x2, y2 };
  }
  function fitView(initial) {
    const items = board().items;
    const r = rect();
    if (!items.length) {
      view = { x: r.width / 2 - 200, y: r.height / 3 - 100, z: 1 };
      if (!initial) applyView();
      return;
    }
    const b = bounds(items);
    const pad = r.width < 600 ? 24 : 80;
    const z = N.clamp(Math.min((r.width - pad * 2) / (b.x2 - b.x1), (r.height - pad * 2) / (b.y2 - b.y1)), 0.2, 1);
    const top = Math.min(pad, Math.max(16, (r.height - (b.y2 - b.y1) * z) / 2));
    view = { z, x: (r.width - (b.x2 - b.x1) * z) / 2 - b.x1 * z, y: top - b.y1 * z };
    if (!initial) applyView();
  }
  function centerOn(id) {
    const it = item(id);
    if (!it) return;
    const r = rect(), b = itemBox(it);
    view.z = Math.max(view.z, 0.8);
    view.x = r.width / 2 - ((b.x1 + b.x2) / 2) * view.z;
    view.y = r.height / 2 - ((b.y1 + b.y2) / 2) * view.z;
    applyView();
    setSel([id]);
    const el = elOf(id);
    el && el.classList.add('flash');
    setTimeout(() => el && el.classList.remove('flash'), 900);
  }

  /* ---------------- rendering ---------------- */
  function render() {
    const b = board();
    st.itemsEl.innerHTML = '';
    b.items.filter((i) => i.type !== 'line').forEach((it) => st.itemsEl.appendChild(buildItem(it)));
    sel = sel.filter((id) => item(id));
    st.root.querySelector('.empty-hint').classList.toggle('hidden', b.items.length > 0);
    applySelection();
  }

  function buildItem(it) {
    const el = document.createElement('div');
    el.className = 'item item-' + it.type + (isSel(it.id) ? ' selected' : '');
    el.dataset.id = it.id;
    el.style.left = it.x + 'px';
    el.style.top = it.y + 'px';
    el.style.width = it.w + 'px';
    if (HAS_H[it.type]) el.style.height = it.h + 'px';
    el.style.zIndex = it.z || 1;
    el.innerHTML = (BUILD[it.type] || (() => ''))(it, el) + (it.type !== 'board' ? '<div class="rz" data-handle="resize"></div>' : '');
    if (it.type === 'image' && N.sync) N.sync.hydrateImages(el);
    return el;
  }

  const BUILD = {
    note(it, el) {
      if (it.accent) { el.classList.add('has-accent'); el.style.setProperty('--accent-c', it.accent); }
      return `<div class="note-body rich" contenteditable="true" data-field="html" data-ph="Write something…">${N.sanitize(it.html)}</div>`;
    },
    sticky(it, el) {
      el.classList.add('sticky-' + (it.color || 'yellow'));
      return `<div class="sticky-body" contenteditable="plaintext-only" data-field="text" data-ph="Sticky note">${esc(it.text)}</div>`;
    },
    todo(it) {
      const done = it.items.filter((t) => t.done).length, total = it.items.length;
      const pct = total ? Math.round((done / total) * 100) : 0;
      return `<div class="todo-head"><div class="todo-title" contenteditable="plaintext-only" data-field="title" data-ph="To-do list">${esc(it.title)}</div><span class="todo-count">${done}/${total}</span></div>
        <div class="progress sm"><i style="width:${pct}%"></i></div>
        <div class="todo-list">${it.items.map((t) => `<div class="todo-row ${t.done ? 'done' : ''}" data-sub="${t.id}"><button class="chk" data-act="toggle" aria-label="Toggle">${icon('check')}</button><div class="todo-text" contenteditable="plaintext-only" data-field="sub" data-ph="Something to do">${esc(t.text)}</div></div>`).join('')}</div>
        <button class="todo-add" data-act="add-sub">${icon('plus')}<span>Add item</span></button>`;
    },
    board(it) {
      const b = S.state.boards[it.boardId];
      if (!b) return '<div class="muted">Missing board</div>';
      const c = S.boardCounts(b.id);
      const meta = [c.boards ? `${c.boards} board${c.boards > 1 ? 's' : ''}` : '', `${c.cards} card${c.cards !== 1 ? 's' : ''}`].filter(Boolean).join(', ');
      return `<div class="board-tile board-open" style="background:${esc(b.color)}" title="Open board">${icon(b.icon)}</div>
        <div class="board-name" contenteditable="plaintext-only" data-field="name">${esc(b.name)}</div>
        <div class="board-meta">${meta}</div>`;
    },
    link(it) {
      let domain = it.url;
      try { domain = new URL(it.url).hostname.replace(/^www\./, ''); } catch (e) { /* keep raw */ }
      const safe = /^https?:/i.test(it.url) ? it.url : '#';
      return `<div class="link-top">${icon('link')}<span class="link-domain">${esc(domain)}</span><a class="link-open" href="${esc(safe)}" target="_blank" rel="noopener noreferrer" title="Open link">${icon('external')}</a></div>
        <div class="link-title" contenteditable="plaintext-only" data-field="title" data-ph="Add a title">${esc(it.title)}</div>
        <div class="link-url">${esc(it.url)}</div>`;
    },
    image(it) {
      const src = it.src || '';
      const img = src.startsWith('sb:') ? `<img data-sb="${esc(src.slice(3))}" alt="" draggable="false">` : `<img src="${esc(src)}" alt="" draggable="false">`;
      return `${img}<div class="caption" contenteditable="plaintext-only" data-field="caption" data-ph="Add a caption">${esc(it.caption)}</div>`;
    },
    sketch(it) {
      return `<div class="sketch-surface">${N.sketchSVG(it.paths)}${it.paths && it.paths.length ? '' : '<div class="sketch-empty">' + icon('sketch') + '<span>Double-click to draw</span></div>'}</div>`;
    },
    project(it) {
      const p = S.state.projects[it.projectId];
      if (!p) return `<div class="proj-missing">${icon('project')} Project was deleted</div>`;
      const s = S.projectStats(p);
      const next = p.tasks.filter((t) => t.status !== 'done').slice(0, 3);
      return `<div class="proj-head open-project" style="--pc:${esc(p.color)}" title="Open project"><span class="dot"></span><span class="proj-name">${esc(p.name)}</span>${icon('chevron')}</div>
        <div class="progress" style="--pc:${esc(p.color)}"><i style="width:${s.pct}%"></i></div>
        <div class="proj-meta"><span>${s.done} of ${s.total} tasks done</span><b>${s.pct}%</b></div>
        ${next.length ? `<ul class="proj-next">${next.map((t) => `<li><span class="st st-${t.status}"></span>${esc(t.title)}${t.due ? `<em class="${N.dayDiff(t.due) < 0 ? 'late' : ''}">${N.fmtDue(t.due)}</em>` : ''}</li>`).join('')}</ul>` : ''}`;
    },
  };

  /* ---- arrows: anchors + rendering ---- */
  function anchorPos(t, fx, fy) {
    const el = elOf(t.id);
    const w = el ? el.offsetWidth : t.w || 200, h = el ? el.offsetHeight : t.h || 100;
    return { x: t.x + w * fx, y: t.y + h * fy };
  }
  function resolveLines() {
    board().items.forEach((l) => {
      if (l.type !== 'line') return;
      [1, 2].forEach((k) => {
        const a = l['a' + k];
        if (!a) return;
        const t = item(a.id);
        if (!t || t.type === 'line') { delete l['a' + k]; return; }
        const p = anchorPos(t, a.fx, a.fy);
        l['x' + k] = Math.round(p.x);
        l['y' + k] = Math.round(p.y);
      });
    });
  }
  function renderLines() {
    resolveLines();
    st.linesG.innerHTML = board().items.filter((i) => i.type === 'line').map((l) => {
      const d = `M${l.x1} ${l.y1}L${l.x2} ${l.y2}`;
      return `<g class="line ${isSel(l.id) ? 'selected' : ''}" data-id="${l.id}"><path class="line-hit" d="${d}"/><path class="line-vis" d="${d}" ${l.arrow ? 'marker-end="url(#nook-arrow)"' : ''}/></g>`;
    }).join('');
    renderOverlay();
  }
  function renderOverlay() {
    if (!st) return;
    const r = (n) => (n / view.z).toFixed(2);
    let h = '';
    // dashed outline around each selected group
    new Set(sel.map((id) => item(id) && item(id).group).filter(Boolean)).forEach((g) => {
      const b = bounds(board().items.filter((i) => i.group === g));
      const p = 10 / view.z;
      h += `<rect class="group-box" x="${b.x1 - p}" y="${b.y1 - p}" width="${b.x2 - b.x1 + 2 * p}" height="${b.y2 - b.y1 + 2 * p}" rx="${r(10)}"/>`;
    });
    // anchor points while dragging an arrow end
    if (snapView) {
      const t = item(snapView.id);
      if (t) ANCHORS.forEach(([fx, fy]) => {
        const p = anchorPos(t, fx, fy);
        h += `<circle class="anchor ${snapView.fx === fx && snapView.fy === fy ? 'on' : ''}" cx="${p.x}" cy="${p.y}" r="${r(snapView.fx === fx && snapView.fy === fy ? 7 : 5)}"/>`;
      });
    }
    // endpoint handles of a selected arrow (drawn above cards so attached ends stay grabbable)
    const s = single();
    if (s && s.type === 'line') {
      [1, 2].forEach((k) => {
        h += `<circle class="line-handle ${s['a' + k] ? 'attached' : ''}" data-handle="p${k}" data-id="${s.id}" cx="${s['x' + k]}" cy="${s['y' + k]}" r="${r(8)}"/>`;
      });
    }
    st.overG.innerHTML = h;
  }
  function findSnap(w) {
    const z = view.z;
    let best = null;
    board().items.forEach((t) => {
      if (t.type === 'line') return;
      const b = itemBox(t);
      const dx = Math.max(b.x1 - w.x, 0, w.x - b.x2), dy = Math.max(b.y1 - w.y, 0, w.y - b.y2);
      const d = Math.hypot(dx, dy);
      if (d < 40 / z && (!best || d < best.d || (d === best.d && (t.z || 0) > (best.t.z || 0)))) best = { t, d };
    });
    if (!best) return null;
    let a = null, ad = Infinity;
    ANCHORS.forEach(([fx, fy]) => {
      const p = anchorPos(best.t, fx, fy);
      const d = Math.hypot(p.x - w.x, p.y - w.y);
      if (d < ad) { ad = d; a = { fx, fy, x: p.x, y: p.y }; }
    });
    return { id: best.t.id, ...a, snap: best.d === 0 || ad < 26 / z };
  }

  function refreshItem(id) {
    const it = item(id), old = elOf(id);
    if (!it || !old) return null;
    const n = buildItem(it);
    old.replaceWith(n);
    renderLines();
    positionBar();
    return n;
  }

  /* ---------------- selection + item bar ---------------- */
  function setSel(ids) {
    const next = [...new Set(ids)].filter((id) => item(id));
    if (next.length === sel.length && next.every((id, i) => id === sel[i])) return;
    sel = next;
    applySelection();
  }
  function applySelection() {
    st.itemsEl.querySelectorAll('.item.selected').forEach((e) => e.classList.remove('selected', 'multi'));
    const multi = sel.length > 1;
    sel.forEach((id) => { const el = elOf(id); if (el) { el.classList.add('selected'); el.classList.toggle('multi', multi); } });
    renderLines();
    renderBar();
  }
  function renderBar() {
    const bar = st.bar;
    if (!sel.length) { bar.classList.add('hidden'); return; }
    const sep = '<span class="sep"></span>';
    const tail = `<button data-bar="dup" title="Duplicate (Ctrl+D)">${icon('copy')}</button><button data-bar="del" class="danger" title="Delete (Del)">${icon('trash')}</button>`;
    let h = '';
    const groups = new Set(sel.map((id) => item(id).group || null));
    const oneGroup = groups.size === 1 && !groups.has(null);
    if (sel.length > 1) {
      h += `<span class="bar-count">${oneGroup ? 'Group' : sel.length + ' selected'}</span>` + sep;
      if (!oneGroup) h += `<button data-bar="group" title="Group (Ctrl+G)">${icon('group')}<span>Group</span></button>`;
      if ([...groups].some(Boolean)) h += `<button data-bar="ungroup" title="Ungroup (Ctrl+Shift+G)">${icon('ungroup')}<span>Ungroup</span></button>`;
      h += sep + `<button data-bar="front" title="Bring to front">${icon('front')}</button>` + tail;
      bar.innerHTML = h;
      bar.classList.remove('hidden');
      positionBar();
      return;
    }
    const it = item(sel[0]);
    if (it.type === 'sticky') h += N.STICKY_COLORS.map((c) => `<button class="sw sticky-${c} ${it.color === c ? 'on' : ''}" data-bar="color" data-v="${c}" title="${c}"></button>`).join('') + sep;
    if (it.type === 'note') {
      h += `<button data-bar="fmt" data-v="bold" title="Bold">${icon('bold')}</button><button data-bar="fmt" data-v="italic" title="Italic">${icon('italic')}</button><button data-bar="fmt" data-v="heading" title="Heading">${icon('heading')}</button><button data-bar="fmt" data-v="insertUnorderedList" title="Bullet list">${icon('bullets')}</button>` + sep;
      h += N.NOTE_ACCENTS.map((c) => `<button class="sw ${c ? '' : 'sw-none'} ${(it.accent || '') === c ? 'on' : ''}" style="${c ? 'background:' + c : ''}" data-bar="accent" data-v="${c}" title="Accent"></button>`).join('') + sep;
    }
    if (it.type === 'board') h += `<button data-bar="open" title="Open">${icon('chevron')}<span>Open</span></button><button data-bar="edit-board" title="Edit board">${icon('edit')}<span>Edit</span></button>` + sep;
    if (it.type === 'project') h += `<button data-bar="open-project" title="Open project">${icon('chevron')}<span>Open</span></button>` + sep;
    if (it.type === 'sketch') h += `<button data-bar="draw" title="Draw">${icon('sketch')}<span>Draw</span></button>` + sep;
    if (it.type === 'link') h += `<button data-bar="edit-link" title="Edit link">${icon('edit')}<span>Edit URL</span></button>` + sep;
    if (it.type === 'line') h += `<button data-bar="arrow" class="${it.arrow ? 'on' : ''}" title="Toggle arrow head">${icon(it.arrow ? 'arrow' : 'noarrow')}</button>` + sep;
    if (it.type !== 'line') h += `<button data-bar="front" title="Bring to front">${icon('front')}</button>`;
    bar.innerHTML = h + tail;
    bar.classList.remove('hidden');
    positionBar();
  }
  function selectionScreenRect() {
    const vpr = rect();
    const sx = (x) => vpr.left + view.x + x * view.z, sy = (y) => vpr.top + view.y + y * view.z;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    sel.forEach((id) => {
      const it = item(id);
      if (!it) return;
      let bx;
      if (it.type === 'line') bx = { left: sx(Math.min(it.x1, it.x2)), right: sx(Math.max(it.x1, it.x2)), top: sy(Math.min(it.y1, it.y2)), bottom: sy(Math.max(it.y1, it.y2)) };
      else { const el = elOf(id); if (!el) return; bx = el.getBoundingClientRect(); }
      l = Math.min(l, bx.left); t = Math.min(t, bx.top); r = Math.max(r, bx.right); b = Math.max(b, bx.bottom);
    });
    return l === Infinity ? null : { left: l, top: t, right: r, bottom: b };
  }
  function positionBar() {
    if (!st || !sel.length || st.bar.classList.contains('hidden')) return;
    const r = selectionScreenRect();
    if (!r) return;
    const vr = st.root.getBoundingClientRect();
    const bw = st.bar.offsetWidth, bh = st.bar.offsetHeight;
    let left = (r.left + r.right) / 2 - bw / 2 - vr.left;
    let top = r.top - vr.top - bh - 14;
    if (top < 8) top = r.bottom - vr.top + 14;
    if (top > vr.height - bh - 8) top = Math.max(8, Math.min(vr.height - bh - 8, r.top - vr.top + 8));
    left = N.clamp(left, 8, Math.max(8, vr.width - bw - 8));
    st.bar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  async function onBarClick(e) {
    const b = e.target.closest('[data-bar]');
    if (!b || !sel.length) return;
    const a = b.dataset.bar, v = b.dataset.v;
    if (a === 'dup') return duplicateItems(sel);
    if (a === 'del') return removeItems(sel);
    if (a === 'group') return groupSel();
    if (a === 'ungroup') return ungroupSel();
    if (a === 'front') { bringToFront(sel); return; }
    const it = single();
    if (!it) return;
    if (a === 'color') { S.checkpoint(); it.color = v; S.save(); refreshItem(it.id); renderBar(); }
    else if (a === 'accent') { S.checkpoint(); it.accent = v; S.save(); refreshItem(it.id); renderBar(); }
    else if (a === 'fmt') {
      const ed = elOf(it.id).querySelector('[contenteditable]');
      if (document.activeElement !== ed) {
        ed.focus();
        const range = document.createRange(); range.selectNodeContents(ed);
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
      }
      if (v === 'heading') {
        const blk = (document.queryCommandValue('formatBlock') || '').toLowerCase();
        document.execCommand('formatBlock', false, blk === 'h3' ? 'div' : 'h3');
      } else document.execCommand(v);
    }
    else if (a === 'open') openBoard(it.boardId);
    else if (a === 'open-project') location.hash = '#/p/' + it.projectId;
    else if (a === 'edit-board') { if (await N.ui.editBoard(it.boardId)) { refreshItem(it.id); N.app.refreshHeader(); } }
    else if (a === 'draw') openSketch(it.id);
    else if (a === 'edit-link') {
      const url = await N.ui.prompt('Edit link', it.url, 'https://…');
      if (url) { S.checkpoint(); it.url = normUrl(url); S.save(); refreshItem(it.id); }
    }
    else if (a === 'arrow') { S.checkpoint(); it.arrow = !it.arrow; S.save(); renderLines(); renderBar(); }
  }

  /* ---------------- item operations ---------------- */
  function openBoard(id) { location.hash = '#/b/' + id; }
  function openSketch(id) {
    const it = item(id);
    const bid = st.boardId;
    N.sketch.open(it.paths, (paths) => {
      const b = S.state.boards[bid];
      const cur = b && b.items.find((i) => i.id === id);
      if (!cur) return;
      S.checkpoint(); cur.paths = paths; S.save();
      if (st && st.boardId === bid) refreshItem(id);
    });
  }
  function normUrl(u) { u = u.trim(); return /^[a-z]+:/i.test(u) ? u : 'https://' + u; }

  function bringToFront(ids) {
    S.checkpoint();
    const items = ids.map(item).filter((i) => i && i.type !== 'line').sort((a, b) => (a.z || 0) - (b.z || 0));
    let z = nextZ();
    items.forEach((i) => { i.z = z++; const el = elOf(i.id); if (el) el.style.zIndex = i.z; });
    S.save();
  }
  function groupSel() {
    if (sel.length < 2) return;
    S.checkpoint();
    const gid = N.uid();
    sel.forEach((id) => { item(id).group = gid; });
    S.save();
    applySelection();
    N.ui.toast('Grouped — they now move together');
  }
  function ungroupSel() {
    S.checkpoint();
    sel.forEach((id) => { delete item(id).group; });
    S.save();
    applySelection();
  }
  function removeItems(ids) {
    ids = ids.filter((id) => item(id));
    if (!ids.length) return;
    S.checkpoint();
    resolveLines();
    const gone = new Set(ids);
    const b = board();
    const removed = b.items.filter((i) => gone.has(i.id));
    b.items = b.items.filter((i) => !gone.has(i.id));
    b.items.forEach((l) => { if (l.type === 'line') [1, 2].forEach((k) => { if (l['a' + k] && gone.has(l['a' + k].id)) delete l['a' + k]; }); });
    removed.forEach((it) => { if (it.type === 'board') S.removeBoardTree(it.boardId); });
    // a group of one is not a group
    const counts = {};
    b.items.forEach((i) => { if (i.group) counts[i.group] = (counts[i.group] || 0) + 1; });
    b.items.forEach((i) => { if (i.group && counts[i.group] < 2) delete i.group; });
    S.save();
    sel = [];
    render();
    const label = removed.length > 1 ? `${removed.length} cards deleted` : removed[0].type === 'board' ? 'Board deleted' : 'Card deleted';
    N.ui.toast(label, { label: 'Undo', fn: () => N.app.undo() });
  }
  function duplicateItems(ids) {
    ids = ids.filter((id) => item(id));
    if (!ids.length) return;
    S.checkpoint();
    resolveLines();
    const idMap = {}, groupMap = {};
    ids.forEach((id) => { idMap[id] = N.uid(); });
    let z = nextZ();
    const copies = ids.map((id) => {
      const it = item(id);
      const c = JSON.parse(JSON.stringify(it));
      c.id = idMap[id];
      if (c.group) c.group = groupMap[c.group] || (groupMap[c.group] = N.uid());
      if (c.type === 'line') {
        c.x1 += 24; c.y1 += 24; c.x2 += 24; c.y2 += 24;
        [1, 2].forEach((k) => { const a = c['a' + k]; if (a) { if (idMap[a.id]) a.id = idMap[a.id]; else delete c['a' + k]; } });
      } else { c.x += 24; c.y += 24; c.z = z++; }
      if (c.type === 'board') c.boardId = S.cloneBoardTree(it.boardId, st.boardId);
      return c;
    });
    board().items.push(...copies);
    S.save();
    sel = copies.map((c) => c.id);
    render();
  }
  function moveIntoBoard(ids, targetBoardId) {
    const target = S.state.boards[targetBoardId];
    if (!target) return;
    resolveLines();
    const moving = ids.map(item).filter(Boolean);
    const gone = new Set(moving.map((i) => i.id));
    const b = board();
    b.items = b.items.filter((i) => !gone.has(i.id));
    b.items.forEach((l) => { if (l.type === 'line') [1, 2].forEach((k) => { if (l['a' + k] && gone.has(l['a' + k].id)) delete l['a' + k]; }); });
    // keep their layout, placed to the right of what is already in the target board
    const box = bounds(moving.map((i) => (i.type === 'line' ? i : { ...i, id: '__none' })));
    let ox = 60, oy = 60;
    const others = target.items.filter((i) => i.type !== 'line');
    if (others.length) { ox = Math.max(...others.map((i) => i.x + (i.w || 200))) + 40; oy = Math.min(...others.map((i) => i.y)); }
    const dx = ox - box.x1, dy = oy - box.y1;
    let z = 1 + target.items.reduce((m, i) => Math.max(m, i.z || 0), 0);
    moving.forEach((it) => {
      if (it.type === 'line') { it.x1 += dx; it.x2 += dx; it.y1 += dy; it.y2 += dy; [1, 2].forEach((k) => { if (it['a' + k] && !gone.has(it['a' + k].id)) delete it['a' + k]; }); }
      else { it.x = Math.round(it.x + dx); it.y = Math.round(it.y + dy); it.z = z++; }
      if (it.type === 'board') S.state.boards[it.boardId].parentId = targetBoardId;
      target.items.push(it);
    });
    S.save();
    sel = [];
    render();
    N.ui.toast(`Moved ${moving.length > 1 ? moving.length + ' cards' : ''} to "${target.name}"`.replace('  ', ' '), { label: 'Undo', fn: () => N.app.undo() });
  }

  function nextSpot(w = 240, h = 160) {
    const r = rect();
    const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    const off = (addCount++ % 6) * GRID;
    return { x: Math.round(c.x - w / 2 + off), y: Math.round(c.y - h / 2 + off) };
  }

  async function addItem(type, at) {
    const sizes = { note: [260, 120], sticky: [200, 200], todo: [260, 160], board: [120, 150], link: [280, 110], image: [300, 200], sketch: [320, 213], project: [280, 140], line: [180, 40] };
    const [dw, dh] = sizes[type] || [240, 160];
    const p = at ? { x: Math.round(at.x - dw / 2), y: Math.round(at.y - 20) } : nextSpot(dw, dh);
    const it = { id: N.uid(), type, x: p.x, y: p.y, w: dw };
    switch (type) {
      case 'note': it.html = ''; break;
      case 'sticky': it.h = 200; it.color = 'yellow'; it.text = ''; break;
      case 'todo': it.title = ''; it.items = [{ id: N.uid(), text: '', done: false }]; break;
      case 'sketch': it.h = 213; it.paths = []; break;
      case 'line': Object.assign(it, { x1: p.x, y1: p.y + 30, x2: p.x + 180, y2: p.y, arrow: true }); delete it.x; delete it.y; delete it.w; break;
      case 'link': {
        const url = await N.ui.prompt('Add a link', '', 'https://example.com', 'Add');
        if (!url || !st) return;
        it.url = normUrl(url); it.title = '';
        break;
      }
      case 'image': {
        const files = await N.ui.pickFile('image/*', true);
        if (!files.length || !st) return;
        return addImages(files, at);
      }
      case 'project': {
        const pid = await N.projects.pick();
        if (!pid || !st) return;
        it.projectId = pid;
        break;
      }
    }
    S.checkpoint();
    if (type === 'board') {
      const bid = N.uid();
      S.state.boards[bid] = { id: bid, name: 'New board', icon: 'folder', color: N.pick(N.BOARD_COLORS), parentId: st.boardId, items: [], created: Date.now() };
      it.boardId = bid;
    }
    it.z = type === 'line' ? 0 : nextZ();
    board().items.push(it);
    S.save();
    sel = [it.id];
    render();
    if (view.z < 0.6) centerOn(it.id); // zoomed far out (e.g. phone overview): bring the new card into reach
    const el = elOf(it.id);
    if (type === 'sketch') openSketch(it.id);
    else if (el) {
      const ed = el.querySelector(type === 'todo' ? '.todo-title' : '[contenteditable]');
      if (ed && type !== 'link' && type !== 'image') {
        ed.focus();
        if (type === 'board') { const rg = document.createRange(); rg.selectNodeContents(ed); const s = window.getSelection(); s.removeAllRanges(); s.addRange(rg); }
      }
    }
  }

  async function addImages(files, at) {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const loaded = [];
    for (const f of imgs) {
      try { loaded.push(await N.ui.readImage(f)); } catch (e) { N.ui.toast('Could not read ' + f.name); }
    }
    if (!st || !loaded.length) return;
    S.checkpoint();
    const base = at ? { x: at.x - 150, y: at.y - 100 } : nextSpot(300, 200);
    const added = [];
    loaded.forEach((img, i) => {
      const it = { id: N.uid(), type: 'image', x: Math.round(base.x + i * 30), y: Math.round(base.y + i * 30), w: Math.min(320, img.w), z: nextZ(), src: img.src, caption: '' };
      board().items.push(it);
      added.push(it.id);
    });
    S.save();
    sel = added;
    render();
  }

  /* ---------------- pointer handling ---------------- */
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      if (gesture && gesture.type === 'drag') S.save();
      endMarquee();
      const [a, b] = [...pointers.values()];
      gesture = { type: 'pinch', d: Math.max(10, dist(a, b)), z: view.z, m: mid(a, b), vx: view.x, vy: view.y };
      clearDropTarget();
      return;
    }
    if (pointers.size > 2) return;
    const t = e.target;
    if (e.button === 1 || spaceDown) { e.preventDefault(); gesture = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; return; }
    const handle = t.closest('[data-handle]');
    const host = t.closest('.item, .line');
    if (handle) {
      const id = handle.dataset.id || (host && host.dataset.id);
      const it = id && item(id);
      if (!it) return;
      e.preventDefault();
      S.checkpoint();
      gesture = { type: handle.dataset.handle, id: it.id, sx: e.clientX, sy: e.clientY, ow: it.w, oh: it.h || (host && host.offsetHeight), el: host };
      document.body.classList.add('is-dragging');
      return;
    }
    if (host) {
      const ed = t.closest('[contenteditable]');
      if (ed && (document.activeElement === ed || ed.contains(document.activeElement))) return; // editing text
      if (t.closest('button, a, input, select, textarea')) return;
      gesture = { type: 'press', id: host.dataset.id, sx: e.clientX, sy: e.clientY, el: host, target: t, pointerType: e.pointerType, shift: e.shiftKey || e.metaKey || e.ctrlKey };
      return;
    }
    // empty canvas
    if (document.activeElement && st.itemsEl.contains(document.activeElement)) document.activeElement.blur();
    if (e.shiftKey || mode === 'select') {
      const base = e.shiftKey ? [...sel] : [];
      if (!e.shiftKey) setSel([]);
      gesture = { type: 'marquee', sx: e.clientX, sy: e.clientY, base, moved: false };
      return;
    }
    setSel([]);
    gesture = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  }

  function startDrag(it) {
    let ids = isSel(it.id) ? expand(sel) : expand(gesture.shift ? [...sel, it.id] : [it.id]);
    setSel(ids);
    if (ids.length === 1 && it.type === 'line') { delete it.a1; delete it.a2; }
    gesture.type = 'drag';
    gesture.orig = ids.map((id) => { const o = item(id); return o.type === 'line' ? { id, line: true, x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2 } : { id, x: o.x, y: o.y }; });
    const cards = ids.map(item).filter((o) => o.type !== 'line').sort((a, b) => (a.z || 0) - (b.z || 0));
    let z = nextZ();
    cards.forEach((o) => { o.z = z++; const el = elOf(o.id); if (el) { el.style.zIndex = o.z; el.classList.add('dragging'); } });
  }

  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const m = mid(a, b), r = rect();
      const nz = N.clamp(gesture.z * (dist(a, b) / gesture.d), 0.15, 3);
      const wx = (gesture.m.x - r.left - gesture.vx) / gesture.z, wy = (gesture.m.y - r.top - gesture.vy) / gesture.z;
      view.z = nz;
      view.x = m.x - r.left - wx * nz;
      view.y = m.y - r.top - wy * nz;
      applyView();
      return;
    }
    const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
    if (gesture.type === 'press') {
      if (Math.hypot(dx, dy) < (gesture.pointerType === 'mouse' ? 4 : 8)) return;
      const it = item(gesture.id);
      if (!it) { gesture = null; return; }
      S.checkpoint();
      if (document.activeElement && st.itemsEl.contains(document.activeElement)) document.activeElement.blur();
      window.getSelection() && window.getSelection().removeAllRanges();
      document.body.classList.add('is-dragging');
      startDrag(it);
    }
    const it = gesture.id && item(gesture.id);
    switch (gesture.type) {
      case 'drag': {
        const mx = dx / view.z, my = dy / view.z;
        gesture.orig.forEach((o) => {
          const t = item(o.id);
          if (!t) return;
          if (o.line) {
            if (!t.a1) { t.x1 = Math.round(o.x1 + mx); t.y1 = Math.round(o.y1 + my); }
            if (!t.a2) { t.x2 = Math.round(o.x2 + mx); t.y2 = Math.round(o.y2 + my); }
          } else {
            t.x = Math.round(o.x + mx); t.y = Math.round(o.y + my);
            const el = elOf(t.id);
            if (el) { el.style.left = t.x + 'px'; el.style.top = t.y + 'px'; }
          }
        });
        renderLines();
        positionBar();
        updateDropTarget(e.clientX, e.clientY);
        break;
      }
      case 'resize': {
        const [mw, mh] = MIN[it.type] || [100, 60];
        it.w = Math.round(Math.max(mw, gesture.ow + dx / view.z));
        gesture.el.style.width = it.w + 'px';
        if (HAS_H[it.type]) { it.h = Math.round(Math.max(mh, gesture.oh + dy / view.z)); gesture.el.style.height = it.h + 'px'; }
        renderLines();
        positionBar();
        break;
      }
      case 'p1': case 'p2': {
        const k = gesture.type[1];
        const w = toWorld(e.clientX, e.clientY);
        const s = findSnap(w);
        snapView = s ? { id: s.id, fx: s.snap ? s.fx : null, fy: s.snap ? s.fy : null } : null;
        if (s && s.snap) { it['x' + k] = Math.round(s.x); it['y' + k] = Math.round(s.y); it['a' + k] = { id: s.id, fx: s.fx, fy: s.fy }; }
        else { it['x' + k] = Math.round(w.x); it['y' + k] = Math.round(w.y); delete it['a' + k]; }
        renderLines();
        positionBar();
        break;
      }
      case 'marquee': {
        if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
        gesture.moved = true;
        const r = rect();
        const x1 = Math.min(gesture.sx, e.clientX), y1 = Math.min(gesture.sy, e.clientY), x2 = Math.max(gesture.sx, e.clientX), y2 = Math.max(gesture.sy, e.clientY);
        Object.assign(st.marquee.style, { left: x1 - r.left + 'px', top: y1 - r.top + 'px', width: x2 - x1 + 'px', height: y2 - y1 + 'px' });
        st.marquee.classList.remove('hidden');
        const a = toWorld(x1, y1), b = toWorld(x2, y2);
        const hits = board().items.filter((i) => { const bx = itemBox(i); return bx.x1 < b.x && bx.x2 > a.x && bx.y1 < b.y && bx.y2 > a.y; }).map((i) => i.id);
        setSel(expand([...gesture.base, ...hits]));
        break;
      }
      case 'pan':
        view.x = gesture.vx + dx; view.y = gesture.vy + dy;
        applyView();
        break;
    }
  }

  function onUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.type === 'pinch') { if (pointers.size === 0) gesture = null; return; }
    const g = gesture;
    gesture = null;
    document.body.classList.remove('is-dragging');
    st.itemsEl.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    if (g.type === 'press') {
      const it = item(g.id);
      if (!it) return;
      if (g.shift) {
        const ids = expand([g.id]);
        setSel(ids.every(isSel) ? sel.filter((id) => !ids.includes(id)) : [...sel, ...ids]);
        return;
      }
      setSel(expand([g.id]));
      if (g.target.closest('.board-open')) openBoard(it.boardId);
      else if (g.target.closest('.open-project')) location.hash = '#/p/' + it.projectId;
    } else if (g.type === 'drag') {
      const target = st.root.querySelector('.drop-target');
      clearDropTarget();
      if (target) {
        const tItem = item(target.dataset.id);
        if (tItem && tItem.type === 'board' && !isSel(tItem.id)) return moveIntoBoard(sel, tItem.boardId);
      }
      S.save();
    } else if (g.type === 'marquee') {
      endMarquee();
    } else if (g.type === 'p1' || g.type === 'p2') {
      snapView = null;
      renderOverlay();
      S.save();
    } else if (g.type !== 'pan') {
      S.save();
    }
  }
  function onCancel(e) {
    pointers.delete(e.pointerId);
    if (gesture && !['pinch', 'press', 'pan', 'marquee'].includes(gesture.type)) S.save();
    gesture = null;
    snapView = null;
    endMarquee();
    clearDropTarget();
    if (st) st.itemsEl.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    document.body.classList.remove('is-dragging');
  }
  function endMarquee() { if (st) st.marquee.classList.add('hidden'); }

  function updateDropTarget(cx, cy) {
    const els = document.elementsFromPoint(cx, cy);
    const tile = els.find((el) => el.classList && el.classList.contains('item-board') && !isSel(el.dataset.id));
    st.root.querySelectorAll('.drop-target').forEach((x) => { if (x !== tile) x.classList.remove('drop-target'); });
    if (tile) tile.classList.add('drop-target');
  }
  function clearDropTarget() { st && st.root.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target')); }

  function onWheel(e) {
    if (e.target.closest('.item') && !(e.ctrlKey || e.metaKey)) {
      const sc = e.target.closest('.note-body, .todo-list, .sticky-body');
      if (sc && sc.scrollHeight > sc.clientHeight) return;
    }
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)));
    else {
      const k = e.deltaMode ? 30 : 1;
      view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
      view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
      applyView();
    }
  }

  function onDblClick(e) {
    const host = e.target.closest('.item');
    if (host) {
      const it = item(host.dataset.id);
      if (it && it.type === 'sketch') openSketch(it.id);
      return;
    }
    if (e.target.closest('.line')) return;
    addItem('note', toWorld(e.clientX, e.clientY));
  }
  function onContext(e) {
    const host = e.target.closest('.item, .line');
    if (!host) return;
    if (e.target.closest('[contenteditable]') && document.activeElement === e.target.closest('[contenteditable]')) return;
    e.preventDefault();
    if (!isSel(host.dataset.id)) setSel(expand([host.dataset.id]));
  }
  function onDrop(e) {
    e.preventDefault();
    const files = [...(e.dataTransfer.files || [])];
    const at = toWorld(e.clientX, e.clientY);
    if (files.length) return addImages(files, at);
    const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (url && /^https?:\/\//i.test(url.trim())) addLinkDirect(url.trim(), at);
  }
  function addLinkDirect(url, at) {
    const p = at ? { x: at.x - 140, y: at.y - 40 } : nextSpot(280, 110);
    S.checkpoint();
    const it = { id: N.uid(), type: 'link', x: Math.round(p.x), y: Math.round(p.y), w: 280, z: nextZ(), url, title: '' };
    board().items.push(it);
    S.save(); sel = [it.id]; render();
  }

  /* ---------------- toolbar: click or drag to place ---------------- */
  function onToolDown(e) {
    const type = e.currentTarget.dataset.tool;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let ghost = null;
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
        ghost = document.createElement('div');
        ghost.className = 'tool-ghost';
        ghost.innerHTML = icon(TOOLS.find((t) => t.type === type).icon);
        document.body.appendChild(ghost);
      }
      if (ghost) ghost.style.transform = `translate(${ev.clientX - 28}px, ${ev.clientY - 28}px)`;
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!st) { ghost && ghost.remove(); return; }
      if (ghost) {
        ghost.remove();
        const r = rect();
        if (ev.type === 'pointerup' && ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom) addItem(type, toWorld(ev.clientX, ev.clientY));
      } else if (ev.type === 'pointerup') addItem(type);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function onZoomClick(e) {
    const b = e.target.closest('[data-z]');
    if (!b) return;
    const r = rect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (b.dataset.z === 'in') zoomAt(cx, cy, view.z * 1.25);
    if (b.dataset.z === 'out') zoomAt(cx, cy, view.z / 1.25);
    if (b.dataset.z === 'reset') zoomAt(cx, cy, 1);
    if (b.dataset.z === 'fit') fitView(false);
  }

  /* ---------------- text editing ---------------- */
  function onFocusIn(e) {
    const ed = e.target.closest('[contenteditable]');
    if (!ed) return;
    S.beginEdit();
    const host = ed.closest('.item');
    if (host) setSel([host.dataset.id]); // edit this card on its own, even inside a group
  }
  function onFocusOut(e) {
    const ed = e.target.closest('[contenteditable]');
    if (!ed) return;
    if (ed.dataset.field === 'name') {
      const host = ed.closest('.item');
      const it = host && item(host.dataset.id);
      if (it && !ed.innerText.trim()) { ed.textContent = S.state.boards[it.boardId].name; }
    }
  }
  function onInput(e) {
    const ed = e.target.closest('[contenteditable]');
    if (!ed) return;
    const host = ed.closest('.item');
    const it = host && item(host.dataset.id);
    if (!it) return;
    S.touchEdit();
    const f = ed.dataset.field;
    if (f === 'html') {
      if (!ed.textContent.trim() && !ed.querySelector('li')) { if (ed.innerHTML !== '') ed.innerHTML = ''; }
      it.html = ed.innerHTML;
    } else if (f === 'sub') {
      const s = it.items.find((x) => x.id === ed.closest('[data-sub]').dataset.sub);
      if (s) s.text = ed.innerText.replace(/\n+$/, '');
    } else if (f === 'name') {
      S.state.boards[it.boardId].name = ed.innerText.trim() || 'Untitled';
    } else {
      it[f] = ed.innerText.replace(/\n$/, '');
      if (!ed.innerText.trim() && ed.innerHTML !== '') ed.innerHTML = '';
    }
    S.save();
    renderLines(); // card height may have changed: keep attached arrows on its edge
    positionBar();
  }
  function onItemKey(e) {
    const ed = e.target.closest('[contenteditable]');
    if (!ed) return;
    const host = ed.closest('.item');
    const it = item(host.dataset.id);
    if (e.key === 'Escape') { ed.blur(); setSel([it.id]); return; }
    const f = ed.dataset.field;
    if (f === 'sub') {
      const row = ed.closest('[data-sub]');
      const idx = it.items.findIndex((x) => x.id === row.dataset.sub);
      if (e.key === 'Enter') {
        e.preventDefault();
        S.checkpoint();
        const n = { id: N.uid(), text: '', done: false };
        it.items.splice(idx + 1, 0, n);
        S.save();
        const el = refreshItem(it.id);
        el.querySelector(`[data-sub="${n.id}"] .todo-text`).focus();
      } else if (e.key === 'Backspace' && !ed.innerText.trim() && it.items.length > 1) {
        e.preventDefault();
        S.checkpoint();
        it.items.splice(idx, 1);
        S.save();
        const el = refreshItem(it.id);
        const prev = el.querySelectorAll('.todo-text')[Math.max(0, idx - 1)];
        if (prev) { prev.focus(); placeCaretEnd(prev); }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const list = [...host.querySelectorAll('.todo-text')];
        const t = list[list.indexOf(ed) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (t) { e.preventDefault(); t.focus(); placeCaretEnd(t); }
      }
    } else if (f === 'title' && it.type === 'todo' && e.key === 'Enter') {
      e.preventDefault();
      const first = host.querySelector('.todo-text');
      if (first) { first.focus(); placeCaretEnd(first); }
    } else if ((f === 'name' || f === 'title' || f === 'caption') && e.key === 'Enter') {
      e.preventDefault();
      ed.blur();
      if (f === 'name') N.app.refreshHeader();
    }
  }
  function placeCaretEnd(el) {
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function onItemPaste(e) {
    const ed = e.target.closest('[contenteditable]');
    if (!ed) return;
    e.stopPropagation();
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    document.execCommand('insertText', false, text);
  }
  function onItemClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const host = b.closest('.item');
    const it = item(host.dataset.id);
    setSel([it.id]);
    if (b.dataset.act === 'toggle') {
      const s = it.items.find((x) => x.id === b.closest('[data-sub]').dataset.sub);
      S.checkpoint(); s.done = !s.done; S.save();
      refreshItem(it.id);
    } else if (b.dataset.act === 'add-sub') {
      S.checkpoint();
      const n = { id: N.uid(), text: '', done: false };
      it.items.push(n);
      S.save();
      const el = refreshItem(it.id);
      el.querySelector(`[data-sub="${n.id}"] .todo-text`).focus();
    }
  }

  function onPaste(e) {
    if (!st || document.querySelector('.modal-wrap, .sketch-editor')) return;
    const a = document.activeElement;
    if (a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName))) return;
    const files = [...(e.clipboardData.files || [])];
    if (files.some((f) => f.type.startsWith('image/'))) { e.preventDefault(); addImages(files); return; }
    const text = (e.clipboardData.getData('text/plain') || '').trim();
    if (!text) return;
    e.preventDefault();
    if (/^https?:\/\/\S+$/i.test(text)) return addLinkDirect(text);
    const p = nextSpot(260, 120);
    S.checkpoint();
    const it = { id: N.uid(), type: 'note', x: p.x, y: p.y, w: 260, z: nextZ(), html: esc(text).replace(/\n/g, '<br>') };
    board().items.push(it);
    S.save(); sel = [it.id]; render();
  }

  function onKey(e) {
    if (!st || document.querySelector('.modal-wrap, .sketch-editor, .sheet-wrap, .drawer-wrap')) return;
    const a = document.activeElement;
    if (a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName))) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { if (!spaceDown) { spaceDown = true; st.root.classList.add('space-pan'); } e.preventDefault(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); removeItems(sel); }
    else if (mod && k === 'd' && sel.length) { e.preventDefault(); duplicateItems(sel); }
    else if (mod && k === 'a') { e.preventDefault(); setSel(board().items.map((i) => i.id)); }
    else if (mod && k === 'g' && e.shiftKey) { e.preventDefault(); if (sel.length) ungroupSel(); }
    else if (mod && k === 'g') { e.preventDefault(); groupSel(); }
    else if (e.key === 'Escape') setSel([]);
    else if (e.key.startsWith('Arrow') && sel.length && !mod) {
      e.preventDefault();
      const step = e.shiftKey ? 24 : 4;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      S.checkpoint();
      sel.forEach((id) => {
        const t = item(id);
        if (t.type === 'line') { if (!t.a1) { t.x1 += dx; t.y1 += dy; } if (!t.a2) { t.x2 += dx; t.y2 += dy; } }
        else { t.x += dx; t.y += dy; const el = elOf(id); if (el) { el.style.left = t.x + 'px'; el.style.top = t.y + 'px'; } }
      });
      S.save(); renderLines(); positionBar();
    }
    else if (e.key === 'Enter' && single()) {
      const it = single();
      if (it.type === 'board') openBoard(it.boardId);
      else if (it.type === 'sketch') openSketch(it.id);
      else { const el = elOf(it.id), ed = el && el.querySelector('[contenteditable]'); if (ed) { e.preventDefault(); ed.focus(); placeCaretEnd(ed); } }
    }
    else if (!mod && (e.key === '=' || e.key === '+')) onZoomClick({ target: st.root.querySelector('[data-z="in"]') });
    else if (!mod && e.key === '-') onZoomClick({ target: st.root.querySelector('[data-z="out"]') });
    else if (!mod && e.key === '0') onZoomClick({ target: st.root.querySelector('[data-z="fit"]') });
    else if (!mod && !e.altKey && k === 'h') setMode('pan');
    else if (!mod && !e.altKey && k === 'v') setMode('select');
    else if (!mod && !e.altKey) {
      const map = { n: 'note', s: 'sticky', t: 'todo', b: 'board', d: 'sketch', a: 'line' };
      if (map[k]) { e.preventDefault(); addItem(map[k]); }
    }
  }
})();
