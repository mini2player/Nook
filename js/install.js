/* Nook — "Get the app" page (#/install): one-tap install where the browser allows it,
   step-by-step for iPhone/iPad and Android otherwise, plus a link to share with others. */
(function () {
  const N = window.Nook, icon = N.icon, esc = N.esc;
  const I = (N.install = { prompt: null });
  let el = null;

  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const iosNonSafari = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  I.platform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  I.standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  I.url = () => location.origin + location.pathname.replace(/index\.html$/, '') + '#/install';

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); I.prompt = e; refresh(); });
  window.addEventListener('appinstalled', () => { I.prompt = null; N.ui.toast('Nook is installed — open it from your home screen'); refresh(); });
  function refresh() { if (el && el.isConnected) I.render(el); if (N.app && N.app.refreshHeader) N.app.refreshHeader(); }

  I.run = async () => {
    if (!I.prompt) { location.hash = '#/install'; return; }
    const p = I.prompt; I.prompt = null;
    p.prompt();
    try { await p.userChoice; } catch (e) { /* ignore */ }
    refresh();
  };

  const step = (n, html) => `<li><span class="step-n">${n}</span><span>${html}</span></li>`;
  const shareIc = '<svg class="inline-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  const dotsIc = '<svg class="inline-ic" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

  function iosCard(here) {
    return `<section class="install-card ${here ? 'here' : ''}" id="get-ios">
      <div class="install-card-head"><span class="os-badge">${icon('phone')}</span><div><h2>iPhone &amp; iPad</h2>${here ? '<span class="chip">This device</span>' : ''}</div></div>
      ${here && iosNonSafari ? `<p class="notice small">Open this page in <b>Safari</b> to install. Copy the link below and paste it into Safari.</p>` : ''}
      <ol class="steps">
        ${step(1, 'Open <b>' + esc(I.url().replace(/^https?:\/\//, '')) + '</b> in <b>Safari</b>')}
        ${step(2, `Tap the <b>Share</b> button ${shareIc} at the bottom (top on iPad)`)}
        ${step(3, 'Scroll down and tap <b>Add to Home Screen</b>')}
        ${step(4, 'Tap <b>Add</b> — Nook appears on your home screen like any app')}
      </ol>
    </section>`;
  }
  function androidCard(here) {
    return `<section class="install-card ${here ? 'here' : ''}" id="get-android">
      <div class="install-card-head"><span class="os-badge">${icon('phone')}</span><div><h2>Android</h2>${here ? '<span class="chip">This device</span>' : ''}</div></div>
      ${here && I.prompt ? `<button class="btn primary block big" data-act="do-install">${icon('install')}<span>Install Nook</span></button><p class="muted small center">One tap — no app store needed.</p>` : ''}
      <ol class="steps">
        ${step(1, 'Open <b>' + esc(I.url().replace(/^https?:\/\//, '')) + '</b> in <b>Chrome</b>')}
        ${step(2, `Tap the menu ${dotsIc} at the top right`)}
        ${step(3, 'Tap <b>Install app</b> (or <b>Add to Home screen</b>)')}
        ${step(4, 'Tap <b>Install</b> — Nook opens full screen from your app drawer')}
      </ol>
    </section>`;
  }
  function desktopCard(here) {
    return `<section class="install-card ${here ? 'here' : ''}" id="get-desktop">
      <div class="install-card-head"><span class="os-badge">${icon('monitor')}</span><div><h2>Computer</h2>${here ? '<span class="chip">This device</span>' : ''}</div></div>
      ${here && I.prompt ? `<button class="btn primary block big" data-act="do-install">${icon('install')}<span>Install Nook</span></button>` : ''}
      <ol class="steps">
        ${step(1, 'Open Nook in <b>Chrome</b> or <b>Edge</b>')}
        ${step(2, `Click the install icon ${icon('install')} at the right end of the address bar`)}
        ${step(3, 'Click <b>Install</b> — Nook gets its own window and a desktop shortcut')}
      </ol>
      <p class="muted small">On a Mac with Safari: <b>File</b> → <b>Add to Dock</b>.</p>
    </section>`;
  }

  I.render = function (root) {
    el = root;
    const p = I.platform;
    const cards = { ios: iosCard, android: androidCard, desktop: desktopCard };
    const order = [p, ...['ios', 'android', 'desktop'].filter((k) => k !== p)];
    root.innerHTML = `<div class="page install-page">
      <div class="install-hero">
        <img src="icons/icon-192.png" alt="" class="install-logo">
        <div>
          <h1>Get Nook on your phone</h1>
          <p class="muted">Install Nook on iPhone, iPad, Android or your computer. It opens full screen, works offline and syncs when you sign in.</p>
        </div>
      </div>
      ${I.standalone() ? `<p class="notice ok">${icon('check')} You're using the installed app.</p>` : ''}
      <div class="quick-get">
        <a class="store-btn ${p === 'ios' ? 'on' : ''}" href="#get-ios" data-jump="get-ios">${icon('phone')}<span><small>Install on</small>iPhone &amp; iPad</span></a>
        <a class="store-btn ${p === 'android' ? 'on' : ''}" href="#get-android" data-jump="get-android">${icon('phone')}<span><small>Install on</small>Android</span></a>
      </div>
      <div class="install-link">
        <span class="small muted">Link to install Nook — send it to your phone or to your team</span>
        <div class="copy-row"><input class="input" readonly value="${esc(I.url())}"><button class="btn" data-act="copy-link">Copy</button>${navigator.share ? `<button class="btn primary" data-act="share-link">Share…</button>` : ''}</div>
      </div>
      <div class="install-cards">${order.map((k) => cards[k](k === p)).join('')}</div>
    </div>`;
  };

  document.addEventListener('click', (e) => {
    if (!el || !el.contains(e.target)) return;
    const j = e.target.closest('[data-jump]');
    if (j) { e.preventDefault(); const t = el.querySelector('#' + j.dataset.jump); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'start' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 900); } return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'do-install') I.run();
    if (b.dataset.act === 'copy-link') {
      const done = () => N.ui.toast('Link copied');
      if (navigator.clipboard) navigator.clipboard.writeText(I.url()).then(done, () => { el.querySelector('.copy-row input').select(); });
      else { el.querySelector('.copy-row input').select(); document.execCommand('copy'); done(); }
    }
    if (b.dataset.act === 'share-link') navigator.share({ title: 'Nook', text: 'Install Nook — boards, notes and tasks:', url: I.url() }).catch(() => {});
  });
})();
