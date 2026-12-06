/* Nook — state, persistence (IndexedDB with localStorage fallback), undo/redo */
(function () {
  const N = window.Nook;
  const DB = 'nook', OS = 'kv', KEY = 'state', LS = 'nook-state';

  function openDB() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(OS);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  let dbp = null;
  const db = () => (dbp = dbp || openDB());

  async function load() {
    try {
      const d = await db();
      const v = await new Promise((res, rej) => {
        const q = d.transaction(OS).objectStore(OS).get(KEY);
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
      if (v) return typeof v === 'string' ? JSON.parse(v) : v;
    } catch (e) { /* fall through */ }
    try { const s = localStorage.getItem(LS); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }

  async function write(json) {
    try {
      const d = await db();
      await new Promise((res, rej) => {
        const tx = d.transaction(OS, 'readwrite');
        tx.objectStore(OS).put(json, KEY);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
    } catch (e) {
      try { localStorage.setItem(LS, json); } catch (_) { N.emit('save-error'); }
    }
  }

  function seed() {
    const id = N.uid;
    const ideas = id(), personal = id(), work = id();
    const p1 = id(), p2 = id();
    const t = (title, status, extra = {}) => ({ id: id(), title, status, priority: 'none', due: '', notes: '', created: Date.now(), ...extra });
    const stickyId = id(), todoId = id();
    return {
      version: 1,
      rootBoardId: 'root',
      settings: { theme: 'dark' },
      boards: {
        root: {
          id: 'root', name: 'Home', icon: 'home', color: N.BOARD_COLORS[0], parentId: null, created: Date.now(),
          items: [
            { id: id(), type: 'note', x: 60, y: 60, w: 300, z: 1, accent: '#e8775a',
              html: '<h3>Welcome to Nook</h3><div>Your space for boards, notes and projects.</div><ul><li>Drag a card from the toolbar onto the canvas</li><li>Double-click empty space to add a note</li><li>Click a board tile to open it</li><li>Ctrl + scroll or pinch to zoom, drag to pan</li><li>Drop a card onto a board tile to move it inside</li></ul>' },
            { id: id(), type: 'board', x: 430, y: 70, w: 120, z: 2, boardId: ideas },
            { id: id(), type: 'board', x: 570, y: 70, w: 120, z: 3, boardId: personal },
            { id: id(), type: 'board', x: 710, y: 70, w: 120, z: 4, boardId: work },
            { id: stickyId, type: 'sticky', x: 430, y: 260, w: 190, h: 170, z: 5, color: 'yellow', text: 'Call the printer about the new signs' },
            { id: todoId, type: 'todo', x: 660, y: 260, w: 250, z: 6, title: 'This week',
              items: [ { id: id(), text: 'Plan weekly review', done: true }, { id: id(), text: 'Sketch homepage layout', done: false }, { id: id(), text: 'Buy a new notebook', done: false } ] },
            { id: id(), type: 'project', x: 60, y: 400, w: 280, z: 7, projectId: p1 },
            { id: id(), type: 'line', x1: 625, y1: 345, x2: 655, y2: 345, arrow: true, z: 0 },
          ],
        },
        [ideas]: { id: ideas, name: 'Ideas', icon: 'bulb', color: N.BOARD_COLORS[1], parentId: 'root', created: Date.now(),
          items: [ { id: id(), type: 'note', x: 80, y: 80, w: 280, z: 1, html: '<b>Inspiration</b><div>Drop images, links and sketches here. Paste an image with Ctrl + V.</div>' },
                   { id: id(), type: 'sticky', x: 400, y: 80, w: 180, h: 160, z: 2, color: 'pink', text: 'App idea: plant watering reminders' } ] },
        [personal]: { id: personal, name: 'Personal', icon: 'user', color: N.BOARD_COLORS[0], parentId: 'root', created: Date.now(), items: [] },
        [work]: { id: work, name: 'Work', icon: 'briefcase', color: N.BOARD_COLORS[3], parentId: 'root', created: Date.now(), items: [] },
      },
      projectOrder: [p1, p2],
      projects: {
        [p1]: { id: p1, name: 'Website relaunch', color: '#e8775a', description: 'New site with updated branding and shop.', due: N.addDays(21), view: 'board', created: Date.now(),
          tasks: [
            t('Define sitemap', 'done', { doneAt: Date.now(), priority: 'med' }),
            t('Write homepage copy', 'doing', { due: N.addDays(2), priority: 'high' }),
            t('Design mockups', 'doing', { due: N.addDays(5) }),
            t('Set up hosting', 'todo', { due: N.addDays(9), priority: 'low' }),
            t('Launch announcement', 'todo'),
          ] },
        [p2]: { id: p2, name: 'Home renovation', color: '#6cbf84', description: 'Kitchen and living room.', due: '', view: 'board', created: Date.now(),
          tasks: [
            t('Get quotes for kitchen', 'todo', { due: N.isoDate(), priority: 'med' }),
            t('Order tiles', 'todo', { due: N.addDays(-1), priority: 'high' }),
            t('Choose paint colours', 'done', { doneAt: Date.now() }),
          ] },
      },
    };
  }

  function migrate(s) {
    s.settings = s.settings || { theme: 'dark' };
    s.projects = s.projects || {};
    s.projectOrder = (s.projectOrder || Object.keys(s.projects)).filter((id) => s.projects[id]);
    Object.keys(s.projects).forEach((id) => { if (!s.projectOrder.includes(id)) s.projectOrder.push(id); });
    if (!s.boards || !s.boards[s.rootBoardId]) {
      s.rootBoardId = 'root';
      s.boards = s.boards || {};
      s.boards.root = s.boards.root || { id: 'root', name: 'Home', icon: 'home', color: N.BOARD_COLORS[0], parentId: null, items: [] };
    }
    return s;
  }

  const S = (N.store = {
    state: null,
    undoStack: [],
    redoStack: [],
    pendingSnap: null,
    timer: null,

    async init() {
      const s = await load();
      this.state = migrate(s && s.boards ? s : seed());
      this.save(true);
    },

    /* call BEFORE a structural change */
    checkpoint() {
      this.pendingSnap = null;
      const snap = JSON.stringify(this.state);
      if (this.undoStack[this.undoStack.length - 1] !== snap) {
        this.undoStack.push(snap);
        if (this.undoStack.length > 60) this.undoStack.shift();
      }
      this.redoStack = [];
    },
    /* text editing: remember the state on focus, commit it to history on the first keystroke */
    beginEdit() { this.pendingSnap = JSON.stringify(this.state); },
    touchEdit() {
      if (this.pendingSnap == null) return;
      const snap = this.pendingSnap;
      this.pendingSnap = null;
      if (this.undoStack[this.undoStack.length - 1] !== snap) this.undoStack.push(snap);
      this.redoStack = [];
    },

    undo() {
      const cur = JSON.stringify(this.state);
      while (this.undoStack.length && this.undoStack[this.undoStack.length - 1] === cur) this.undoStack.pop();
      if (!this.undoStack.length) return false;
      this.redoStack.push(cur);
      this.state = JSON.parse(this.undoStack.pop());
      this.save();
      return true;
    },
    redo() {
      if (!this.redoStack.length) return false;
      this.undoStack.push(JSON.stringify(this.state));
      this.state = JSON.parse(this.redoStack.pop());
      this.save();
      return true;
    },

    /* quiet = true: write locally without telling cloud sync (used when applying synced data) */
    save(quiet) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), 250);
      if (!quiet) N.emit('local-change');
    },
    migrate(s) { return migrate(s); },
    async kvGet(key) {
      try {
        const d = await db();
        return await new Promise((res, rej) => {
          const q = d.transaction(OS).objectStore(OS).get(key);
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        });
      } catch (e) { return null; }
    },
    async kvSet(key, value) {
      try {
        const d = await db();
        await new Promise((res, rej) => {
          const tx = d.transaction(OS, 'readwrite');
          tx.objectStore(OS).put(value, key);
          tx.oncomplete = res;
          tx.onerror = () => rej(tx.error);
        });
      } catch (e) { /* ignore */ }
    },
    flush() {
      clearTimeout(this.timer);
      this.timer = null;
      return write(JSON.stringify(this.state));
    },

    replaceAll(s) {
      this.checkpoint();
      this.state = migrate(s);
      N.emit('local-change');
      return this.flush();
    },
    resetDemo() {
      this.checkpoint();
      this.state = migrate(seed());
      N.emit('local-change');
      return this.flush();
    },
    eraseAll() {
      this.checkpoint();
      this.state = migrate({ rootBoardId: 'root', settings: this.state.settings, boards: { root: { id: 'root', name: 'Home', icon: 'home', color: N.BOARD_COLORS[0], parentId: null, items: [] } }, projects: {}, projectOrder: [] });
      N.emit('local-change');
      return this.flush();
    },

    /* ---- queries ---- */
    board(id) { return this.state.boards[id]; },
    boardPath(id) {
      const out = [];
      let b = this.state.boards[id];
      const seen = new Set();
      while (b && !seen.has(b.id)) { seen.add(b.id); out.unshift(b); b = this.state.boards[b.parentId]; }
      return out;
    },
    boardCounts(id) {
      const b = this.state.boards[id];
      if (!b) return { boards: 0, cards: 0 };
      let boards = 0, cards = 0;
      b.items.forEach((i) => { if (i.type === 'board') boards++; else if (i.type !== 'line') cards++; });
      return { boards, cards };
    },
    removeBoardTree(id) {
      const b = this.state.boards[id];
      if (!b) return;
      b.items.forEach((i) => { if (i.type === 'board') this.removeBoardTree(i.boardId); });
      delete this.state.boards[id];
    },
    cloneBoardTree(id, parentId) {
      const b = this.state.boards[id];
      const nid = N.uid();
      const copy = JSON.parse(JSON.stringify(b));
      copy.id = nid;
      copy.parentId = parentId;
      copy.name = b.name;
      this.state.boards[nid] = copy;
      copy.items = copy.items.map((i) => {
        i.id = N.uid();
        if (i.type === 'board') i.boardId = this.cloneBoardTree(i.boardId, nid);
        return i;
      });
      return nid;
    },
    projectStats(p) {
      const total = p.tasks.length, done = p.tasks.filter((t) => t.status === 'done').length;
      const doing = p.tasks.filter((t) => t.status === 'doing').length;
      return { total, done, doing, todo: total - done - doing, pct: total ? Math.round((done / total) * 100) : 0 };
    },
    projectList() { return this.state.projectOrder.map((id) => this.state.projects[id]).filter(Boolean); },
    createProject(name) {
      const id = N.uid();
      const used = this.projectList().map((p) => p.color);
      const color = N.PROJECT_COLORS.find((c) => !used.includes(c)) || N.pick(N.PROJECT_COLORS);
      this.state.projects[id] = { id, name: name || 'Untitled project', color, description: '', due: '', view: 'board', created: Date.now(), tasks: [] };
      this.state.projectOrder.push(id);
      return id;
    },
  });

  document.addEventListener('visibilitychange', () => { if (document.hidden && S.timer) S.flush(); });
  window.addEventListener('pagehide', () => { if (S.timer) S.flush(); });
})();
