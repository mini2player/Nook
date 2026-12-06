/* Nook — projects, kanban, task tracking */
(function () {
  const N = window.Nook, S = N.store, icon = N.icon, esc = N.esc;
  const P = (N.projects = {});
  const STATUS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
  const PRI = { none: 'No priority', low: 'Low', med: 'Medium', high: 'High' };
  let current = null; // {kind, id, el}

  const proj = (id) => S.state.projects[id];
  const dueChip = (t) => {
    if (!t.due) return '';
    const d = N.dayDiff(t.due);
    const cls = t.status === 'done' ? '' : d < 0 ? 'late' : d === 0 ? 'today' : d <= 2 ? 'soon' : '';
    return `<span class="chip due ${cls}">${icon('tasks')}${N.fmtDue(t.due)}</span>`;
  };
  const fmtDone = (ts) => {
    const d = new Date(ts);
    const day = N.fmtDue(N.isoDate(d));
    return `${day}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  };
  N.fmtDone = fmtDone;
  const priChip = (t) => (t.priority && t.priority !== 'none' ? `<span class="chip pri pri-${t.priority}" title="${PRI[t.priority]} priority">${icon('flag')}${PRI[t.priority]}</span>` : '');
  function setStatus(t, status) {
    t.status = status;
    if (status === 'done') t.doneAt = Date.now(); else delete t.doneAt;
  }
  P.rerender = () => {
    if (!current) return;
    if (current.kind === 'list') P.renderList(current.el);
    else if (current.kind === 'project') P.renderProject(current.el, current.id, true);
    else if (current.kind === 'tasks') P.renderTasks(current.el, true);
  };
  P.unmount = () => { current = null; };

  /* ---------------- project list ---------------- */
  P.renderList = function (el) {
    current = { kind: 'list', el };
    const list = S.projectList();
    el.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Projects</h1><p class="muted">${list.length} project${list.length === 1 ? '' : 's'}</p></div>
        <button class="btn primary" data-act="new">${icon('plus')}<span>New project</span></button></div>
      ${list.length ? `<div class="proj-grid">${list.map((p) => {
        const s = S.projectStats(p);
        const late = p.tasks.filter((t) => t.status !== 'done' && t.due && N.dayDiff(t.due) < 0).length;
        return `<a class="proj-tile" href="#/p/${p.id}" style="--pc:${esc(p.color)}">
          <div class="pt-top"><span class="dot"></span><h3>${esc(p.name)}</h3>${p.due ? `<span class="chip due ${N.dayDiff(p.due) < 0 && s.pct < 100 ? 'late' : ''}">${icon('tasks')}${N.fmtDue(p.due)}</span>` : ''}</div>
          ${p.description ? `<p class="pt-desc">${esc(p.description)}</p>` : ''}
          <div class="progress"><i style="width:${s.pct}%"></i></div>
          <div class="pt-meta"><span>${s.done} of ${s.total} done</span><b>${s.pct}%</b></div>
          <div class="pt-foot"><span><i class="st st-todo"></i>${s.todo} to do</span><span><i class="st st-doing"></i>${s.doing} in progress</span>${late ? `<span class="late">${late} overdue</span>` : ''}</div>
        </a>`;
      }).join('')}<button class="proj-tile proj-new" data-act="new">${icon('plus')}<span>New project</span></button></div>`
      : `<div class="empty-state">${icon('project')}<h3>No projects yet</h3><p class="muted">Projects hold tasks and show your progress.</p><button class="btn primary" data-act="new">${icon('plus')}<span>Create a project</span></button></div>`}
    </div>`;
    el.querySelectorAll('[data-act="new"]').forEach((b) => b.addEventListener('click', async () => {
      const name = await N.ui.prompt('New project', '', 'e.g. Website relaunch', 'Create');
      if (!name) return;
      S.checkpoint();
      const id = S.createProject(name);
      S.save();
      location.hash = '#/p/' + id;
    }));
  };

  /* ---------------- single project ---------------- */
  P.renderProject = function (el, id, keepScroll) {
    const p = proj(id);
    if (!p) { location.hash = '#/projects'; return; }
    current = { kind: 'project', id, el };
    const scroll = keepScroll ? [el.querySelector('.kanban') && el.querySelector('.kanban').scrollLeft, el.querySelector('.page') && el.querySelector('.page').scrollTop] : null;
    const s = S.projectStats(p);
    const mode = p.view || 'board';
    el.innerHTML = `<div class="page project-page" style="--pc:${esc(p.color)}">
      <div class="page-head">
        <div class="ph-left">
          <button class="color-dot" data-act="color" title="Change colour"></button>
          <h1 class="editable" contenteditable="plaintext-only" data-f="name" spellcheck="false">${esc(p.name)}</h1>
        </div>
        <div class="ph-right">
          <div class="seg"><button data-mode="board" class="${mode === 'board' ? 'on' : ''}" title="Board view">${icon('kanban')}<span>Board</span></button><button data-mode="list" class="${mode === 'list' ? 'on' : ''}" title="List view">${icon('list')}<span>List</span></button></div>
          <button class="icon-btn" data-act="delete" title="Delete project">${icon('trash')}</button>
        </div>
      </div>
      <div class="desc editable" contenteditable="plaintext-only" data-f="description" data-ph="Add a description…">${esc(p.description)}</div>
      <div class="progress-card">
        <div class="pc-ring" style="--p:${s.pct}"><span>${s.pct}%</span></div>
        <div class="pc-main">
          <div class="pc-line"><b>${s.done}</b> of <b>${s.total}</b> tasks complete</div>
          <div class="progress big"><i style="width:${s.pct}%"></i></div>
          <div class="pc-stats"><span><i class="st st-todo"></i>${s.todo} to do</span><span><i class="st st-doing"></i>${s.doing} in progress</span><span><i class="st st-done"></i>${s.done} done</span></div>
        </div>
        <label class="pc-due"><span>Project due</span><input type="date" class="input" data-f="due" value="${esc(p.due || '')}"></label>
      </div>
      ${mode === 'board' ? kanbanHTML(p) : listHTML(p)}
    </div>`;
    if (scroll) {
      const k = el.querySelector('.kanban'); if (k && scroll[0]) k.scrollLeft = scroll[0];
      const pg = el.querySelector('.page'); if (pg && scroll[1]) pg.scrollTop = scroll[1];
    }
    bindProject(el, p);
  };

  function taskCard(t) {
    return `<div class="task-card ${t.status === 'done' ? 'done' : ''}" data-tid="${t.id}">
      <button class="chk" data-act="toggle" aria-label="Mark done">${icon('check')}</button>
      <div class="tc-body"><div class="tc-title">${esc(t.title)}</div>
        ${t.due || (t.priority && t.priority !== 'none') || t.notes ? `<div class="tc-meta">${priChip(t)}${dueChip(t)}${t.notes ? `<span class="chip">${icon('notes')}</span>` : ''}</div>` : ''}
      </div>
      <span class="grip" title="Drag to move">${icon('grip')}</span>
    </div>`;
  }
  function kanbanHTML(p) {
    return `<div class="kanban">${STATUS.map(([k, label]) => {
      const tasks = p.tasks.filter((t) => t.status === k);
      return `<section class="col" data-status="${k}">
        <header><span class="st st-${k}"></span><span>${label}</span><span class="count">${tasks.length}</span></header>
        <div class="col-list">${tasks.map(taskCard).join('')}</div>
        <form class="add-task" data-status="${k}"><input class="input" placeholder="+ Add a task" enterkeyhint="done"></form>
      </section>`;
    }).join('')}</div>`;
  }
  function listHTML(p) {
    const order = { doing: 0, todo: 1, done: 2 };
    const tasks = [...p.tasks].sort((a, b) => order[a.status] - order[b.status]);
    return `<div class="task-list-wrap">
      <form class="add-task wide" data-status="todo"><input class="input" placeholder="+ Add a task and press Enter" enterkeyhint="done"></form>
      <div class="task-rows">${tasks.map((t) => `<div class="task-row ${t.status === 'done' ? 'done' : ''}" data-tid="${t.id}">
        <button class="chk" data-act="toggle">${icon('check')}</button>
        <div class="tr-title">${esc(t.title)}</div>
        <span class="status-pill sp-${t.status}">${STATUS.find((s) => s[0] === t.status)[1]}</span>
        ${priChip(t)}${dueChip(t)}
      </div>`).join('') || '<p class="muted pad">No tasks yet.</p>'}</div>
    </div>`;
  }

  function bindProject(el, p) {
    // inline edits
    el.querySelectorAll('[data-f]').forEach((f) => {
      const key = f.dataset.f;
      if (f.tagName === 'INPUT') {
        f.addEventListener('change', () => { S.checkpoint(); p[key] = f.value; S.save(); });
        return;
      }
      f.addEventListener('focus', () => S.beginEdit());
      f.addEventListener('input', () => { S.touchEdit(); p[key] = f.innerText.trim(); S.save(); if (key === 'name') N.app.refreshHeader(); });
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && key === 'name') { e.preventDefault(); f.blur(); } });
      f.addEventListener('blur', () => { if (key === 'name' && !p.name) { p.name = 'Untitled project'; f.textContent = p.name; S.save(); } });
    });
    el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { p.view = b.dataset.mode; S.save(); P.renderProject(el, p.id); }));
    el.querySelector('[data-act="delete"]').addEventListener('click', async () => {
      if (!(await N.ui.confirm(`Delete "${p.name}" and its ${p.tasks.length} tasks?`))) return;
      S.checkpoint();
      delete S.state.projects[p.id];
      S.state.projectOrder = S.state.projectOrder.filter((x) => x !== p.id);
      S.save();
      location.hash = '#/projects';
      N.ui.toast('Project deleted', { label: 'Undo', fn: () => { N.app.undo(); location.hash = '#/p/' + p.id; } });
    });
    el.querySelector('[data-act="color"]').addEventListener('click', () => {
      N.ui.sheet({
        title: 'Project colour',
        html: `<div class="swatches big">${N.PROJECT_COLORS.map((c) => `<button class="swatch ${c === p.color ? 'on' : ''}" data-v="${c}" style="background:${c}"></button>`).join('')}</div>`,
        onClick: (c) => { S.checkpoint(); p.color = c; S.save(); P.renderProject(el, p.id, true); },
      });
    });
    el.querySelectorAll('form.add-task').forEach((form) => form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input');
      const title = input.value.trim();
      if (!title) return;
      S.checkpoint();
      const t = { id: N.uid(), title, status: 'todo', priority: 'none', due: '', notes: '', created: Date.now() };
      setStatus(t, form.dataset.status);
      p.tasks.push(t);
      S.save();
      P.renderProject(el, p.id, true);
      const again = el.querySelector(`form.add-task[data-status="${form.dataset.status}"] input`);
      again && again.focus();
    }));
    el.querySelector('.project-page').addEventListener('click', (e) => {
      const card = e.target.closest('[data-tid]');
      if (!card) return;
      const t = p.tasks.find((x) => x.id === card.dataset.tid);
      if (e.target.closest('[data-act="toggle"]')) {
        S.checkpoint(); setStatus(t, t.status === 'done' ? 'todo' : 'done'); S.save();
        P.renderProject(el, p.id, true);
        return;
      }
      if (card.dataset.dragged) { delete card.dataset.dragged; return; }
      P.openTask(p.id, t.id);
    });
    bindKanbanDrag(el, p);
  }

  /* pointer-based drag between columns (works with touch via the grip) */
  function bindKanbanDrag(el, p) {
    const kanban = el.querySelector('.kanban');
    if (!kanban) return;
    kanban.addEventListener('pointerdown', (e) => {
      const card = e.target.closest('.task-card');
      if (!card || e.target.closest('[data-act]')) return;
      if (e.pointerType !== 'mouse' && !e.target.closest('.grip')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY;
      const r = card.getBoundingClientRect();
      let ghost = null, ph = null;
      const move = (ev) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
          ghost = card.cloneNode(true);
          ghost.classList.add('task-ghost');
          ghost.style.width = r.width + 'px';
          document.body.appendChild(ghost);
          ph = document.createElement('div');
          ph.className = 'task-ph';
          ph.style.height = r.height + 'px';
          card.after(ph);
          card.classList.add('drag-src');
          document.body.classList.add('is-dragging');
        }
        ev.preventDefault();
        ghost.style.transform = `translate(${ev.clientX - (sx - r.left)}px, ${ev.clientY - (sy - r.top)}px) rotate(2deg)`;
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const col = under && under.closest('.col');
        if (!col) return;
        const list = col.querySelector('.col-list');
        const cards = [...list.querySelectorAll('.task-card:not(.drag-src)')];
        const before = cards.find((c) => { const b = c.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
        if (before) list.insertBefore(ph, before); else list.appendChild(ph);
        el.querySelectorAll('.col').forEach((c) => c.classList.toggle('drop-col', c === col));
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!ghost) return;
        card.dataset.dragged = '1';
        setTimeout(() => delete card.dataset.dragged, 50);
        document.body.classList.remove('is-dragging');
        ghost.remove();
        const col = ph.closest('.col');
        const nextCard = ph.nextElementSibling && ph.nextElementSibling.closest('.task-card');
        const t = p.tasks.find((x) => x.id === card.dataset.tid);
        S.checkpoint();
        p.tasks.splice(p.tasks.indexOf(t), 1);
        setStatus(t, col.dataset.status);
        if (nextCard && nextCard !== card) p.tasks.splice(p.tasks.findIndex((x) => x.id === nextCard.dataset.tid), 0, t);
        else {
          let last = -1;
          p.tasks.forEach((x, i) => { if (x.status === t.status) last = i; });
          p.tasks.splice(last + 1, 0, t);
        }
        S.save();
        P.renderProject(el, p.id, true);
      };
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  /* ---------------- task drawer ---------------- */
  P.openTask = function (pid, tid) {
    const p = proj(pid);
    const t = p && p.tasks.find((x) => x.id === tid);
    if (!t) return;
    let touched = false;
    const touch = () => { if (!touched) { S.checkpoint(); touched = true; } };
    const wrap = document.createElement('div');
    wrap.className = 'drawer-wrap';
    wrap.innerHTML = `<aside class="drawer" role="dialog" aria-label="Task">
      <div class="drawer-head">
        <span class="chip proj-chip" style="--pc:${esc(p.color)}"><i></i>${esc(p.name)}</span>
        <div class="spacer"></div>
        <button class="icon-btn" data-act="delete" title="Delete task">${icon('trash')}</button>
        <button class="icon-btn" data-act="close" title="Close">${icon('x')}</button>
      </div>
      <textarea class="task-title-input" rows="1" placeholder="Task name">${esc(t.title)}</textarea>
      <div class="field"><span>Status</span><div class="seg full">${STATUS.map(([k, l]) => `<button data-status="${k}" class="${t.status === k ? 'on' : ''}"><i class="st st-${k}"></i>${l}</button>`).join('')}</div></div>
      <div class="field-row">
        <label class="field"><span>Due date</span><input type="date" class="input" data-k="due" value="${esc(t.due || '')}"></label>
        <label class="field"><span>Priority</span><select class="input" data-k="priority">${Object.entries(PRI).map(([k, l]) => `<option value="${k}" ${t.priority === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>Project</span><select class="input" data-k="project">${S.projectList().map((x) => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field grow"><span>Notes</span><textarea class="input notes" data-k="notes" placeholder="Details, links, ideas…">${esc(t.notes || '')}</textarea></label>
      <div class="drawer-foot muted">Created ${new Date(t.created || Date.now()).toLocaleDateString()}${t.doneAt ? ' · Completed ' + new Date(t.doneAt).toLocaleDateString() : ''}</div>
    </aside>`;
    document.getElementById('layer').appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    let owner = p;
    const title = wrap.querySelector('.task-title-input');
    const grow = () => { title.style.height = 'auto'; title.style.height = title.scrollHeight + 'px'; };
    grow();
    title.addEventListener('input', () => { touch(); t.title = title.value.replace(/\n/g, ' '); S.save(); grow(); });
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
    wrap.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      touch(); setStatus(t, b.dataset.status); S.save();
      wrap.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    wrap.querySelectorAll('[data-k]').forEach((f) => f.addEventListener(f.tagName === 'TEXTAREA' ? 'input' : 'change', () => {
      touch();
      const k = f.dataset.k;
      if (k === 'project') {
        const np = proj(f.value);
        owner.tasks.splice(owner.tasks.indexOf(t), 1);
        np.tasks.push(t);
        owner = np;
        const chip = wrap.querySelector('.proj-chip');
        chip.style.setProperty('--pc', np.color);
        chip.innerHTML = `<i></i>${esc(np.name)}`;
      } else t[k] = f.value;
      S.save();
    }));
    const close = () => {
      if (!t.title.trim()) { t.title = 'Untitled task'; S.save(); }
      wrap.classList.remove('in');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => wrap.remove(), 200);
      P.rerender();
      N.canvas.rerender();
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('[data-act="close"]').addEventListener('click', close);
    wrap.querySelector('[data-act="delete"]').addEventListener('click', () => {
      S.checkpoint();
      owner.tasks.splice(owner.tasks.indexOf(t), 1);
      S.save();
      close();
      N.ui.toast('Task deleted', { label: 'Undo', fn: () => N.app.undo() });
    });
    if (!t.title) title.focus();
  };

  /* ---------------- My tasks (across projects) ---------------- */
  let lastProject = null;
  let showDone = false;
  P.renderTasks = function (el) {
    current = { kind: 'tasks', el };
    const projects = S.projectList();
    const all = [];
    projects.forEach((p) => p.tasks.forEach((t) => all.push({ t, p })));
    const open = all.filter((x) => x.t.status !== 'done');
    const groups = [
      ['Overdue', open.filter((x) => x.t.due && N.dayDiff(x.t.due) < 0), 'late'],
      ['Today', open.filter((x) => x.t.due && N.dayDiff(x.t.due) === 0), 'today'],
      ['Next 7 days', open.filter((x) => x.t.due && N.dayDiff(x.t.due) > 0 && N.dayDiff(x.t.due) <= 7), ''],
      ['Later', open.filter((x) => x.t.due && N.dayDiff(x.t.due) > 7), ''],
      ['No date', open.filter((x) => !x.t.due), ''],
    ];
    const priRank = { high: 0, med: 1, low: 2, none: 3 };
    groups.forEach((g) => g[1].sort((a, b) => (a.t.due || '').localeCompare(b.t.due || '') || priRank[a.t.priority || 'none'] - priRank[b.t.priority || 'none']));
    const weekAgo = Date.now() - 7 * 86400000;
    const doneRecent = all.filter((x) => x.t.status === 'done').sort((a, b) => (b.t.doneAt || 0) - (a.t.doneAt || 0));
    const doneWeek = doneRecent.filter((x) => (x.t.doneAt || 0) > weekAgo).length;
    if (!lastProject || !proj(lastProject)) lastProject = projects[0] && projects[0].id;
    const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

    const row = ({ t, p }) => `<div class="task-row ${t.status === 'done' ? 'done' : ''}" data-pid="${p.id}" data-tid="${t.id}">
      <button class="chk" data-act="toggle">${icon('check')}</button>
      <div class="tr-title">${esc(t.title)}</div>
      <span class="chip proj-chip" style="--pc:${esc(p.color)}"><i></i>${esc(p.name)}</span>
      ${priChip(t)}${dueChip(t)}
    </div>`;

    el.innerHTML = `<div class="page tasks-page">
      <div class="page-head"><div><h1>My tasks</h1><p class="muted">${today}</p></div></div>
      <div class="stat-row">
        <div class="stat ${groups[0][1].length ? 'warn' : ''}"><b>${groups[0][1].length}</b><span>Overdue</span></div>
        <div class="stat"><b>${groups[1][1].length}</b><span>Due today</span></div>
        <div class="stat"><b>${open.length}</b><span>Open</span></div>
        <div class="stat good"><b>${doneWeek}</b><span>Done this week</span></div>
      </div>
      <form class="quick-add">
        <input class="input qa-title" placeholder="Add a task…" enterkeyhint="done">
        <select class="input qa-project" title="Project">${projects.map((p) => `<option value="${p.id}" ${p.id === lastProject ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="__new">+ New project…</option></select>
        <input class="input qa-due" type="date" title="Due date" value="">
        <button class="btn primary" type="submit">${icon('plus')}<span>Add</span></button>
      </form>
      ${open.length ? groups.filter((g) => g[1].length).map(([name, items, cls]) => `<section class="task-group">
          <h2 class="${cls}">${name}<span class="count">${items.length}</span></h2>
          <div class="task-rows">${items.map(row).join('')}</div></section>`).join('')
        : `<div class="empty-state">${icon('check')}<h3>All clear</h3><p class="muted">No open tasks. Add one above.</p></div>`}
      ${doneRecent.length ? `<section class="task-group">
          <button class="h2-btn" data-act="toggle-done">${icon('chevron', showDone ? 'rot' : '')}Completed<span class="count">${doneRecent.length}</span></button>
          ${showDone ? projects.map((p) => {
            const done = doneRecent.filter((x) => x.p.id === p.id);
            if (!done.length) return '';
            return `<div class="done-group"><h3 class="done-head" style="--pc:${esc(p.color)}"><span class="dot"></span>${esc(p.name)}<span class="count">${done.length}</span></h3>
              <div class="task-rows">${done.slice(0, 50).map(({ t }) => `<div class="task-row done" data-pid="${p.id}" data-tid="${t.id}">
                <button class="chk" data-act="toggle">${icon('check')}</button>
                <div class="tr-title">${esc(t.title)}</div>
                ${priChip(t)}${t.doneAt ? `<span class="chip done-at" title="Completed">${icon('check')}${fmtDone(t.doneAt)}</span>` : ''}
              </div>`).join('')}</div></div>`;
          }).join('') : ''}</section>` : ''}
    </div>`;

    const form = el.querySelector('.quick-add');
    const sel = form.querySelector('.qa-project');
    sel.addEventListener('change', async () => {
      if (sel.value !== '__new') { lastProject = sel.value; return; }
      const name = await N.ui.prompt('New project', '', 'Project name', 'Create');
      if (name) { S.checkpoint(); lastProject = S.createProject(name); S.save(); }
      P.renderTasks(el);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = form.querySelector('.qa-title').value.trim();
      if (!title) return;
      S.checkpoint();
      let pid = sel.value;
      if (!pid || pid === '__new' || !proj(pid)) pid = S.createProject('Inbox');
      lastProject = pid;
      proj(pid).tasks.push({ id: N.uid(), title, status: 'todo', priority: 'none', due: form.querySelector('.qa-due').value, notes: '', created: Date.now() });
      S.save();
      P.renderTasks(el);
      el.querySelector('.qa-title').focus();
    });
    el.querySelector('.page').addEventListener('click', (e) => {
      if (e.target.closest('[data-act="toggle-done"]')) { showDone = !showDone; P.renderTasks(el); return; }
      const r = e.target.closest('.task-row');
      if (!r) return;
      const p = proj(r.dataset.pid), t = p.tasks.find((x) => x.id === r.dataset.tid);
      if (e.target.closest('[data-act="toggle"]')) {
        S.checkpoint(); setStatus(t, t.status === 'done' ? 'todo' : 'done'); S.save();
        r.classList.toggle('done', t.status === 'done');
        setTimeout(() => P.renderTasks(el), 350);
        return;
      }
      P.openTask(p.id, t.id);
    });
  };

  /* ---------------- pick a project (for board cards) ---------------- */
  P.pick = function () {
    return new Promise((resolve) => {
      let result = null;
      const list = S.projectList();
      const body = document.createElement('div');
      body.innerHTML = `<div class="pick-list">${list.map((p) => {
        const s = S.projectStats(p);
        return `<button class="pick-row" data-id="${p.id}" style="--pc:${esc(p.color)}"><span class="dot"></span><span class="grow">${esc(p.name)}</span><span class="muted">${s.pct}%</span></button>`;
      }).join('') || '<p class="muted">No projects yet — create one below.</p>'}</div>
      <form class="pick-new"><input class="input" placeholder="New project name"><button class="btn primary" type="submit">Create</button></form>`;
      const m = N.ui.modal({ title: 'Add a project card', body, onClose: () => resolve(result) });
      body.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) { result = b.dataset.id; m.close(); } });
      body.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = body.querySelector('input').value.trim();
        if (!name) return;
        S.checkpoint();
        result = S.createProject(name);
        S.save();
        m.close();
      });
      if (!list.length) setTimeout(() => body.querySelector('input').focus(), 30);
    });
  };
})();
