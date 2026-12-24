/* Operator interface: control bench, procedure, event log, annunciator and
 * plant data. DOM construction and binding only; the plant lives in
 * simulation.js and is touched here through sim.ctrl and its action methods. */
var PWR = (typeof window !== 'undefined') ? (window.PWR = window.PWR || {}) : {};

PWR.Panels = function (sim) {
  var $ = function (id) { return document.getElementById(id); };
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };
  function icon(n) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // write to the DOM only when something actually changed
  function text(el, v) { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } }
  function flag(el, cls, on) { on = !!on; if (el['_c' + cls] !== on) { el['_c' + cls] = on; el.classList.toggle(cls, on); } }
  var num = PWR.ui.num;
  function css(el, prop, v) { if (el['_s' + prop] !== v) { el['_s' + prop] = v; el.style.setProperty(prop, v); } }

  /* ---------------- building blocks ---------------- */
  function seg(id, label, opts) {
    return '<div class="seg" id="' + id + '" role="group" aria-label="' + label + '">' + opts.map(function (o, i) {
      return '<button data-i="' + i + '" aria-pressed="false">' + o + '</button>';
    }).join('') + '</div>';
  }
  // long and short form of a label; the short one shows in the narrowest groups
  function either(long, short) { return '<span class="w">' + long + '</span><span class="n">' + short + '</span>'; }
  function fader(id, label, min, max, val, unit, step, short) {
    step = step || 1;
    return '<div class="ctl fader"><div class="ctl-l"><label for="' + id + '">' + (short ? either(label, short) : label) + '</label>' +
      '<output id="' + id + 'V" for="' + id + '"></output></div><div class="fader-r">' +
      '<button class="btn nudge" id="' + id + 'Dn" title="−' + step + ' ' + unit + '" aria-label="' + label + ': decrease by ' + step + ' ' + unit + '">−</button>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-unit="' + unit + '">' +
      '<button class="btn nudge" id="' + id + 'Up" title="+' + step + ' ' + unit + '" aria-label="' + label + ': increase by ' + step + ' ' + unit + '">+</button>' +
      '</div></div>';
  }
  // <span class="x"> marks words that give way when the group gets narrow
  function bank(key, name, kind, cls) {
    return '<div class="ctl"><div class="ctl-l"><span><i class="sw ' + cls + '"></i>' + name + '<span class="x"> ' + kind + '</span></span><output id="' + key + 'Pos"></output></div>' +
      '<div class="bar ' + cls + '"><i id="' + key + 'Bar"></i></div>' + seg('seg' + key.toUpperCase(), name + ' ' + kind, ['In', 'Hold', 'Out']) + '</div>';
  }
  function cell(label, body) { return '<div class="ctl"><div class="ctl-l"><span>' + label + '</span></div>' + body + '</div>'; }
  function group(id, grp, title, tag, body, short) {
    return '<section class="grp pane" id="' + id + '" data-grp="' + grp + '">' +
      '<h3><button class="grp-h" aria-expanded="true" title="' + title + ' (' + tag + ')"><span class="t">' + (short ? either(title, short) : title) + '</span><span class="badge">' + icon('lock') + 'Auto</span><abbr>' + tag + '</abbr>' + icon('chev') + '</button></h3>' +
      '<div class="grp-b">' + body + '</div></section>';
  }

  /* ---------------- control bench ---------------- */
  $('bench').innerHTML =
    group('gReact', 'react', 'Reactivity', 'RGL',
      '<div class="cols">' + bank('cb', 'Control', 'bank', 'cb') + bank('sd', 'Shutdown', 'banks', 'sd') + '</div>' +
      '<div class="cols boron"><div class="ctl"><div class="ctl-l"><span>Boron<span class="x"> makeup</span></span><output id="boronV"></output></div>' +
        seg('segBor', 'CVCS makeup', ['Borate', 'Normal', 'Dilute']) + '</div>' +
      '<div class="ctl"><div class="ctl-l"><span id="protName"></span></div><button class="btn" id="btnReset">Reset trip</button></div></div>') +

    group('gPress', 'press', 'Pressurizer', 'RCP-PZR',
      '<div class="cols prz">' + fader('slHeat', 'Prop. heaters', 0, 100, 0, '%', 1, 'Heaters') +
        cell('Backup', '<button class="btn sw-btn" id="btnBkup" aria-pressed="false" aria-label="Backup heaters"><i class="lamp amber"></i><span>Off</span></button>') +
        fader('slSpray', 'Spray valve', 0, 100, 0, '%', 1, 'Spray') +
        cell('PORV', '<span class="ind-l" id="porvInd"><i class="lamp red"></i><span>Shut</span></span>') + '</div>') +

    group('gCvcs', 'press', 'CVCS', 'RCV',
      fader('slChg', 'Charging flow', 0, 40, 5, 'kg/s', 0.1, 'Charging') + fader('slLtd', 'Letdown flow', 0, 40, 5, 'kg/s', 0.1, 'Letdown') +
      '<p class="note" id="cvcsNet"></p>') +

    group('gRcp', 'rcp', 'Coolant pumps', 'GMPP',
      '<div class="pumps">' + [0, 1, 2, 3].map(function (i) {
        return '<button class="btn sw-btn" data-rcp="' + i + '" aria-pressed="false" aria-label="Reactor coolant pump ' + (i + 1) + '"><i class="lamp"></i><span>RCP ' + (i + 1) + '</span></button>';
      }).join('') + '</div><p class="note" id="rcpNote"></p>', 'Pumps') +

    group('gDump', 'sec', 'Steam and feed', 'GCT/ARE',
      fader('slDump', 'Steam dump', 0, 100, 0, '%') + fader('slFeed', 'Feedwater', 0, 110, 0, '%') +
      '<p class="note"><span id="sgFlows"></span><span class="w"> kg/s</span></p>', 'Steam, feed') +

    group('gTurb', 'sec', 'Turbine-generator', 'GTA',
      '<div class="cols">' + cell('<span class="y">Turbine </span><output id="rpmV"></output>', '<button class="btn sw-btn" id="btnLatch" aria-label="Latch and roll the turbine"><i class="lamp"></i><span>Latch<span class="x"> &amp; roll</span></span></button>') +
        cell('Breaker <output id="brkV"></output>', '<button class="btn sw-btn" id="btnSync" aria-label="Synchronize: close the generator breaker"><i class="lamp"></i><span>Sync<span class="x">hronize</span></span></button>') + '</div>' +
      fader('slLoad', 'Load setpoint', 0, 1120, 0, 'MWe', 10) + '<p class="note" id="genNote"></p>');

  // fueling only exists in phase 1, so it lives with the procedure
  $('fuelBox').innerHTML = group('gFuel', 'mech', 'Fueling', 'PMC',
    '<div class="ctl"><div class="ctl-l"><span>Fuel assemblies loaded</span><output id="loadPct"></output></div><div class="bar"><i id="loadBar"></i></div></div>' +
    '<div class="fuel-b"><button class="btn" id="btnLoad">Load core</button><button class="btn" id="btnHead">Install head</button>' +
    '<button class="btn" id="btnFill">Fill and vent</button></div>');

  // every control group folds away: click its header
  each(document.querySelectorAll('.grp-h'), function (h) {
    h.addEventListener('click', function () {
      var shut = h.closest('.grp').classList.toggle('shut');
      h.setAttribute('aria-expanded', String(!shut));
    });
  });

  /* ---------------- switches ---------------- */
  function pressed(btns, i) {
    each(btns, function (b, j) { var v = String(j === i); if (b._p !== v) { b._p = v; b.setAttribute('aria-pressed', v); } });
  }
  function bindSeg(id, fn, def) {
    var el = $(id), btns = el.querySelectorAll('button');
    el._show = function (i) { pressed(btns, i); };
    el._set = function (i) { el._show(i); fn(i); };
    each(btns, function (b) { b.addEventListener('click', function () { el._set(+b.dataset.i); }); });
    el._set(def);
  }
  bindSeg('segCB', function (i) { sim.ctrl.rodDir = i - 1; }, 1);
  bindSeg('segSD', function (i) { sim.ctrl.sdDir = i - 1; }, 1);
  bindSeg('segBor', function (i) { sim.ctrl.cvcs = ['borate', 'normal', 'dilute'][i]; }, 1);

  /* ---------------- faders ---------------- */
  var faders = {};
  function bindFader(id, key) {
    var el = $(id), out = $(id + 'V'), step = parseFloat(el.step) || 1, dec = step < 1 ? 1 : 0;
    var mn = parseFloat(el.min), mx = parseFloat(el.max), held = false, unit = el.dataset.unit;
    function show() {
      text(out, (+el.value).toFixed(dec) + ' ' + unit);
      css(el, '--p', (100 * (el.value - mn) / (mx - mn)).toFixed(1) + '%');
    }
    function apply() { sim.ctrl[key] = el._v = +el.value; show(); }
    el.addEventListener('input', apply);
    el.addEventListener('pointerdown', function () { held = true; });
    ['pointerup', 'pointercancel', 'change', 'blur'].forEach(function (ev) { el.addEventListener(ev, function () { held = false; }); });
    function nudge(d) {
      // snap to the step grid so repeated taps stay tidy (e.g. 5.0, 5.1, 5.2)
      el.value = Math.min(mx, Math.max(mn, Math.round((+el.value + d) / step) * step)); apply();
    }
    holdRepeat($(id + 'Dn'), function () { nudge(-step); });
    holdRepeat($(id + 'Up'), function () { nudge(step); });
    // reflect the plant's value back, so automatic moves show live; never fight a drag
    faders[id] = function () {
      var v = Math.max(mn, Math.min(mx, sim.ctrl[key]));
      if (!held && el._v !== v) { el._v = v; el.value = v; }
      show();
    };
    show();
  }
  // fire once on press, then auto-repeat while held (mouse, touch or keyboard)
  function holdRepeat(btn, fn) {
    var iv, to;
    function stop() { clearTimeout(to); clearInterval(iv); }
    btn.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      e.preventDefault(); stop(); fn();
      to = setTimeout(function () { iv = setInterval(fn, 90); }, 350);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { btn.addEventListener(ev, stop); });
    btn.addEventListener('click', function (e) { if (e.detail === 0) fn(); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  bindFader('slHeat', 'heater'); bindFader('slSpray', 'spray');
  bindFader('slChg', 'charging'); bindFader('slLtd', 'letdown');
  bindFader('slDump', 'dump'); bindFader('slFeed', 'feed');
  bindFader('slLoad', 'turbTarget');

  /* ---------------- push-buttons ---------------- */
  $('btnBkup').addEventListener('click', function () { sim.ctrl.heaterBackup = !sim.ctrl.heaterBackup; });
  $('btnLoad').addEventListener('click', function () { sim.loadFuel(); });
  $('btnHead').addEventListener('click', function () { sim.installHead(); });
  $('btnFill').addEventListener('click', function () { sim.fillAndVent(); });
  $('btnReset').addEventListener('click', function () {
    if (!sim.resetTrip() && sim.tripped) sim.log('Trip reset blocked: power/SUR not yet stable.', 'warn');
  });
  $('btnLatch').addEventListener('click', function () { sim.latchTurbine(); });
  $('btnSync').addEventListener('click', function () { sim.closeBreaker(); });
  var rcpBtns = document.querySelectorAll('[data-rcp]');
  each(rcpBtns, function (b) {
    b.addEventListener('click', function () {
      var i = +b.dataset.rcp;
      if (sim.ctrl.rcp[i]) { sim.ctrl.rcp[i] = false; sim.log('RCP ' + (i + 1) + ' stopped.', 'info'); }
      else sim.startRcp(i);
    });
  });

  /* ---------------- automatic operator ---------------- */
  this.syncControls = function () {
    var ct = sim.ctrl;
    for (var id in faders) faders[id]();
    $('segCB')._show(ct.rodDir + 1); $('segSD')._show(ct.sdDir + 1);
    $('segBor')._show({ borate: 0, normal: 1, dilute: 2 }[ct.cvcs]);
    toggleBtn($('btnBkup'), ct.heaterBackup, ct.heaterBackup ? 'On' : 'Off');
    each(rcpBtns, function (b, i) { toggleBtn(b, ct.rcp[i]); });
  };
  function toggleBtn(b, on, label) {
    flag(b, 'lit', on);
    if (b.hasAttribute('aria-pressed') && b._p !== on) { b._p = on; b.setAttribute('aria-pressed', String(!!on)); }
    if (label) text(b.lastElementChild, label);
  }
  // mark the groups the computer is driving: inputs locked, badge shown
  this.setAutoGroups = function (owned) {
    each(document.querySelectorAll('.grp'), function (p) {
      var a = !!(owned && owned[p.dataset.grp]);
      p.classList.toggle('auto', a);
      p.querySelector('.grp-b').inert = a;
    });
  };

  /* ---------------- plant data ---------------- */
  // [label, value, unit, severity(sim, value) -> 0 normal, 1 caution, 2 alarm]
  var al = function () { var ids = arguments; return function (s) { for (var i = 0; i < ids.length; i++) if (s.alarms[ids[i]]) return 2; return 0; }; };
  var data = [
    ['Reactor', [
      ['Reactor power', function (s) { return s.powerPct().toFixed(1); }, '%', function (s, v) { return v > 103 ? 2 : v > 100.5 ? 1 : 0; }],
      ['Source range', function (s) { return (s.Pn * 1e9).toExponential(1).replace(/e\+?/, 'E'); }, 'cps'],
      ['Startup rate', function (s) { return s.coreLoaded > 0 ? num(s.sur, 2) : '–'; }, 'dpm', function (s) { return s.sur > 3 ? 2 : s.sur > 1.5 ? 1 : 0; }],
      ['Reactivity', function (s) { return num(Math.max(-9999, s.rho)); }, 'pcm'],
      ['Boron', function (s) { return Math.round(s.boron); }, 'ppm']]],
    ['Primary circuit', [
      ['T average', function (s) { return s.Tavg.toFixed(1); }, '°C', al('HI_TAVG')],
      ['T hot / T cold', function (s) { return s.filled ? s.tHot().toFixed(0) + ' / ' + s.tCold().toFixed(0) : '–'; }, '°C', al('HI_TAVG')],
      ['T reference program', function (s) { return PWR.phases.tref(s).toFixed(1); }, '°C'],
      ['Heatup rate', function (s) { return num(s.heatupRate); }, '°C/h', function (s) { var lim = PWR.D.heatupLimit, v = Math.abs(s.heatupRate); return v > lim ? 2 : v > lim * 0.8 ? 1 : 0; }],
      ['Pump heat', function (s) { return (s.nPumps() * PWR.C.PUMP_HEAT).toFixed(1); }, 'MW'],
      ['RCS pressure', function (s) { return s.P.toFixed(1); }, 'bar', function (s, v) { return (s.alarms.PT_HI || s.alarms.PT_LO || v > 160) ? 2 : 0; }],
      ['P-T window', function (s) { return Math.round(PWR.ptMin(s.Tavg)) + '–' + Math.round(PWR.ptMax(s.Tavg)); }, 'bar', al('PT_HI', 'PT_LO')],
      ['Subcooling', function (s) { return s.filled ? s.subcooling().toFixed(0) : '–'; }, 'K', al('LO_SUBCOOL')]]],
    ['Pressurizer', [
      ['Level', function (s) { return s.filled ? s.przLevel.toFixed(0) : '–'; }, '%', al('PRZ_HI_L', 'PRZ_LO_L')],
      ['Temperature', function (s) { return s.Tprz.toFixed(0); }, '°C']]],
    ['Secondary circuit', [
      ['SG pressure', function (s) { return s.Psg.toFixed(1); }, 'bar', al('SG_SAFETY')],
      ['SG level', function (s) { return s.sgLevel.toFixed(0); }, '%', function (s, v) { return v < 30 || v > 75 ? 2 : v < 40 || v > 65 ? 1 : 0; }],
      ['Steam / feed flow', function (s) { return Math.round(s.steamFlow) + ' / ' + Math.round(s.feedFlow); }, 'kg/s'],
      ['Generator', function (s) { return Math.round(s.mwe); }, 'MWe']]]
  ];
  var cells = [];
  $('readoutGrid').innerHTML = data.map(function (g) {
    return '<h3>' + g[0] + '</h3><dl>' + g[1].map(function (d) {
      cells.push(d);
      return '<div class="rd"><dt>' + d[0] + '</dt><dd><b></b> <span>' + d[2] + '</span></dd></div>';
    }).join('') + '</dl>';
  }).join('');
  each($('readoutGrid').querySelectorAll('.rd'), function (el, i) { cells[i].row = el; cells[i].out = el.querySelector('b'); });

  // the few values an operator never wants to lose sight of (phone header)
  var vit = [
    ['Power', function (s) { return s.powerPct().toFixed(1); }, '%', 'HI_FLUX'],
    ['Tavg', function (s) { return s.Tavg.toFixed(0); }, '°C', 'HI_TAVG'],
    ['Pressure', function (s) { return s.P.toFixed(1); }, 'bar', 'PT_HI', 'PT_LO', 'PRZ_HI_P', 'PRZ_LO_P'],
    ['PRZ', function (s) { return s.filled ? s.przLevel.toFixed(0) : '–'; }, '%', 'PRZ_HI_L', 'PRZ_LO_L'],
    ['SG', function (s) { return s.sgLevel.toFixed(0); }, '%', 'SG_LO_L', 'SG_HI_L'],
    ['SUR', function (s) { return s.coreLoaded > 0 ? num(s.sur, 2) : '–'; }, 'dpm', 'HI_SUR']
  ];
  $('vitals').innerHTML = vit.map(function (v) { return '<div><span>' + v[0] + '</span><b></b><small>' + v[2] + '</small></div>'; }).join('');
  var vitEl = $('vitals').children;

  // inset in the corner of the P-T diagram that the plant never visits in normal operation
  var ptc = [
    ['Pressure', function (s) { return s.P.toFixed(1); }, 'bar', al('PT_HI', 'PT_LO')],
    ['Allowed', function (s) { return Math.round(PWR.ptMin(s.Tavg)) + '–' + Math.round(PWR.ptMax(s.Tavg)); }, ''],
    ['Subcooling', function (s) { return s.filled ? s.subcooling().toFixed(0) : '–'; }, 'K', al('LO_SUBCOOL')],
    ['Heatup', function (s) { return num(s.heatupRate); }, '°C/h', al('HI_HEATUP')]
  ];
  $('ptInfo').innerHTML = ptc.map(function (d) { return '<div><dt>' + d[0] + '</dt><dd><b></b> <span>' + d[2] + '</span></dd></div>'; }).join('');
  each($('ptInfo').children, function (el, i) { ptc[i].row = el; ptc[i].out = el.querySelector('b'); });

  /* ---------------- annunciator ---------------- */
  // [alarm id, window text, protective limit?]
  var annDefs = [
    ['RX_TRIP', 'Reactor trip', 1], ['TURB_TRIP', 'Turbine trip', 1], ['HI_FLUX', 'Neutron flux high', 1],
    ['HI_SUR', 'Startup rate high', 1], ['PRZ_HI_P', 'PRZ pressure high', 1], ['PRZ_LO_P', 'PRZ pressure low', 1],
    ['PORV', 'PORV open', 1], ['SG_SAFETY', 'SG safety valve', 1], ['HI_TAVG', 'Tavg high', 1], ['LO_FLOW', 'RCS flow low', 1],
    ['PT_HI', 'P-T envelope high'], ['PT_LO', 'P-T envelope low'], ['LO_SUBCOOL', 'Subcooling low'], ['HI_HEATUP', 'Heatup rate high'],
    ['PRZ_HI_L', 'PRZ level high'], ['PRZ_LO_L', 'PRZ level low'], ['HTR_UNCOV', 'PRZ heaters bare'],
    ['SG_HI_L', 'SG level high'], ['SG_LO_L', 'SG level low']
  ];
  $('annunciator').innerHTML = annDefs.map(function (d) {
    return '<div class="ann' + (d[2] ? ' prot' : '') + '" id="ann_' + d[0] + '">' + d[1] + '</div>';
  }).join('') + '<p class="ann-none">No active alarms</p><button id="ackBtn" title="Acknowledge alarms: stops the flashing">Acknowledge</button>';
  var acked = {};
  var annEl = annDefs.map(function (d) { return $('ann_' + d[0]); });
  $('ackBtn').addEventListener('click', function () {
    for (var k in sim.alarms) if (sim.alarms[k]) acked[k] = true;
  });

  /* sound */
  var audioCtx = null, muted = false;
  function beep() {
    if (muted) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.type = 'square';
      g.gain.setValueAtTime(0.06, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.36);
    } catch (e) { /* audio unavailable */ }
  }
  $('muteBtn').addEventListener('click', function () {
    muted = !muted;
    this.setAttribute('aria-pressed', String(muted));
    this.title = muted ? 'Alarm sound is off' : 'Mute alarm sound';
    this.querySelector('use').setAttribute('href', muted ? '#i-mute' : '#i-sound');
  });

  /* ---------------- procedure ---------------- */
  var STEPS = ['Refueling', 'Heatup', 'Criticality', 'Turbine', 'Ramp', 'Full power'];
  $('steps').innerHTML = STEPS.map(function (n, i) {
    return '<li title="Phase ' + (i + 1) + ': ' + n + '"><b>' + (i + 1) + '</b>' + icon('check') + '<span>' + n + '</span></li>';
  }).join('');
  var stepEl = $('steps').children, shownPhase = -1, objEl = [];

  // phase names come from the procedure as "MODE 3→2 — APPROACH TO CRITICALITY"
  function splitName(n) {
    var m = /^(MODE [^ ]+) — (.+)$/.exec(n), t = m ? m[2] : n;
    t = t.charAt(0) + t.slice(1).toLowerCase();
    return [t.replace(' — ', ', ').replace(' & ', ' and '), m ? 'Mode ' + m[1].slice(5) : ''];
  }
  // briefs name the modes and the heatup limit as the switch, the alarm and the manual do
  function brief(t) {
    return t.replace('5 min real / 90 s beginner', '5 min in Manual and Auto, 90 s in Semi-auto').replace('60°C/h', '56°C/h');
  }
  function showPhase(i) {
    shownPhase = i;
    var ph = PWR.phases.list[i], nm = splitName(ph.name);
    text($('phaseName'), nm[0]); text($('phaseMode'), nm[1]); text($('nextPhase'), 'Phase ' + (i + 1) + ' of ' + STEPS.length + ': ' + STEPS[i]); text($('phaseBrief'), brief(ph.brief));
    each(stepEl, function (li, j) {
      li.className = j < i ? 'done' : j === i ? 'now' : '';
      if (j === i) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    $('objectives').innerHTML = ph.objectives.map(function (o) { return '<li>' + icon('check') + '<span></span></li>'; }).join('');
    objEl = $('objectives').children;
    each(objEl, function (li, j) { li.lastElementChild.textContent = ph.objectives[j].text.replace('FUELING', 'Fueling'); });
    briefFit();
  }
  // offer the full brief only when it is actually cut off
  function briefFit() {
    var p = $('phaseBrief');
    if (!$('phase').classList.contains('open')) $('briefMore').hidden = p.scrollHeight <= p.clientHeight + 2;
  }
  window.addEventListener('resize', briefFit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(briefFit);
  $('briefMore').addEventListener('click', function () {
    var open = $('phase').classList.toggle('open');
    this.setAttribute('aria-expanded', String(open));
    this.textContent = open ? 'Show less' : 'Show full brief';
  });

  /* ---------------- event log ---------------- */
  var lastEvt = null;
  // the plant model writes some entries in capitals; the log reads as prose
  function prose(msg) {
    var m = /^PHASE COMPLETE → (.+)$/.exec(msg);
    if (m) return 'Phase complete. Next: ' + splitName(m[1])[0].toLowerCase() + '.';
    return msg.replace(/^REACTOR TRIP/, 'Reactor trip').replace('REACTOR CRITICAL', 'Reactor critical')
      .replace('UNIT AT 100% POWER — STARTUP COMPLETE', 'Unit at 100% power, startup complete');
  }
  function refreshLog(s) {
    // compare the newest entry, not the count: the log is capped and rolls over
    var newest = s.events[s.events.length - 1];
    if (!newest || newest === lastEvt) return;
    lastEvt = newest;
    var ol = $('eventLog'); ol.textContent = '';
    s.events.slice(-80).reverse().forEach(function (e) {
      var li = document.createElement('li'), t = document.createElement('time'), m = document.createElement('span');
      li.className = e.kind; t.textContent = pad(Math.floor(e.t / 3600)) + ':' + pad(Math.floor(e.t / 60) % 60);
      m.textContent = prose(e.msg); li.appendChild(t); li.appendChild(m); ol.appendChild(li);
    });
    var tk = $('ticker'); tk.className = newest.kind; tk.textContent = prose(newest.msg);
  }

  /* ---------------- refresh ---------------- */
  var wasTripped = false, shownTrip = null, slow = 0, nextEl, self = this;
  this.trips = 0;                      // reactor trips this run, for the report

  this.refresh = function (now) {
    var s = sim;
    self.syncControls();
    if (s.tripped && !wasTripped) { $('segCB')._set(1); $('segSD')._set(1); self.trips++; }
    wasTripped = s.tripped;

    // annunciator reacts at once
    var anyNew = false, lit = 0, fresh = 0;
    annDefs.forEach(function (d, i) {
      var on = !!s.alarms[d[0]], el = annEl[i];
      if (!on) acked[d[0]] = false;
      else { lit++; if (!acked[d[0]]) { fresh++; if (!el._clit) anyNew = true; } }
      flag(el, 'lit', on); flag(el, 'new', on && !acked[d[0]]);
    });
    if (anyNew) beep();
    flag($('annunciator'), 'quiet', !lit); flag($('ackBtn'), 'due', fresh > 0);

    refreshLog(s);
    if (s.phase !== shownPhase) showPhase(s.phase);

    // numbers settle at a readable rate instead of flickering every frame
    if (now !== undefined && now - slow < 110) return;
    slow = now || 0;

    var ph = PWR.phases.list[s.phase], next = null;
    each(objEl, function (li, j) {
      var ok = !!ph.objectives[j]._ok; flag(li, 'ok', ok); flag(li, 'next', !ok && !next); if (!ok && !next) next = li;
    });
    if (next !== nextEl) {
      nextEl = next;
      text($('nextText'), next ? next.lastElementChild.textContent : 'All objectives met');
      if (next) { var ol = $('objectives'); ol.scrollTop = next.offsetTop - ol.offsetTop - (ol.clientHeight - next.offsetHeight) / 2; }
    }
    text($('score'), Math.round(s.score));

    // fueling
    var fb = $('fuelBox'); if (fb.hidden !== (s.phase !== 0)) fb.hidden = s.phase !== 0;
    css($('loadBar'), 'width', s.coreLoaded.toFixed(1) + '%');
    text($('loadPct'), Math.round(s.coreLoaded) + ' %');
    flag($('btnLoad'), 'primary', s.coreLoaded < 100 && !s._loading);
    flag($('btnLoad'), 'busy', !!s._loading);
    text($('btnLoad'), s._loading ? 'Loading…' : s.coreLoaded >= 100 ? 'Core loaded' : 'Load core');
    flag($('btnHead'), 'primary', s.coreLoaded >= 100 && !s.headOn);
    flag($('btnFill'), 'primary', s.headOn && !s.filled);

    // reactivity
    css($('cbBar'), 'width', s.cbPos.toFixed(1) + '%'); text($('cbPos'), s.cbPos.toFixed(0) + ' %');
    css($('sdBar'), 'width', s.sdPos.toFixed(1) + '%'); text($('sdPos'), s.sdPos.toFixed(0) + ' %');
    text($('boronV'), Math.round(s.boron) + ' ppm');
    if (s.tripped !== shownTrip) {
      shownTrip = s.tripped;
      $('protName').innerHTML = s.tripped ? either('Reactor tripped', 'Tripped') : either('Reactor protection', 'Protection');
    }
    flag($('btnReset'), 'due', s.tripped); flag($('scramBtn'), 'done', s.tripped);
    // first-out: what tripped the reactor, on the synoptic until the trip is reset
    text($('firstOut'), s.tripped ? 'Reactor trip: ' + s.tripReason : ''); if ($('firstOut').hidden === s.tripped) $('firstOut').hidden = !s.tripped;

    // pressurizer and pumps
    flag($('porvInd'), 'lit', s.porvOpen); text($('porvInd').lastElementChild, s.porvOpen ? 'Open' : 'Shut');
    text($('rcpNote'), 'Heat ' + (s.nPumps() * PWR.C.PUMP_HEAT).toFixed(1) + ' MW');
    var net = s.ctrl.charging - s.ctrl.letdown;
    text($('cvcsNet'), 'Net ' + (net >= 0.05 ? '+' : net <= -0.05 ? '−' : '') + Math.abs(net).toFixed(1) + ' kg/s, ' +
      (Math.abs(net) < 0.05 ? 'balanced' : net > 0 ? 'filling' : 'draining'));

    // secondary
    text($('sgFlows'), 'Steam ' + Math.round(s.steamFlow) + ', feed ' + Math.round(s.feedFlow));
    text($('rpmV'), Math.round(s.rpm) + ' rpm'); text($('brkV'), s.ctrl.breaker ? 'closed' : 'open');
    toggleBtn($('btnLatch'), s.ctrl.turbLatched); toggleBtn($('btnSync'), s.ctrl.breaker);
    text($('genNote'), 'Output ' + Math.round(s.mwe) + ' MWe');

    // plant data
    cells.forEach(function (d) {
      var v = d[1](s), sev = d[3] ? d[3](s, parseFloat(v)) : 0;
      text(d.out, v); flag(d.row, 'alarm', sev === 2); flag(d.row, 'warn', sev === 1);
    });
    ptc.forEach(function (d) { text(d.out, d[1](s)); flag(d.row, 'alarm', d[3] && d[3](s) === 2); });
    var out = s.alarms.PT_HI || s.alarms.PT_LO;
    text($('ptState'), !s.filled ? 'RCS open' : s.alarms.PT_HI ? 'Above the limit' : s.alarms.PT_LO ? 'Too close to saturation' : 'Inside the envelope');
    flag($('ptInfo'), 'dim', s.filled && s.Tavg < 172 && s.P > 40);     // step aside if it does
    flag($('ptState'), 'alarm', out); flag($('ptState'), 'ok', s.filled && !out);
    vit.forEach(function (d, i) {
      text(vitEl[i].children[1], d[1](s));
      flag(vitEl[i], 'alarm', d.slice(3).some(function (a) { return s.alarms[a]; }));
    });
  };
};
