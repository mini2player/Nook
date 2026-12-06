/* Nook — app shell: routing, header, search, settings */
(function () {
  const N = window.Nook, S = N.store, icon = N.icon, esc = N.esc;
  const A = (N.app = {});
  const view = document.getElementById('view');
  const topbar = document.getElementById('topbar');
  const tabbar = document.getElementById('tabbar');
  let route = { kind: 'b', id: 'root' };

  function parse() {
    const h = location.hash.replace(/^#\/?/, '');
    const [kind, id] = h.split('/');
    if (kind === 'b' && id) return { kind: 'b', id };
    if (kind === 'p' && id) return { kind: 'p', id };
    if (kind === 'projects') return { kind: 'projects' };
    if (kind === 'tasks') return { kind: 'tasks' };
    if (kind === 'team') return { kind: 'team' };
    if (kind === 'install') return { kind: 'install' };
    return { kind: 'b', id: S.state.rootBoardId };
  }

  function render() {
    route = parse();
    N.canvas.unmount();
    N.projects.unmount();
    N.team.unmount();
    document.querySelectorAll('.drawer-wrap').forEach((d) => d.remove());
    document.body.dataset.route = route.kind;
    if (route.kind === 'b') N.canvas.mount(view, route.id);
    else if (route.kind === 'p') N.projects.renderProject(view, route.id);
    else if (route.kind === 'projects') N.projects.renderList(view);
    else if (route.kind === 'tasks') N.projects.renderTasks(view);
    else if (route.kind === 'team') N.team.render(view);
    else if (route.kind === 'install') N.install.render(view);
    A.refreshHeader();
  }
  A.rerender = render;

  /* ---------------- header + tabs ---------------- */
  const TABS = [
    { kind: 'b', label: 'Boards', icon: 'board', href: '#/b/root' },
    { kind: 'tasks', label: 'My tasks', icon: 'tasks', href: '#/tasks' },
    { kind: 'projects', label: 'Projects', icon: 'project', href: '#/projects' },
    { kind: 'team', label: 'Team', icon: 'users', href: '#/team' },
  ];
  const activeTab = () => (route.kind === 'p' ? 'projects' : route.kind);

  function crumbs() {
    if (route.kind === 'b') {
      const path = S.boardPath(route.id);
      return path.map((b, i) => i === path.length - 1
        ? `<span class="crumb current">${i === 0 ? icon('home') : ''}<span>${esc(b.name)}</span></span>`
        : `<a class="crumb" href="#/b/${b.id}">${i === 0 ? icon('home') : ''}<span>${esc(b.name)}</span></a><span class="crumb-sep">/</span>`).join('');
    }
    if (route.kind === 'p') {
      const p = S.state.projects[route.id];
      return `<a class="crumb" href="#/projects">${icon('project')}<span>Projects</span></a><span class="crumb-sep">/</span><span class="crumb current"><span>${esc(p ? p.name : '')}</span></span>`;
    }
    if (route.kind === 'projects') return `<span class="crumb current">${icon('project')}<span>Projects</span></span>`;
    if (route.kind === 'team') return `<span class="crumb current">${icon('users')}<span>Team</span></span>`;
    if (route.kind === 'install') return `<span class="crumb current">${icon('install')}<span>Get the app</span></span>`;
    return `<span class="crumb current">${icon('tasks')}<span>My tasks</span></span>`;
  }

  A.refreshHeader = function () {
    const tab = activeTab();
    const theme = S.state.settings.theme;
    topbar.innerHTML = `
      <a class="brand" href="#/b/root" title="Home"><span class="logo">${icon('board')}</span><span class="brand-name">Nook</span></a>
      <nav class="tabs">${TABS.map((t) => `<a href="${t.href}" class="tab ${tab === t.kind ? 'on' : ''}">${icon(t.icon)}<span>${t.label}</span></a>`).join('')}</nav>
      <div class="crumbs">${crumbs()}</div>
      <div class="top-actions">
        <button class="icon-btn" data-act="undo" title="Undo (Ctrl+Z)" ${S.undoStack.length ? '' : 'disabled'}>${icon('undo')}</button>
        <button class="icon-btn hide-sm" data-act="redo" title="Redo (Ctrl+Shift+Z)" ${S.redoStack.length ? '' : 'disabled'}>${icon('redo')}</button>
        ${N.install.standalone() || route.kind === 'install' ? '' : `<button class="icon-btn get-app-btn" data-act="get-app" title="Install Nook on your phone or computer">${icon('install')}</button>`}
        ${N.sync.buttonHTML()}
        <button class="icon-btn" data-act="search" title="Search (Ctrl+K)">${icon('search')}</button>
        <button class="icon-btn hide-sm" data-act="theme" title="Toggle theme">${icon(theme === 'light' ? 'moon' : 'sun')}</button>
        <button class="icon-btn" data-act="settings" title="Settings">${icon('settings')}</button>
      </div>`;
    tabbar.innerHTML = TABS.map((t) => `<a href="${t.href}" class="${tab === t.kind ? 'on' : ''}">${icon(t.icon)}<span>${t.label}</span></a>`).join('')
      + `<button data-act="search">${icon('search')}<span>Search</span></button>`;
    document.title = (route.kind === 'b' ? (S.state.boards[route.id] || {}).name : route.kind === 'p' ? (S.state.projects[route.id] || {}).name : route.kind === 'tasks' ? 'My tasks' : route.kind === 'team' ? 'Team' : route.kind === 'install' ? 'Get the app' : 'Projects') + ' · Nook';
  };

  function onHeaderClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'undo') A.undo();
    if (a === 'redo') A.redo();
    if (a === 'search') openSearch();
    if (a === 'settings') openSettings();
    if (a === 'account') N.sync.openAccount();
    if (a === 'get-app') location.hash = '#/install';
    if (a === 'theme') { S.state.settings.theme = S.state.settings.theme === 'light' ? 'dark' : 'light'; S.save(); applyTheme(); A.refreshHeader(); }
  }
  topbar.addEventListener('click', onHeaderClick);
  tabbar.addEventListener('click', onHeaderClick);

  A.undo = () => { if (S.undo()) render(); else N.ui.toast('Nothing to undo'); };
  A.redo = () => { if (S.redo()) render(); };

  function applyTheme() {
    const t = S.state.settings.theme || 'dark';
    const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#1b1b1d' : '#f3f1ec';
  }

  /* ---------------- search ---------------- */
  function buildIndex() {
    const out = [];
    Object.values(S.state.boards).forEach((b) => {
      out.push({ kind: 'Board', icon: b.icon, title: b.name, sub: S.boardPath(b.id).slice(0, -1).map((x) => x.name).join(' / ') || 'Top level', go: () => (location.hash = '#/b/' + b.id) });
      b.items.forEach((it) => {
        let text = '', ic = it.type;
        if (it.type === 'note') text = N.textOf(it.html);
        else if (it.type === 'sticky') text = it.text;
        else if (it.type === 'todo') text = [it.title, ...it.items.map((x) => x.text)].join(' · ');
        else if (it.type === 'link') text = [it.title, it.url].filter(Boolean).join(' — ');
        else if (it.type === 'image') text = it.caption;
        else return;
        if (!text || !text.trim()) return;
        out.push({ kind: it.type[0].toUpperCase() + it.type.slice(1), icon: ic, title: text.trim().slice(0, 140), sub: 'in ' + b.name, go: () => N.canvas.focusItem(b.id, it.id) });
      });
    });
    S.projectList().forEach((p) => {
      out.push({ kind: 'Project', icon: 'project', title: p.name, sub: `${S.projectStats(p).pct}% complete`, go: () => (location.hash = '#/p/' + p.id) });
      p.tasks.forEach((t) => out.push({ kind: 'Task', icon: 'check', title: t.title, sub: p.name + (t.notes ? ' · ' + t.notes.slice(0, 60) : ''), extra: t.notes, done: t.status === 'done', go: () => { location.hash = '#/p/' + p.id; setTimeout(() => N.projects.openTask(p.id, t.id), 60); } }));
    });
    return out;
  }
  function openSearch() {
    if (document.querySelector('.search-modal')) return;
    const index = buildIndex();
    let results = [], active = 0;
    const m = N.ui.modal({
      cls: 'search-modal',
      body: `<div class="search-box">${icon('search')}<input class="search-input" placeholder="Search boards, notes, tasks…" autocomplete="off"><kbd>Esc</kbd></div><div class="search-results"></div>`,
    });
    const input = m.el.querySelector('input'), list = m.el.querySelector('.search-results');
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      results = q ? index.filter((r) => (r.title + ' ' + (r.extra || '') + ' ' + r.sub).toLowerCase().includes(q)).slice(0, 40) : index.filter((r) => r.kind === 'Board' || r.kind === 'Project').slice(0, 12);
      active = Math.min(active, Math.max(0, results.length - 1));
      list.innerHTML = results.length ? results.map((r, i) => `<button class="sr ${i === active ? 'on' : ''} ${r.done ? 'done' : ''}" data-i="${i}"><span class="sr-ic">${icon(r.icon)}</span><span class="sr-main"><span class="sr-title">${esc(r.title)}</span><span class="sr-sub">${esc(r.kind)} · ${esc(r.sub)}</span></span></button>`).join('')
        : `<p class="muted pad">No results for “${esc(input.value)}”</p>`;
    };
    input.addEventListener('input', () => { active = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(results.length - 1, active + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); draw(); }
      if (e.key === 'Enter' && results[active]) { m.close(); results[active].go(); }
    });
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { m.close(); results[+b.dataset.i].go(); } });
    draw();
    setTimeout(() => input.focus(), 30);
  }

  /* ---------------- settings ---------------- */
  function openSettings() {
    const theme = S.state.settings.theme || 'dark';
    const size = new Blob([JSON.stringify(S.state)]).size;
    const nBoards = Object.keys(S.state.boards).length;
    const nCards = Object.values(S.state.boards).reduce((n, b) => n + b.items.length, 0);
    const nTasks = S.projectList().reduce((n, p) => n + p.tasks.length, 0);
    const standalone = N.install.standalone();
    const m = N.ui.modal({
      title: 'Settings',
      cls: 'settings-modal',
      body: `
        ${N.sync.enabled ? `<div class="field"><span>Account &amp; sync</span><button class="btn" data-act="account">${icon('cloud')}<span>${N.sync.session ? esc(N.sync.session.user.email) : 'Sign in to sync across devices'}</span></button></div>` : ''}
        <div class="field"><span>Theme</span><div class="seg full">${[['dark', 'Dark'], ['light', 'Light'], ['system', 'System']].map(([k, l]) => `<button data-theme="${k}" class="${theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        ${standalone ? '' : `<div class="field"><span>Install</span>
          <div class="btn-row">${N.install.prompt ? `<button class="btn primary" data-act="install">${icon('install')}<span>Install Nook</span></button>` : ''}<button class="btn" data-act="get-app">${icon('phone')}<span>Get the app for iPhone &amp; Android</span></button></div></div>`}
        <div class="field"><span>Backup</span>
          <div class="btn-row"><button class="btn" data-act="export">${icon('download')}<span>Export backup</span></button><button class="btn" data-act="import">${icon('upload')}<span>Import backup</span></button></div>
          <p class="muted small">Everything is saved on this device (${nBoards} boards, ${nCards} cards, ${nTasks} tasks · ${(size / 1024).toFixed(0)} KB). Export a backup to move it to another device.</p></div>
        <div class="field"><span>Data</span><div class="btn-row"><button class="btn" data-act="demo">Restore demo content</button><button class="btn danger" data-act="erase">Erase everything</button></div></div>
        <div class="field"><span>Shortcuts</span><div class="shortcuts">
          <div><kbd>N</kbd> note <kbd>S</kbd> sticky <kbd>T</kbd> to-do <kbd>B</kbd> board <kbd>D</kbd> sketch</div>
          <div><kbd>Del</kbd> delete card · <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicate · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo</div>
          <div><kbd>V</kbd> select mode · <kbd>H</kbd> hand mode · <kbd>Shift</kbd>+drag select · <kbd>Ctrl</kbd>+<kbd>G</kbd> group · <kbd>Space</kbd>+drag pan</div>
          <div><kbd>Ctrl</kbd>+<kbd>K</kbd> search · <kbd>0</kbd> fit board · <kbd>+</kbd>/<kbd>-</kbd> zoom</div></div></div>`,
    });
    m.el.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-theme]');
      if (t) {
        S.state.settings.theme = t.dataset.theme; S.save(); applyTheme(); A.refreshHeader();
        m.el.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('on', x === t));
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      if (a === 'account') { m.close(); N.sync.openAccount(); return; }
      if (a === 'install') { m.close(); N.install.run(); }
      if (a === 'get-app') { m.close(); location.hash = '#/install'; }
      if (a === 'export') N.ui.download(`nook-backup-${N.isoDate()}.json`, JSON.stringify(S.state));
      if (a === 'import') {
        const [file] = await N.ui.pickFile('application/json,.json');
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!data.boards || !data.rootBoardId) throw new Error('bad');
          if (!(await N.ui.confirm('Importing replaces everything currently in Nook on this device.', 'Replace', true))) return;
          await S.replaceAll(data);
          m.close(); location.hash = '#/b/' + S.state.rootBoardId; render(); applyTheme();
          N.ui.toast('Backup imported');
        } catch (err) { N.ui.toast('That file is not a Nook backup'); }
      }
      if (a === 'demo') {
        if (!(await N.ui.confirm('Replace your current content with the demo boards and projects?', 'Replace'))) return;
        await S.resetDemo(); m.close(); location.hash = '#/b/root'; render();
      }
      if (a === 'erase') {
        if (!(await N.ui.confirm('Erase all boards, notes, projects and tasks on this device? You can undo right after.', 'Erase everything'))) return;
        await S.eraseAll(); m.close(); location.hash = '#/b/root'; render();
        N.ui.toast('Everything erased', { label: 'Undo', fn: () => A.undo() });
      }
    });
  }

  /* ---------------- global keys ---------------- */
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === 'k') { e.preventDefault(); openSearch(); return; }
    if (document.querySelector('.modal-wrap, .sketch-editor')) return;
    const a = document.activeElement;
    const editing = a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    if (editing) return; // native text undo
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); A.undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); A.redo(); }
  });

  /* ---------------- boot ---------------- */
  window.addEventListener('hashchange', render);
  N.on('save-error', () => N.ui.toast('Storage is full — export a backup and remove large images'));

  S.init().then(() => {
    applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
    render();
    N.sync.start();
    // keep undo/redo buttons in sync without re-rendering views
    setInterval(() => {
      const u = topbar.querySelector('[data-act="undo"]'), r = topbar.querySelector('[data-act="redo"]');
      if (u) u.disabled = !S.undoStack.length;
      if (r) r.disabled = !S.redoStack.length;
    }, 400);
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
