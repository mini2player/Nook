/* Nook — full screen sketch editor (pen, marker, eraser) */
(function () {
  const N = window.Nook, icon = N.icon;
  const COLORS = ['#1d1d1f', '#e8775a', '#e6b450', '#3fa36b', '#3b82f6', '#8b5cf6', '#e86a9a', '#ffffff'];
  const SIZES = [3, 7, 14];
  const W = N.SKETCH_W, H = N.SKETCH_H;

  N.sketch = {
    open(initialPaths, onDone) {
      let paths = JSON.parse(JSON.stringify(initialPaths || []));
      const redo = [];
      let tool = 'pen', color = COLORS[0], size = SIZES[0];
      let cur = null, curEl = null, erasing = false, activePointer = null;

      const wrap = document.createElement('div');
      wrap.className = 'sketch-editor';
      wrap.innerHTML = `
        <div class="sk-bar">
          <div class="sk-group sk-tools">
            <button data-tool="pen" class="on" title="Pen">${icon('sketch')}</button>
            <button data-tool="marker" title="Highlighter">${icon('marker')}</button>
            <button data-tool="eraser" title="Eraser">${icon('eraser')}</button>
          </div>
          <div class="sk-group sk-colors">${COLORS.map((c, i) => `<button class="sk-color ${i === 0 ? 'on' : ''}" data-color="${c}" style="--c:${c}" title="${c}"></button>`).join('')}</div>
          <div class="sk-group sk-sizes">${SIZES.map((s, i) => `<button data-size="${s}" class="${i === 0 ? 'on' : ''}" title="Size ${s}"><i style="width:${4 + s}px;height:${4 + s}px"></i></button>`).join('')}</div>
          <div class="sk-group">
            <button data-act="undo" title="Undo">${icon('undo')}</button>
            <button data-act="redo" title="Redo">${icon('redo')}</button>
            <button data-act="clear" title="Clear">${icon('trash')}</button>
          </div>
          <div class="sk-spacer"></div>
          <div class="sk-group">
            <button class="btn" data-act="cancel">Cancel</button>
            <button class="btn primary" data-act="done">Done</button>
          </div>
        </div>
        <div class="sk-stage"><svg class="sk-svg" viewBox="0 0 ${W} ${H}"><g class="sk-g"></g></svg></div>`;
      document.getElementById('layer').appendChild(wrap);
      const svg = wrap.querySelector('.sk-svg'), g = wrap.querySelector('.sk-g'), stage = wrap.querySelector('.sk-stage');

      function fit() {
        const r = stage.getBoundingClientRect();
        const s = Math.min((r.width - 24) / W, (r.height - 24) / H);
        svg.style.width = W * s + 'px';
        svg.style.height = H * s + 'px';
      }
      fit();
      window.addEventListener('resize', fit);

      const pathEl = (p) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        el.setAttribute('d', N.strokePath(p.p));
        el.setAttribute('stroke', p.c);
        el.setAttribute('stroke-width', p.s);
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke-linecap', 'round');
        el.setAttribute('stroke-linejoin', 'round');
        if (p.hl) el.setAttribute('opacity', '0.35');
        return el;
      };
      const draw = () => { g.innerHTML = ''; paths.forEach((p) => g.appendChild(pathEl(p))); };
      draw();

      const pt = (e) => {
        const r = svg.getBoundingClientRect();
        return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
      };
      const eraseAt = ([x, y]) => {
        const rad = 16;
        const before = paths.length;
        paths = paths.filter((p) => {
          for (let i = 0; i < p.p.length; i += 2) {
            if (Math.hypot(p.p[i] - x, p.p[i + 1] - y) < rad + p.s / 2) return false;
          }
          return true;
        });
        if (paths.length !== before) draw();
      };

      svg.addEventListener('pointerdown', (e) => {
        if (activePointer !== null) return;
        activePointer = e.pointerId;
        svg.setPointerCapture(e.pointerId);
        const p = pt(e);
        if (tool === 'eraser') { erasing = true; redo.length = 0; eraseAt(p); return; }
        cur = { c: color, s: tool === 'marker' ? size * 3 : size, p: [...p] };
        if (tool === 'marker') cur.hl = 1;
        curEl = pathEl(cur);
        g.appendChild(curEl);
      });
      svg.addEventListener('pointermove', (e) => {
        if (e.pointerId !== activePointer) return;
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ev of events) {
          const p = pt(ev);
          if (erasing) { eraseAt(p); continue; }
          if (!cur) continue;
          const n = cur.p.length;
          if (Math.hypot(p[0] - cur.p[n - 2], p[1] - cur.p[n - 1]) < 2) continue;
          cur.p.push(p[0], p[1]);
        }
        if (cur) curEl.setAttribute('d', N.strokePath(cur.p));
      });
      const end = (e) => {
        if (e.pointerId !== activePointer) return;
        activePointer = null;
        if (cur) { paths.push(cur); redo.length = 0; }
        cur = null; curEl = null; erasing = false;
      };
      svg.addEventListener('pointerup', end);
      svg.addEventListener('pointercancel', end);

      const close = (save) => {
        window.removeEventListener('resize', fit);
        document.removeEventListener('keydown', onKey, true);
        wrap.remove();
        if (save) onDone(paths);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(true); }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); e.shiftKey ? act('redo') : act('undo'); }
      };
      document.addEventListener('keydown', onKey, true);

      function act(a) {
        if (a === 'undo' && paths.length) { redo.push(paths.pop()); draw(); }
        if (a === 'redo' && redo.length) { paths.push(redo.pop()); draw(); }
        if (a === 'clear' && paths.length) { redo.push(...paths.reverse()); paths = []; draw(); }
        if (a === 'cancel') close(false);
        if (a === 'done') close(true);
      }

      wrap.querySelector('.sk-bar').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.tool) { tool = b.dataset.tool; wrap.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x === b)); }
        if (b.dataset.color) {
          color = b.dataset.color;
          wrap.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b));
          if (tool === 'eraser') { tool = 'pen'; wrap.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === 'pen')); }
        }
        if (b.dataset.size) { size = +b.dataset.size; wrap.querySelectorAll('[data-size]').forEach((x) => x.classList.toggle('on', x === b)); }
        if (b.dataset.act) act(b.dataset.act);
      });
    },
  };
})();
