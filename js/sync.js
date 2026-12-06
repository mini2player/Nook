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
    return authModal('in');
  };

  /* sign in / create account / forgot password / set a new password — one dialog, four screens */
  const backURL = () => encodeURIComponent(location.origin + location.pathname);
  const TITLES = { in: 'Sign in', up: 'Create your account', forgot: 'Reset your password', reset: 'Set a new password' };
  function authModal(mode, opts = {}) {
    const body = document.createElement('div');
    let email = opts.email || '';
    const m = N.ui.modal({ title: TITLES[mode], cls: 'auth-modal', body, onClose: opts.onClose });
    const pw = (name, label, ac) => `<label class="field"><span>${label}</span><input class="input" type="password" name="${name}" autocomplete="${ac}" minlength="6" required></label>`;
    const emailField = () => `<label class="field"><span>Email</span><input class="input" type="email" name="email" autocomplete="email" value="${esc(email)}" required></label>`;
    const VIEWS = {
      in: () => `<p class="muted small">Welcome back. Sign in to sync your boards and projects across your phone and computer.</p>
        ${emailField()}${pw('password', 'Password', 'current-password')}
        <div class="auth-forgot"><button type="button" class="link-btn" data-go="forgot">Forgot password?</button></div>
        <p class="auth-msg small"></p>
        <button class="btn primary block" type="submit">Sign in</button>
        <p class="auth-switch small muted">New to Nook? <button type="button" class="link-btn" data-go="up">Create an account</button></p>`,
      up: () => `<p class="muted small">Make a free account to back up your work and use it on every device.</p>
        ${emailField()}${pw('password', 'Password (at least 6 characters)', 'new-password')}${pw('password2', 'Confirm password', 'new-password')}
        <p class="auth-msg small"></p>
        <button class="btn primary block" type="submit">Create account</button>
        <p class="auth-switch small muted">Already have an account? <button type="button" class="link-btn" data-go="in">Sign in</button></p>`,
      forgot: () => `<p class="muted small">Enter the email you signed up with and we'll send you a link to set a new password.</p>
        ${emailField()}
        <p class="auth-msg small"></p>
        <button class="btn primary block" type="submit">Send reset link</button>
        <p class="auth-switch small muted"><button type="button" class="link-btn" data-go="in">Back to sign in</button></p>`,
      reset: () => `<p class="muted small">Choose a new password for <b>${esc(Y.session ? Y.session.user.email : '')}</b>.</p>
        ${pw('password', 'New password', 'new-password')}${pw('password2', 'Confirm new password', 'new-password')}
        <p class="auth-msg small"></p>
        <button class="btn primary block" type="submit">Save new password</button>`,
    };
    const done = (text) => {
      body.innerHTML = `<div class="auth-done">${icon('mail')}<h3>Check your email</h3><p class="muted small">${text}</p>
        <button class="btn block" type="button" data-go="in">Back to sign in</button></div>`;
      body.querySelector('[data-go]').addEventListener('click', () => show('in'));
    };
    function show(next) {
      mode = next;
      const h = m.el.querySelector('.modal-head h2'); if (h) h.textContent = TITLES[mode];
      body.innerHTML = `<form class="auth-form" novalidate>${VIEWS[mode]()}</form>`;
      const form = body.querySelector('form');
      form.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { if (form.email) email = form.email.value.trim(); show(b.dataset.go); }));
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(form); });
      setTimeout(() => { const f = (form.email && !email ? form.email : form.password) || form.querySelector('input'); if (f) f.focus(); }, 30);
    }
    const say = (form, text, kind = '') => { const el = form.querySelector('.auth-msg'); el.className = 'auth-msg small ' + kind; el.textContent = text; };
    const busy = (form, on) => form.querySelectorAll('button, input').forEach((b) => (b.disabled = on));
    async function submit(form) {
      if (form.email) email = form.email.value.trim();
      const password = form.password ? form.password.value : '';
      if (form.email && !/^\S+@\S+\.\S+$/.test(email)) return say(form, 'Enter a valid email address.', 'err');
      if (form.password && password.length < 6) return say(form, 'Password needs at least 6 characters.', 'err');
      if (form.password2 && form.password2.value !== password) return say(form, 'The two passwords do not match.', 'err');
      busy(form, true);
      try {
        if (mode === 'in') {
          say(form, 'Signing in…');
          const j = await authPost('token?grant_type=password', { email, password });
          m.close(); takeSession(j);
          N.ui.toast('Signed in — syncing is on');
          await firstSync();
        } else if (mode === 'up') {
          say(form, 'Creating your account…');
          const j = await authPost('signup?redirect_to=' + backURL(), { email, password });
          if (j.access_token) { m.close(); takeSession(j); N.ui.toast('Account created — syncing is on'); await firstSync(); return; }
          // Supabase answers a sign-up for an email that already has an account with a user without identities
          if (j.identities && !j.identities.length) { busy(form, false); return say(form, 'There is already an account with this email. Sign in, or reset your password.', 'err'); }
          done(`We sent a confirmation link to <b>${esc(email)}</b>. Open it on this device to finish creating your account — you'll be signed in automatically.`);
        } else if (mode === 'forgot') {
          say(form, 'Sending…');
          await authPost('recover?redirect_to=' + backURL(), { email });
          done(`If there's an account for <b>${esc(email)}</b>, a link to reset its password is on its way. Open it on this device to choose a new password.`);
        } else if (mode === 'reset') {
          say(form, 'Saving…');
          await api('PUT', '/auth/v1/user', { password });
          m.close();
          N.ui.toast('Password changed — you are signed in');
        }
      } catch (err) {
        busy(form, false);
        say(form, friendly(err), 'err');
      }
    }
    show(mode);
    return m;
  }
  Y.openAuth = (mode = 'in') => (Y.enabled ? authModal(mode) : Y.openAccount());

  function friendly(err) {
    if (isNetErr(err)) return 'Could not reach the server. Check your connection.';
    const m = err.message || '';
    if (/invalid login/i.test(m)) return 'Wrong email or password.';
    if (/not confirmed/i.test(m)) return 'Please confirm your email first (check your inbox).';
    if (/already registered|already exists/i.test(m)) return 'There is already an account with this email. Sign in, or reset your password.';
    if (/rate limit|too many|security purposes/i.test(m)) return 'Nook has sent too many emails for now. Please try again later (this can take up to an hour).';
    if (/should be different/i.test(m)) return 'Pick a password different from your old one.';
    try { const j = JSON.parse(m); return j.msg || j.message || j.error_description || m; } catch (e) { return m; }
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
    if (p.get('type') === 'recovery') {
      // came from a "reset password" email: ask for the new password, then sync as usual
      authModal('reset', { onClose: () => { firstSync().catch(() => {}); } });
      return true;
    }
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
