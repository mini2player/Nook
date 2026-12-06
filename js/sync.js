/* Nook — cloud sync with Supabase (auth + one JSON row per user + private image storage).
   Talks to Supabase's REST endpoints directly, so there is no library to load.
   Conflicts are resolved with a three-way merge against the last synced copy, card by card. */
(function () {
  const N = window.Nook, S = N.store, icon = N.icon, esc = N.esc;
  const CFG = window.NOOK_CONFIG || {};
  const BASE = (CFG.supabaseUrl || '').trim().replace(/\/+$/, '');
  const KEY = (CFG.supabaseAnonKey || '').trim();
  const SKEY = 'nook-session', MKEY = 'nook-sync-meta';
  const BUCKET = 'nook-images';

  const loadJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const freshMeta = () => ({ baseRev: 0, dirty: false, uid: null, lastSync: 0 });

  const Y = (N.sync = {
    enabled: !!(BASE && KEY),
    session: loadJSON(SKEY),
    meta: Object.assign(freshMeta(), loadJSON(MKEY) || {}),
    status: 'off',
    error: '',
  });
  const saveMeta = () => localStorage.setItem(MKEY, JSON.stringify(Y.meta));
  const saveSession = () => (Y.session ? localStorage.setItem(SKEY, JSON.stringify(Y.session)) : localStorage.removeItem(SKEY));
  function setStatus(s, err = '') { Y.status = s; Y.error = err; N.emit('sync-status'); }
  const isNetErr = (e) => e instanceof TypeError || !navigator.onLine;

  /* ---------------- auth ---------------- */
  async function authPost(path, body) {
    const r = await fetch(BASE + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.msg || j.message || j.error || 'Error ' + r.status); e.status = r.status; throw e; }
    return j;
  }
  function takeSession(j) {
    Y.session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user: { id: j.user.id, email: j.user.email } };
    saveSession();
  }
  async function token() {
    if (!Y.session) throw new Error('Signed out');
    if (Date.now() > Y.session.expires_at - 60000) {
      try {
        takeSession(await authPost('token?grant_type=refresh_token', { refresh_token: Y.session.refresh_token }));
      } catch (e) {
        if (!isNetErr(e)) { Y.signOut(true); N.ui.toast('Signed out — please sign in again to keep syncing'); }
        throw e;
      }
    }
    return Y.session.access_token;
  }
  async function api(method, path, body, headers = {}) {
    const t = await token();
    const r = await fetch(BASE + path, {
      method,
      headers: { apikey: KEY, Authorization: 'Bearer ' + t, ...(body instanceof Blob ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
    if (!r.ok) { const e = new Error((await r.text()) || r.statusText); e.status = r.status; throw e; }
    return r;
  }
  const uid = () => Y.session.user.id;
  Y.api = api; // used by the Team screen

  Y.signIn = async (email, password) => { takeSession(await authPost('token?grant_type=password', { email, password })); await firstSync(); };
  Y.signUp = async (email, password) => {
    // the confirmation email links back to this app (falls back to the Site URL set in Supabase)
    const back = encodeURIComponent(location.origin + location.pathname);
    const j = await authPost('signup?redirect_to=' + back, { email, password });
    if (j.access_token) { takeSession(j); await firstSync(); return 'in'; }
    return 'confirm';
  };
  Y.signOut = (silent) => {
    if (Y.session && !silent) fetch(BASE + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + Y.session.access_token } }).catch(() => {});
    Y.session = null; saveSession();
    Y.meta = freshMeta(); saveMeta();
    S.kvSet('sync-base', null);
    setStatus('off');
  };

  /* ---------------- remote row ---------------- */
  const payload = () => { const { settings, ...rest } = S.state; return rest; };
  async function remoteHead() { return (await (await api('GET', `/rest/v1/nook_state?user_id=eq.${uid()}&select=rev`)).json())[0] || null; }
  async function remoteFull() { return (await (await api('GET', `/rest/v1/nook_state?user_id=eq.${uid()}&select=rev,data`)).json())[0] || null; }
  async function remoteCreate(data) {
    try { await api('POST', '/rest/v1/nook_state', { user_id: uid(), data, rev: 1 }, { Prefer: 'return=minimal' }); return 1; }
    catch (e) { if (e.status === 409) return null; throw e; }
  }
  async function remoteUpdate(data, base) {
    const r = await api('PATCH', `/rest/v1/nook_state?user_id=eq.${uid()}&rev=eq.${base}`, { data, rev: base + 1, updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    const rows = await r.json();
    return rows.length ? base + 1 : null; // null: someone else saved first
  }
  const setBase = (data) => S.kvSet('sync-base', JSON.stringify(data));
  const getBase = async () => { const s = await S.kvGet('sync-base'); return s ? JSON.parse(s) : {}; };

  /* ---------------- three-way merge ---------------- */
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function mergeList(base = [], L = [], R = []) {
    const B = new Map(base.map((x) => [x.id, x])), Lm = new Map(L.map((x) => [x.id, x])), Rm = new Map(R.map((x) => [x.id, x]));
    const localReordered = !eq(L.map((x) => x.id), base.map((x) => x.id).filter((id) => Lm.has(id)));
    const first = localReordered ? L : R, second = localReordered ? R : L;
    const ids = [...new Set([...first.map((x) => x.id), ...second.map((x) => x.id)])];
    const out = [];
    for (const id of ids) {
      const b = B.get(id), l = Lm.get(id), r = Rm.get(id);
      if (l && r) out.push(b && eq(l, b) ? r : l);          // changed locally → keep ours, else take theirs
      else if (l) { if (!(b && eq(l, b))) out.push(l); }     // deleted remotely (and untouched here) → drop
      else if (!(b && eq(r, b))) out.push(r);                // deleted here (and untouched there) → drop
    }
    return out;
  }
  function mergeMap(base = {}, L = {}, R = {}, key) {
    const out = {};
    for (const id of new Set([...Object.keys(L), ...Object.keys(R)])) {
      const b = base[id], l = L[id], r = R[id];
      if (l && r) {
        const { [key]: li, ...lm } = l, { [key]: ri, ...rm } = r, { [key]: bi, ...bm } = b || {};
        out[id] = { ...(b && eq(lm, bm) ? rm : lm), [key]: mergeList(bi || [], li || [], ri || []) };
      } else if (l) { if (!(b && eq(l, b))) out[id] = l; }
      else if (!(b && eq(r, b))) out[id] = r;
    }
    return out;
  }
  function merge(base, L, R) {
    const out = { ...R, settings: L.settings };
    out.boards = mergeMap(base.boards, L.boards, R.boards, 'items');
    out.projects = mergeMap(base.projects, L.projects, R.projects, 'tasks');
    const order = eq(L.projectOrder, base.projectOrder) ? R.projectOrder || [] : L.projectOrder || [];
    out.projectOrder = [...new Set([...order, ...Object.keys(out.projects)])].filter((id) => out.projects[id]);
    if (!out.boards[out.rootBoardId]) out.rootBoardId = L.rootBoardId;
    return out;
  }

  Y._merge = merge; // exposed for testing

  function applyState(data) {
    S.state = S.migrate({ ...JSON.parse(JSON.stringify(data)), settings: S.state.settings });
    S.undoStack = []; S.redoStack = [];
    S.save(true);
    N.app.rerender();
  }
  const busyUI = () => {
    const a = document.activeElement;
    return (a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName))) ||
      document.body.classList.contains('is-dragging') || !!document.querySelector('.drawer-wrap, .sketch-editor, .modal-wrap');
  };

  /* ---------------- images → private storage ---------------- */
  async function uploadImages() {
    const imgs = [];
    Object.values(S.state.boards).forEach((b) => b.items.forEach((i) => { if (i.type === 'image' && i.src && i.src.startsWith('data:')) imgs.push(i); }));
    for (const it of imgs) {
      const blob = await (await fetch(it.src)).blob();
      const path = `${uid()}/${it.id}.${(blob.type.split('/')[1] || 'img').replace(/[^a-z0-9]/g, '')}`;
      await api('POST', `/storage/v1/object/${BUCKET}/${path}`, blob, { 'Content-Type': blob.type, 'x-upsert': 'true' });
      await S.kvSet('img:' + path, blob);
      it.src = 'sb:' + path;
    }
    if (imgs.length) S.save(true);
  }
  const urlCache = {};
  async function imageURL(path) {
    if (urlCache[path]) return urlCache[path];
    let blob = await S.kvGet('img:' + path);
    if (!blob && Y.session) {
      blob = await (await api('GET', `/storage/v1/object/authenticated/${BUCKET}/${path}`)).blob();
      S.kvSet('img:' + path, blob);
    }
    return blob ? (urlCache[path] = URL.createObjectURL(blob)) : null;
  }
  Y.hydrateImages = (root) => root.querySelectorAll('img[data-sb]').forEach(async (img) => {
    try { const u = await imageURL(img.dataset.sb); if (u) img.src = u; else img.classList.add('img-missing'); }
    catch (e) { img.classList.add('img-missing'); }
  });

  /* ---------------- sync loop ---------------- */
  let busy = false, again = false, pushTimer = null, changes = 0;
  N.on('local-change', () => {
    changes++;
    if (!Y.enabled || !Y.session) return;
    Y.meta.dirty = true; saveMeta();
    if (Y.status !== 'syncing') setStatus('pending');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => Y.syncNow(), 1500);
  });

  Y.syncNow = async function () {
    if (!Y.enabled || !Y.session) return;
    if (busy) { again = true; return; }
    busy = true;
    setStatus('syncing');
    try {
      if (Y.meta.dirty) await uploadImages();
      const mark = changes;
      const head = await remoteHead();
      if (!head) {
        const data = payload();
        const rev = await remoteCreate(data);
        if (rev) { Y.meta.baseRev = rev; await setBase(data); if (mark === changes) Y.meta.dirty = false; }
        else again = true;
      } else if (head.rev !== Y.meta.baseRev) {
        if (busyUI()) { again = true; throw Object.assign(new Error('defer'), { defer: true }); }
        const full = await remoteFull();
        if (Y.meta.dirty) {
          applyState(merge(await getBase(), S.state, full.data));
          const data = payload();
          const rev = await remoteUpdate(data, full.rev);
          if (rev) { Y.meta.baseRev = rev; await setBase(data); Y.meta.dirty = false; }
          else { Y.meta.baseRev = full.rev; await setBase(full.data); again = true; }
        } else {
          applyState(full.data);
          Y.meta.baseRev = full.rev;
          await setBase(full.data);
        }
      } else if (Y.meta.dirty) {
        const data = payload();
        const rev = await remoteUpdate(data, Y.meta.baseRev);
        if (rev) { Y.meta.baseRev = rev; await setBase(data); if (mark === changes) Y.meta.dirty = false; }
        else again = true;
      }
      Y.meta.lastSync = Date.now();
      saveMeta();
      setStatus(Y.meta.dirty ? 'pending' : 'synced');
    } catch (e) {
      saveMeta();
      if (e.defer) setStatus('pending');
      else if (!Y.session) setStatus('off');
      else setStatus(isNetErr(e) ? 'offline' : 'error', e.message);
    }
    busy = false;
    if (again) { again = false; setTimeout(() => Y.syncNow(), busyUI() ? 3000 : 400); }
  };

  async function firstSync() {
    Y.meta = { ...freshMeta(), uid: uid() };
    saveMeta();
    setStatus('syncing');
    const head = await remoteHead();
    if (!head) { Y.meta.dirty = true; saveMeta(); await setBase({}); return Y.syncNow(); }
    const choice = await askFirstChoice();
    const full = await remoteFull();
    if (choice === 'merge') { applyState(merge({}, S.state, full.data)); Y.meta.dirty = true; }
    else applyState(full.data);
    Y.meta.baseRev = full.rev;
    await setBase(full.data);
    saveMeta();
    if (Y.meta.dirty) return Y.syncNow();
    Y.meta.lastSync = Date.now(); saveMeta();
    setStatus('synced');
  }
  function askFirstChoice() {
    return new Promise((resolve) => {
      let choice = 'cloud';
      N.ui.modal({
        title: 'Your account already has data',
        body: `<p class="muted">Choose what to do with what's on this device right now.</p>
          <p class="muted small"><b>Use my synced data</b> replaces this device's boards and projects with the ones from your account (best on a new device).<br><b>Combine both</b> keeps everything from both places.</p>`,
        actions: [{ label: 'Combine both', onClick: () => { choice = 'merge'; } }, { label: 'Use my synced data', primary: true, onClick: () => { choice = 'cloud'; } }],
        dismissable: false,
        onClose: () => resolve(choice),
      });
    });
  }

  /* ---------------- account dialog + header button ---------------- */
  const LABEL = { off: 'Not syncing', pending: 'Changes waiting to sync', syncing: 'Syncing…', synced: 'All changes synced', offline: 'Offline — will sync when back online', error: 'Sync problem' };
  Y.buttonHTML = () => {
    if (!Y.enabled) return '';
    const st = Y.session ? Y.status : 'off';
    return `<button class="icon-btn sync-btn sync-${st}" data-act="account" title="${Y.session ? esc(LABEL[st]) : 'Sign in to sync'}">${icon(st === 'offline' || st === 'error' ? 'cloudOff' : 'cloud')}<i></i></button>`;
  };
  N.on('sync-status', () => {
    document.querySelectorAll('.sync-btn').forEach((b) => { b.outerHTML = Y.buttonHTML(); });
    const m = document.querySelector('.account-modal [data-sync-line]');
    if (m) m.innerHTML = statusLine();
  });
  const ago = (t) => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : new Date(t).toLocaleString(); };
  const statusLine = () => `<span class="sync-dot sync-${Y.status}"></span>${esc(LABEL[Y.status] || '')} · last synced ${ago(Y.meta.lastSync)}${Y.status === 'error' && Y.error ? `<div class="small err">${esc(Y.error.slice(0, 200))}</div>` : ''}`;

  Y.openAccount = function () {
    if (!Y.enabled) {
      N.ui.modal({ title: 'Cloud sync', body: '<p class="muted">Sync is not set up. Add your Supabase project URL and key in <b>js/config.js</b>.</p>', actions: [{ label: 'OK', primary: true }] });
      return;
    }
    if (Y.session) {
      const m = N.ui.modal({
        title: 'Account & sync', cls: 'account-modal',
        body: `<div class="acct-row">${icon('user')}<div><b>${esc(Y.session.user.email)}</b><div class="muted small" data-sync-line>${statusLine()}</div></div></div>
          <p class="muted small">Your boards, notes and projects sync to every device where you sign in with this account. Changes made offline sync when you reconnect.</p>`,
        actions: [{ label: 'Sign out', onClick: () => { signOutConfirm(); } }, { label: 'Sync now', primary: true, onClick: () => { Y.syncNow(); return false; } }],
      });
      return m;
    }
    const body = document.createElement('div');
    body.innerHTML = `<p class="muted small">Sign in to keep your boards and projects in sync across your phone and computer.</p>
      <form class="auth-form">
        <label class="field"><span>Email</span><input class="input" type="email" name="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span><input class="input" type="password" name="password" autocomplete="current-password" minlength="6" required></label>
        <p class="auth-msg small"></p>
        <div class="btn-row"><button class="btn primary" type="submit" data-mode="in">Sign in</button><button class="btn" type="submit" data-mode="up">Create account</button></div>
      </form>`;
    const m = N.ui.modal({ title: 'Sign in to sync', body });
    const form = body.querySelector('form'), msg = body.querySelector('.auth-msg');
    let mode = 'in';
    form.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.email.value.trim(), password = form.password.value;
      msg.className = 'auth-msg small'; msg.textContent = mode === 'in' ? 'Signing in…' : 'Creating account…';
      form.querySelectorAll('button').forEach((b) => (b.disabled = true));
      try {
        if (mode === 'up') {
          const r = await Y.signUp(email, password);
          if (r === 'confirm') { msg.className = 'auth-msg small ok'; msg.textContent = 'Check your email and click the confirmation link, then come back and sign in.'; form.querySelectorAll('button').forEach((b) => (b.disabled = false)); return; }
        } else {
          m.close();
          await Y.signIn(email, password);
          N.ui.toast('Signed in — syncing is on');
          return;
        }
        m.close();
        N.ui.toast('Account created — syncing is on');
      } catch (err) {
        if (mode === 'in') { Y.openAccount(); setTimeout(() => { const mm = document.querySelector('.auth-msg'); if (mm) { mm.className = 'auth-msg small err'; mm.textContent = friendly(err); } const em = document.querySelector('.auth-form [name=email]'); if (em) em.value = email; }, 50); return; }
        msg.className = 'auth-msg small err'; msg.textContent = friendly(err);
        form.querySelectorAll('button').forEach((b) => (b.disabled = false));
      }
    });
    setTimeout(() => form.email.focus(), 30);
  };
  function friendly(err) {
    if (isNetErr(err)) return 'Could not reach the server. Check your connection.';
    const m = err.message || '';
    if (/invalid login/i.test(m)) return 'Wrong email or password.';
    if (/not confirmed/i.test(m)) return 'Please confirm your email first (check your inbox).';
    return m;
  }
  async function signOutConfirm() {
    const pending = Y.meta.dirty;
    const ok = await N.ui.confirm(pending ? 'Some changes have not synced yet and will stay only on this device. Sign out?' : 'Sign out? Your content stays on this device, but stops syncing.', 'Sign out', false);
    if (ok) { Y.signOut(); N.ui.toast('Signed out'); }
  }

  /* ---------------- start ---------------- */
  /* opening the link in the confirmation email lands here with tokens in the address: sign straight in */
  async function captureRedirect() {
    const h = location.hash;
    if (!/access_token=/.test(h)) {
      if (/error_description=/.test(h)) {
        const p = new URLSearchParams(h.replace(/^#\/?/, ''));
        history.replaceState(null, '', location.pathname + '#/b/root');
        N.ui.toast(p.get('error_description') || 'That link did not work — try signing in');
      }
      return false;
    }
    const p = new URLSearchParams(h.replace(/^#\/?/, ''));
    history.replaceState(null, '', location.pathname + '#/b/root');
    const access = p.get('access_token');
    const r = await fetch(BASE + '/auth/v1/user', { headers: { apikey: KEY, Authorization: 'Bearer ' + access } });
    if (!r.ok) return false;
    const user = await r.json();
    takeSession({ access_token: access, refresh_token: p.get('refresh_token'), expires_in: +p.get('expires_in') || 3600, user });
    N.ui.toast('Email confirmed — you are signed in');
    await firstSync();
    return true;
  }

  Y.start = async function () {
    if (!Y.enabled) return;
    let captured = false;
    try { captured = await captureRedirect(); } catch (e) { /* fall back to normal start */ }
    if (!captured) {
      if (Y.session && Y.meta.uid !== Y.session.user.id) { Y.meta = { ...freshMeta(), uid: Y.session.user.id, dirty: true }; saveMeta(); }
      if (Y.session) { setStatus(Y.meta.dirty ? 'pending' : 'synced'); Y.syncNow(); }
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) Y.syncNow(); });
    window.addEventListener('online', () => Y.syncNow());
    window.addEventListener('focus', () => Y.syncNow());
    setInterval(() => { if (!document.hidden) Y.syncNow(); }, 30000);
  };
})();
