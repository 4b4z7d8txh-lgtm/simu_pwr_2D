/* Game bootstrap and main loop. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };

  var sim = new PWR.Simulation();
  var diagram = new PWR.Diagram($('plantCanvas'));
  var panels = new PWR.Panels(sim);
  var ptDiag = new PWR.PTDiagram($('ptCanvas'));
  var trends = new PWR.Trends($('trendCanvas'));
  var autopilot = new PWR.Autopilot();
  window.sim = sim; // handy for curious players / debugging

  var DT = 0.25;          // physics substep, sim seconds
  var speed = 1;          // sim seconds per real second (0 = paused)
  var acc = 0, lastT = performance.now();
  var lastTripped = false;

  // segmented switch: one pressed button out of a set
  function choose(box, i) {
    each(box.querySelectorAll('button'), function (b, j) { b.setAttribute('aria-pressed', String(j === i)); });
  }

  /* ---------------- time acceleration ---------------- */
  var speeds = [0, 1, 10, 60, 300, 900], spdBox = $('spdBox');
  spdBox.innerHTML = speeds.map(function (v) {
    return v ? '<button title="' + v + ' seconds of plant time per second">' + v + 'x</button>'
             : '<button aria-label="Pause" title="Pause (space bar)"><svg class="ic" aria-hidden="true"><use href="#i-pause"/></svg></button>';
  }).join('');
  each(spdBox.children, function (b, i) { b.addEventListener('click', function () { setSpeed(speeds[i]); }); });
  function setSpeed(v) {
    speed = v;
    choose(spdBox, speeds.indexOf(v));
    document.body.classList.toggle('paused', v === 0);
  }
  setSpeed(1);
  var tabbed = false;     // was focus last moved with the keyboard?
  document.addEventListener('pointerdown', function () { tabbed = false; }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Tab') tabbed = true;
    if (e.code !== 'Space' || e.target.tagName === 'INPUT' || document.querySelector('dialog[open]')) return;
    // space presses a button reached with Tab; after a mouse click it still means pause
    if (e.target.tagName === 'BUTTON') { if (tabbed) return; e.target.blur(); }
    e.preventDefault(); setSpeed(speed === 0 ? 1 : 0);
  });

  $('scramBtn').addEventListener('click', function () { sim.scram('manual scram'); });

  /* ---------------- operating mode ----------------
     Manual, semi-auto or auto. Each mode sets the difficulty bands and hands
     the matching control groups to the autopilot; the groups it owns are locked
     and badged so the player can watch the computer adapt them. */
  var modes = ['manual', 'semi', 'auto'];
  var modeCfg = {
    manual: { diff: 'real', scope: [], label: 'Manual',
      title: 'Full real simulation: you operate everything.' },
    semi: { diff: 'beginner', scope: ['sec'], label: 'Semi-auto',
      title: 'You run the primary circuit (reactivity, pressurizer, CVCS, pumps); the computer runs the secondary (steam dump, feedwater, turbine).' },
    auto: { diff: 'real', scope: ['mech', 'react', 'press', 'rcp', 'sec'], label: 'Auto',
      title: 'The computer runs the entire startup; watch the parameters adapt.' }
  };
  var curMode = 'manual', modeBox = $('modeBox');
  modeBox.innerHTML = modes.map(function (m) { return '<button title="' + modeCfg[m].title + '">' + modeCfg[m].label + '</button>'; }).join('');
  each(modeBox.children, function (b, i) { b.addEventListener('click', function () { if (modes[i] !== curMode) applyMode(modes[i]); }); });
  function applyMode(name) {
    curMode = name;
    var m = modeCfg[name];
    PWR.setDifficulty(m.diff);
    autopilot.setScope(m.scope);
    panels.setAutoGroups(autopilot.owned);
    choose(modeBox, modes.indexOf(name));
    sim.log('Operating mode: ' + m.label.toLowerCase() + (name === 'manual' ? '.' : ', computer ' + autopilot.statusText() + '.'), 'info');
  }
  applyMode('semi'); // start with the secondary side automated as a helpful default

  /* ---------------- dialogs ---------------- */
  var manual = $('manual'), report = $('report');
  function openDialog(d) { if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); } }
  function closeDialog(d) { if (d.close) d.close(); else d.removeAttribute('open'); }
  $('manualBtn').addEventListener('click', function () { openDialog(manual); });
  $('manualClose').addEventListener('click', function () { closeDialog(manual); });
  $('repClose').addEventListener('click', function () { closeDialog(report); });
  $('repRestart').addEventListener('click', function () { location.reload(); });
  [manual, report].forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) closeDialog(d); });   // click on the backdrop
  });
  each(manual.querySelectorAll('nav a'), function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); document.querySelector(a.getAttribute('href')).scrollIntoView({ block: 'start' }); });
  });

  /* ---------------- installable app ---------------- */
  if ('serviceWorker' in navigator && /^http/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* runs fine without, just not offline */ });
  }
  var installer = null;
  window.addEventListener('beforeinstallprompt', function (e) { installer = e; $('installBtn').hidden = false; });
  window.addEventListener('appinstalled', function () { $('installBtn').hidden = true; });
  $('installBtn').addEventListener('click', function () {
    if (installer) installer.prompt();
    installer = null; $('installBtn').hidden = true;    // the browser allows one use
  });

  var reported = false;
  function showReport() {
    reported = true;
    var h = Math.floor(sim.t / 3600), m = Math.floor(sim.t / 60) % 60;
    $('repData').innerHTML = [
      ['Final score', Math.round(sim.score)], ['Plant time', h + ' h ' + m + ' min'],
      ['Reactor trips', panels.trips || 'None'], ['Finished in', modeCfg[curMode].label]
    ].map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('');
    openDialog(report);
    trends.report($('repCanvas'), sim, ['Refueling', 'Heatup', 'Criticality', 'Turbine', 'Ramp', 'Full power']);
  }

  /* ---------------- instruments ---------------- */
  var recBox = $('recBox'), spanBox = $('spanBox'), spans = [1, 4, 24];
  each(recBox.children, function (b, i) {
    b.addEventListener('click', function () {
      choose(recBox, i); $('trendCanvas').hidden = i === 1; $('readoutGrid').hidden = i === 0; spanBox.hidden = i === 1;
    });
  });
  spanBox.innerHTML = spans.map(function (h) { return '<button title="Show the last ' + (h === 1 ? 'hour' : h + ' hours') + '">' + h + ' h</button>'; }).join('');
  each(spanBox.children, function (b, i) { b.addEventListener('click', function () { choose(spanBox, i); trends.setSpan(spans[i]); }); });
  choose(spanBox, 1);

  /* ---------------- phone sections and synoptic views ---------------- */
  var tabs = $('tabs').children, scrolls = {};
  function setTab(name) {
    var cur = document.body.dataset.tab; if (cur === name) return;
    scrolls[cur] = window.scrollY; document.body.dataset.tab = name; showTab();
    window.scrollTo(0, scrolls[name] || 0);
  }
  function showTab() { each(tabs, function (b) { if (b.dataset.tab === document.body.dataset.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); }
  each(tabs, function (b) { b.addEventListener('click', function () { setTab(b.dataset.tab); }); });
  $('nextBox').addEventListener('click', function () {
    setTab('proc');
    if (!phone.matches) $('proc').scrollIntoView({ block: 'nearest', behavior: PWR.ui.calm() ? 'auto' : 'smooth' });
  });
  showTab();
  // vital signs and alarms stick just below the header, whatever height it wraps to
  if (window.ResizeObserver) [['top', '--top-h'], ['vitals', '--vit-h']].forEach(function (q) {
    new ResizeObserver(function () { document.documentElement.style.setProperty(q[1], $(q[0]).offsetHeight + 'px'); }).observe($(q[0]));
  });

  var viewBox = $('viewBox'), views = [['primary', 'Primary'], ['secondary', 'Secondary'], ['all', 'Whole unit']];
  var phone = window.matchMedia('(max-width: 759px)');
  viewBox.innerHTML = views.map(function (v) { return '<button>' + v[1] + '</button>'; }).join('');
  function setView(i) { choose(viewBox, i); diagram.setView(views[i][0]); }
  each(viewBox.children, function (b, i) { b.addEventListener('click', function () { setView(i); }); });
  function onSize() { setView(phone.matches ? 0 : 2); }
  if (phone.addEventListener) phone.addEventListener('change', onSize); else phone.addListener(onSize);
  onSize();

  /* ---------------- equipment on the synoptic leads to its controls ---------------- */
  var spots = [
    ['gRcp', 'Coolant pumps', 52, 172, 122, 336], ['gReact', 'Reactor', 214, 196, 186, 462],
    ['gPress', 'Pressurizer', 420, 40, 104, 350], ['gCvcs', 'CVCS', 124, 544, 112, 96],
    ['gDump', 'Steam generator', 548, 100, 150, 342], ['gTurb', 'Turbine-generator', 798, 190, 392, 182],
    ['gDump', 'Condenser and steam dump', 798, 390, 268, 168], ['gDump', 'Feedwater', 796, 610, 200, 84],
    ['gTurb', 'Generator breaker', 1122, 384, 64, 240]
  ];
  var hot = $('hot');
  hot.innerHTML = spots.map(function (s) { return '<button tabindex="-1" title="' + s[1] + ': go to controls" aria-label="' + s[1] + ': go to controls"></button>'; }).join('');   // a pointer shortcut: Tab reaches the controls directly
  each(hot.children, function (b, i) {
    b.addEventListener('click', function () {
      var id = spots[i][0]; if (id === 'gReact' && sim.phase === 0) id = 'gFuel';
      var el = $(id); setTab(id === 'gFuel' ? 'proc' : 'bench');
      el.classList.remove('shut'); el.querySelector('.grp-h').setAttribute('aria-expanded', 'true');
      el.scrollIntoView({ block: 'nearest', behavior: PWR.ui.calm() ? 'auto' : 'smooth' });
      el.classList.remove('ping'); void el.offsetWidth; el.classList.add('ping');
    });
  });
  diagram.onLayout(function () {
    var cv = $('plantCanvas'), cw = cv.clientWidth, ch = cv.clientHeight;
    each(hot.children, function (b, i) {
      // clip to the picture: equipment outside the selected view is not clickable
      var r = diagram.toCss(spots[i][2], spots[i][3], spots[i][4], spots[i][5]);
      var x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), w = Math.min(cw, r.x + r.w) - x0, h = Math.min(ch, r.y + r.h) - y0;
      b.hidden = w < r.w * .5 || h < r.h * .5;
      if (!b.hidden) b.style.cssText = 'left:' + x0.toFixed(1) + 'px;top:' + y0.toFixed(1) + 'px;width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px';
    });
  });

  /* ---------------- main loop ---------------- */
  function clock() {
    var t = Math.floor(sim.t);
    var h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return 'T+' + (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  var clockEl = $('clock'), shown = '', frames = 0;

  function frame(now) {
    var dtReal = Math.max(0, Math.min(0.1, (now - lastT) / 1000));
    lastT = now;
    acc += dtReal * speed;
    var steps = 0;
    while (acc >= DT && steps < 6000) { autopilot.step(sim, DT); sim.step(DT); acc -= DT; steps++; }
    if (steps >= 6000) acc = 0;

    // guardrails: drop acceleration when things get fast or the reactor trips
    if (sim.alarms.HI_SUR && speed > 10) { setSpeed(10); sim.log('Time acceleration reduced: high startup rate.', 'warn'); }
    if (sim.tripped && !lastTripped && speed > 10) setSpeed(10);
    lastTripped = sim.tripped;

    var c = clock(); if (c !== shown) clockEl.textContent = shown = c;
    diagram.draw(sim, speed && !sim.gameOver ? dtReal : 0, dtReal);
    trends.sample(sim);
    if (frames++ % 4 === 0 || trends.hovering()) { trends.draw(sim); ptDiag.draw(sim); }
    panels.refresh(now);
    if (sim.win && !reported) showReport();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
