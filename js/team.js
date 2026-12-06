/* Nook — Team: a leader creates teams, invites people by email and assigns them tasks.
   Members see only the tasks assigned to them and can tick them done; the server stamps the time.
   Lives online in Supabase (tables + rules in supabase/setup.sql). */
(function () {
  const N = window.Nook, icon = N.icon, esc = N.esc;
  const TM = (N.team = {});
  const PRI = { none: 'No priority', low: 'Low', med: 'Medium', high: 'High' };
  let cur = null, timer = null, data = null, err = null, errMsg = '', loading = false, accepted = false;

  const api = (...a) => N.sync.api(...a);
  const q = async (path) => (await api('GET', path)).json();
  const rpc = async (fn, args = {}) => (await api('POST', `/rest/v1/rpc/${fn}`, args)).json();
  const insert = async (table, row) => (await api('POST', `/rest/v1/${table}`, row, { Prefer: 'return=representation' })).json();
  const patch = async (table, id, body) => (await api('PATCH', `/rest/v1/${table}?id=eq.${id}`, body, { Prefer: 'return=representation' })).json();
  const remove = (table, id) => api('DELETE', `/rest/v1/${table}?id=eq.${id}`);
  const uid = () => N.sync.session.user.id;
  const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '') + '#/team';

  TM.unmount = () => { cur = null; clearInterval(timer); timer = null; window.removeEventListener('focus', onFocus); };
  function onFocus() { if (cur) load(); }
  N.on('sync-status', () => { if (cur && !!N.sync.session !== cur.signedIn) TM.render(cur.el); });

  const page = (inner, head = true) => `<div class="page team-page">${head ? `<div class="page-head"><div><h1>Team</h1><p class="muted">Give people their own tasks. They only see what you assign to them.</p></div>${N.sync.session ? `<button class="btn primary" data-act="new-team">${icon('plus')}<span>New team</span></button>` : ''}</div>` : ''}${inner}</div>`;

  TM.render = function (el) {
    TM.unmount();
    const Y = N.sync;
    cur = { el, signedIn: !!Y.session };
    if (!Y.enabled) {
      el.innerHTML = page(`<div class="empty-state">${icon('users')}<h3>Teams need cloud sync</h3><p class="muted">Add your Supabase details to js/config.js and run supabase/setup.sql, then sign in.</p></div>`);
      return;
    }
    if (!Y.session) {
      el.innerHTML = page(`<div class="empty-state">${icon('users')}<h3>Sign in to use teams</h3><p class="muted">Create a team, invite people by email, and give each person their own tasks.<br>If someone invited you, sign in with the email they used.</p><button class="btn primary" data-act="signin">Sign in</button></div>`);
      el.querySelector('[data-act="signin"]').addEventListener('click', () => N.sync.openAccount());
      return;
    }
    draw();
    load();
    timer = setInterval(() => { if (!document.hidden) load(); }, 20000);
    window.addEventListener('focus', onFocus);
  };

  async function load() {
    if (loading || !N.sync.session) return;
    loading = true;
    try {
      if (!accepted) {
        const n = await rpc('nook_accept_invites');
        accepted = true;
        if (n > 0) N.ui.toast(`You joined ${n > 1 ? n + ' teams' : 'a team'}`);
      }
      const [teams, members, tasks] = await Promise.all([
        q('/rest/v1/nook_teams?select=*&order=created_at'),
        q('/rest/v1/nook_team_members?select=*&order=invited_at'),
        q('/rest/v1/nook_team_tasks?select=*&order=created_at'),
      ]);
      data = { teams, members, tasks };
      err = null;
    } catch (e) {
      errMsg = e.message || '';
      err = e instanceof TypeError || !navigator.onLine ? 'offline' : /does not exist|schema cache|PGRST20|42P01|42883/i.test(errMsg) ? 'setup' : 'other';
    }
    loading = false;
    if (cur && !busy()) draw();
  }
  const busy = () => {
    const a = document.activeElement;
    return (a && cur && cur.el.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || !!document.querySelector('.modal-wrap, .sheet-wrap');
  };

  /* ---------------- drawing ---------------- */
  const dueChip = (t) => {
    if (!t.due) return '';
    const d = N.dayDiff(t.due);
    const cls = t.done ? '' : d < 0 ? 'late' : d === 0 ? 'today' : '';
    return `<span class="chip due ${cls}">${icon('tasks')}${N.fmtDue(t.due)}</span>`;
  };
  const priChip = (t) => (t.priority && t.priority !== 'none' ? `<span class="chip pri pri-${t.priority}">${icon('flag')}${PRI[t.priority]}</span>` : '');
  const doneChip = (t) => (t.done && t.done_at ? `<span class="chip done-at" title="Completed ${esc(new Date(t.done_at).toLocaleString())}">${icon('check')}${N.fmtDone(t.done_at)}</span>` : '');
  const sortTasks = (list) => [...list].sort((a, b) => (a.done - b.done) || (a.done ? (b.done_at || '').localeCompare(a.done_at || '') : (a.due || '9999').localeCompare(b.due || '9999')));
  const initials = (m) => esc(((m.name || m.email || '?').trim()[0] || '?').toUpperCase());
  const who = (m) => esc(m.name || m.email);

  function errorBox() {
    if (err === 'setup') return `<div class="notice warn">${icon('settings')}<div><b>Team tables are missing.</b> Run the latest <code>supabase/setup.sql</code> in Supabase → SQL Editor, then reload.</div></div>`;
    if (err === 'offline') return `<div class="notice">${icon('cloudOff')}<div>You're offline. Team tasks will refresh when you're back online.</div></div>`;
    return `<div class="notice warn">${icon('cloudOff')}<div>Couldn't load team data. <span class="muted small">${esc(errMsg.slice(0, 160))}</span></div></div>`;
  }

  function draw() {
    const el = cur.el;
    if (!data) { el.innerHTML = page(err ? errorBox() : '<p class="muted pad">Loading…</p>'); bind(); return; }
    const me = uid();
    const owned = data.teams.filter((t) => t.owner_id === me);
    const myMemberIds = new Set(data.members.filter((m) => m.user_id === me).map((m) => m.id));
    const assigned = sortTasks(data.tasks.filter((t) => myMemberIds.has(t.member_id)));
    const teamName = (id) => (data.teams.find((t) => t.id === id) || {}).name || 'Team';

    let html = err ? errorBox() : '';
    if (assigned.length) {
      const open = assigned.filter((t) => !t.done).length;
      html += `<section class="task-group"><h2>Assigned to me<span class="count">${open} open</span></h2>
        <div class="task-rows">${assigned.map((t) => `<div class="task-row ${t.done ? 'done' : ''}" data-tt="${t.id}">
          <button class="chk" data-act="tt-toggle" aria-label="Mark done">${icon('check')}</button>
          <div class="tr-title">${esc(t.title)}${t.notes ? `<span class="tr-notes">${icon('notes')}</span>` : ''}</div>
          <span class="chip">${icon('users')}${esc(teamName(t.team_id))}</span>${priChip(t)}${t.done ? doneChip(t) : dueChip(t)}
        </div>`).join('')}</div></section>`;
    }
    html += owned.map(teamCard).join('');
    if (!owned.length && !assigned.length && !err) {
      html += `<div class="empty-state">${icon('users')}<h3>No teams yet</h3><p class="muted">Create a team, invite people by email, then assign them tasks.<br>Tasks people have assigned to you will also show up here.</p><button class="btn primary" data-act="new-team">${icon('plus')}<span>Create a team</span></button></div>`;
    }
    el.innerHTML = page(html);
    bind();
  }

  function teamCard(t) {
    const members = data.members.filter((m) => m.team_id === t.id);
    const tasks = data.tasks.filter((x) => x.team_id === t.id);
    const done = tasks.filter((x) => x.done).length;
    const row = (x) => `<div class="task-row ${x.done ? 'done' : ''}" data-tt="${x.id}">
        <button class="chk" data-act="tt-toggle" aria-label="Mark done">${icon('check')}</button>
        <div class="tr-title">${esc(x.title)}${x.notes ? `<span class="tr-notes">${icon('notes')}</span>` : ''}</div>
        ${priChip(x)}${x.done ? doneChip(x) : dueChip(x)}
      </div>`;
    const blocks = members.map((m) => {
      const mine = sortTasks(tasks.filter((x) => x.member_id === m.id));
      const d = mine.filter((x) => x.done).length;
      const pct = mine.length ? Math.round((d / mine.length) * 100) : 0;
      return `<div class="member-block">
        <div class="member-head" data-member="${m.id}">
          <span class="avatar ${m.user_id ? '' : 'pending'}">${initials(m)}</span>
          <div class="mh-main"><b>${who(m)}</b>${m.name ? `<span class="muted small">${esc(m.email)}</span>` : ''}</div>
          ${m.user_id ? '' : '<span class="chip">Invited</span>'}
          <span class="muted small mh-count">${d}/${mine.length} done</span>
          <button class="icon-btn" data-act="member-menu" title="Member options">${icon('more')}</button>
        </div>
        ${mine.length ? `<div class="progress sm"><i style="width:${pct}%"></i></div><div class="task-rows">${mine.map(row).join('')}</div>` : '<p class="muted small mb-none">No tasks yet.</p>'}
      </div>`;
    }).join('');
    const loose = sortTasks(tasks.filter((x) => !members.some((m) => m.id === x.member_id)));
    return `<section class="team-card" data-team="${t.id}">
      <header class="team-head">
        <span class="team-ic">${icon('users')}</span>
        <div class="th-main"><h2>${esc(t.name)}</h2><span class="muted small">${members.length} ${members.length === 1 ? 'person' : 'people'} · ${done} of ${tasks.length} tasks done</span></div>
        <button class="btn" data-act="invite">${icon('mail')}<span>Invite</span></button>
        <button class="icon-btn" data-act="team-menu" title="Team options">${icon('more')}</button>
      </header>
      ${members.length ? `<form class="assign-form">
          <input class="input" name="title" placeholder="Assign a task…" required>
          <select class="input" name="member">${members.map((m) => `<option value="${m.id}">${who(m)}</option>`).join('')}</select>
          <input class="input" type="date" name="due" title="Due date">
          <button class="btn primary" type="submit">${icon('plus')}<span>Assign</span></button>
        </form>` : `<p class="muted small">Invite someone to start assigning tasks.</p>`}
      ${blocks}
      ${loose.length ? `<div class="member-block"><div class="member-head"><span class="avatar pending">?</span><div class="mh-main"><b>Unassigned</b></div></div><div class="task-rows">${loose.map(row).join('')}</div></div>` : ''}
    </section>`;
  }

  /* ---------------- actions ---------------- */
  const findTask = (id) => data.tasks.find((t) => t.id === id);
  const fail = (e) => N.ui.toast(e instanceof TypeError ? 'You are offline' : 'Something went wrong: ' + (e.message || '').slice(0, 80));

  function bind() {
    const el = cur.el;
    el.querySelectorAll('[data-act="new-team"]').forEach((b) => b.addEventListener('click', newTeam));
    el.querySelectorAll('.assign-form').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const team = f.closest('[data-team]').dataset.team;
      const title = f.title.value.trim();
      if (!title) return;
      const row = { team_id: team, member_id: f.member.value, title, due: f.due.value || null };
      f.querySelector('button').disabled = true;
      try { const [t] = await insert('nook_team_tasks', row); data.tasks.push(t); draw(); const nf = cur.el.querySelector(`[data-team="${team}"] .assign-form`); if (nf) { nf.member.value = row.member_id; nf.title.focus(); } }
      catch (er) { fail(er); f.querySelector('button').disabled = false; }
    }));
    const pg = el.querySelector('.page');
    if (pg) pg.addEventListener('click', onClick);
  }

  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    const card = e.target.closest('[data-team]');
    const team = card && data.teams.find((t) => t.id === card.dataset.team);
    const rowEl = e.target.closest('[data-tt]');
    if (b && b.dataset.act === 'tt-toggle' && rowEl) return toggle(rowEl.dataset.tt);
    if (b && b.dataset.act === 'invite') return invite(team);
    if (b && b.dataset.act === 'team-menu') return teamMenu(team);
    if (b && b.dataset.act === 'member-menu') return memberMenu(team, data.members.find((m) => m.id === b.closest('[data-member]').dataset.member));
    if (rowEl) return openTask(findTask(rowEl.dataset.tt));
  }

  async function toggle(id) {
    const t = findTask(id);
    if (!t) return;
    const next = !t.done;
    Object.assign(t, { done: next, done_at: next ? new Date().toISOString() : null });
    draw();
    try { const r = await rpc('nook_set_task_done', { task: id, is_done: next }); Object.assign(t, Array.isArray(r) ? r[0] : r); draw(); }
    catch (e) { Object.assign(t, { done: !next }); draw(); fail(e); }
  }

  async function newTeam() {
    const name = await N.ui.prompt('New team', '', 'e.g. Shop staff', 'Create');
    if (!name) return;
    try { const [t] = await insert('nook_teams', { name }); data.teams.push(t); draw(); invite(t); }
    catch (e) { fail(e); }
  }

  function invite(team) {
    const body = document.createElement('div');
    body.innerHTML = `<p class="muted small">They'll sign up in Nook with this email and see only the tasks you assign them.</p>
      <form class="inv-form">
        <label class="field"><span>Email</span><input class="input" type="email" name="email" required autocomplete="off"></label>
        <label class="field"><span>Name (optional)</span><input class="input" name="name" autocomplete="off"></label>
        <p class="auth-msg small"></p>
        <div class="modal-actions"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Add to team</button></div>
      </form>`;
    const m = N.ui.modal({ title: `Invite to ${team.name}`, body });
    body.querySelector('[data-close]').addEventListener('click', () => m.close());
    const f = body.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = f.email.value.trim().toLowerCase();
      try {
        const [mem] = await insert('nook_team_members', { team_id: team.id, email, name: f.name.value.trim() || null });
        data.members.push(mem);
        m.close();
        draw();
        shareInvite(team, mem);
      } catch (er) {
        const msg = body.querySelector('.auth-msg');
        msg.className = 'auth-msg small err';
        msg.textContent = /duplicate|23505/i.test(er.message) ? 'That email is already in this team.' : er.message.slice(0, 160);
      }
    });
    setTimeout(() => f.email.focus(), 30);
  }

  function inviteText(team, mem) {
    return `Hi${mem.name ? ' ' + mem.name : ''}! I've added you to my team "${team.name}" on Nook.\n\n1. Open ${appUrl()}\n2. Tap the cloud button at the top → Create an account, using ${mem.email}\n3. Open the Team tab to see the tasks I give you.\n\nGet Nook on your phone (iPhone or Android): ${N.install.url()}`;
  }
  function shareInvite(team, mem) {
    const text = inviteText(team, mem);
    const body = document.createElement('div');
    body.innerHTML = `<p class="muted small">Send this to ${esc(mem.email)} by WhatsApp, text or email:</p><textarea class="input invite-text" rows="7" readonly>${esc(text)}</textarea>`;
    const actions = [{ label: 'Copy message', primary: !navigator.share, onClick: () => { navigator.clipboard.writeText(text).then(() => N.ui.toast('Invite copied')); } }];
    if (navigator.share) actions.push({ label: 'Share…', primary: true, onClick: () => { navigator.share({ text }).catch(() => {}); } });
    N.ui.modal({ title: 'Send the invite', body, actions });
  }

  function teamMenu(team) {
    N.ui.sheet({
      title: team.name,
      html: `<div class="sheet-list"><button data-v="rename">${icon('edit')}Rename team</button><button data-v="delete" class="danger">${icon('trash')}Delete team</button></div>`,
      onClick: async (v) => {
        if (v === 'rename') {
          const name = await N.ui.prompt('Rename team', team.name);
          if (!name) return;
          try { await patch('nook_teams', team.id, { name }); team.name = name; draw(); } catch (e) { fail(e); }
        }
        if (v === 'delete') {
          if (!(await N.ui.confirm(`Delete "${team.name}", its members list and all its tasks? This can't be undone.`, 'Delete team'))) return;
          try { await remove('nook_teams', team.id); data.teams = data.teams.filter((t) => t.id !== team.id); data.tasks = data.tasks.filter((t) => t.team_id !== team.id); data.members = data.members.filter((m) => m.team_id !== team.id); draw(); } catch (e) { fail(e); }
        }
      },
    });
  }

  function memberMenu(team, mem) {
    N.ui.sheet({
      title: mem.name || mem.email,
      html: `<div class="sheet-list"><button data-v="invite">${icon('mail')}Send invite again</button><button data-v="rename">${icon('edit')}Change name</button><button data-v="remove" class="danger">${icon('trash')}Remove from team</button></div>`,
      onClick: async (v) => {
        if (v === 'invite') shareInvite(team, mem);
        if (v === 'rename') {
          const name = await N.ui.prompt('Name', mem.name || '', mem.email);
          if (name == null) return;
          try { await patch('nook_team_members', mem.id, { name }); mem.name = name; draw(); } catch (e) { fail(e); }
        }
        if (v === 'remove') {
          if (!(await N.ui.confirm(`Remove ${mem.name || mem.email} from "${team.name}"? Their tasks stay in the team as unassigned.`, 'Remove'))) return;
          try { await remove('nook_team_members', mem.id); data.members = data.members.filter((m) => m.id !== mem.id); data.tasks.forEach((t) => { if (t.member_id === mem.id) t.member_id = null; }); draw(); } catch (e) { fail(e); }
        }
      },
    });
  }

  function openTask(t) {
    if (!t) return;
    const team = data.teams.find((x) => x.id === t.team_id);
    const isLeader = team && team.owner_id === uid();
    const status = t.done ? `<div class="notice ok">${icon('check')}<div>Done ${esc(new Date(t.done_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</div></div>` : '';
    if (!isLeader) {
      N.ui.modal({
        title: t.title,
        body: `${status}<div class="kv"><span>Team</span><b>${esc(team ? team.name : '')}</b></div>
          ${t.due ? `<div class="kv"><span>Due</span><b>${N.fmtDue(t.due)}</b></div>` : ''}
          ${t.priority !== 'none' ? `<div class="kv"><span>Priority</span><b>${PRI[t.priority]}</b></div>` : ''}
          ${t.notes ? `<div class="task-notes">${esc(t.notes)}</div>` : ''}`,
        actions: [{ label: 'Close' }, { label: t.done ? 'Mark as not done' : 'Mark as done', primary: true, onClick: () => { toggle(t.id); } }],
      });
      return;
    }
    const members = data.members.filter((m) => m.team_id === t.team_id);
    const body = document.createElement('div');
    body.innerHTML = `${status}
      <label class="field"><span>Task</span><input class="input" name="title" value="${esc(t.title)}"></label>
      <div class="field-row">
        <label class="field"><span>Assigned to</span><select class="input" name="member"><option value="">Nobody</option>${members.map((m) => `<option value="${m.id}" ${m.id === t.member_id ? 'selected' : ''}>${who(m)}</option>`).join('')}</select></label>
        <label class="field"><span>Due date</span><input class="input" type="date" name="due" value="${esc(t.due || '')}"></label>
      </div>
      <label class="field"><span>Priority</span><select class="input" name="priority">${Object.entries(PRI).map(([k, l]) => `<option value="${k}" ${t.priority === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Notes for them</span><textarea class="input" name="notes" rows="4">${esc(t.notes || '')}</textarea></label>`;
    const val = (n) => body.querySelector(`[name="${n}"]`).value;
    N.ui.modal({
      title: 'Team task',
      body,
      actions: [
        { label: 'Delete', danger: true, onClick: () => { (async () => { if (!(await N.ui.confirm(`Delete "${t.title}"?`))) return; try { await remove('nook_team_tasks', t.id); data.tasks = data.tasks.filter((x) => x.id !== t.id); draw(); } catch (e) { fail(e); } })(); } },
        { label: 'Cancel' },
        { label: 'Save', primary: true, onClick: () => {
          const upd = { title: val('title').trim() || t.title, member_id: val('member') || null, due: val('due') || null, priority: val('priority'), notes: val('notes') };
          patch('nook_team_tasks', t.id, upd).then(([r]) => { Object.assign(t, r || upd); draw(); }).catch(fail);
        } },
      ],
    });
  }
})();
