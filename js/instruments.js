/* Trend recorder. One lane per parameter on a shared time axis; the right edge
 * of each lane is an edgewise meter carrying the parameter's operating zones,
 * with its pointer at the current value. Pure presentation: every value is
 * read from the simulation. */
var PWR = (typeof window !== 'undefined') ? (window.PWR = window.PWR || {}) : {};

PWR.Trends = function (canvas) {
  var U = PWR.ui, clamp = U.clamp, ctx = canvas.getContext('2d');
  var box = U.fit(canvas, 2);
  var INTERVAL = 15, KEEP = 24 * 3600;       // sim seconds between samples / kept
  var span = 4 * 3600, hoverX = null;

  /* zones: [from, to, 0 normal | 1 caution | 2 limit]; spans: selectable axis
   * lengths, smallest that holds the data wins; pri: who stays when the panel
   * is too short for every lane; ref: dashed reference (programme or setpoint);
   * na: the quantity does not exist yet (no fuel, circuit open) */
  var pens = [
    { name: 'Reactor power', brief: 'Power', unit: '%', dec: 1, min: 0, max: 120, spans: [10, 30, 60, 120], pri: 9,
      read: function (s) { return s.powerPct(); }, zones: [[0, 100, 0], [100, 105, 1], [105, 120, 2]] },
    { name: 'Startup rate', brief: 'SUR', unit: 'dpm', dec: 2, min: -2, max: 6, spans: [2, 4, 8], pri: 2, priAt: [0, 0, 10, 0, 0, 0],
      na: function (s) { return !(s.coreLoaded > 0); }, read: function (s) { return this.na(s) ? 0 : clamp(s.sur, -2, 6); }, zones: [[-2, 1.5, 0], [1.5, 3, 1], [3, 6, 2]] },
    { name: 'T average', brief: 'Tavg', unit: '°C', dec: 1, min: 0, max: 350, spans: [40, 100, 200, 350], pri: 8,
      read: function (s) { return s.Tavg; }, zones: [[286, 310, 0], [310, 326, 1], [326, 350, 2]],
      ref: function (s) { return PWR.phases.tref(s); }, refName: 'program' },
    { name: 'RCS pressure', brief: 'RCS', unit: 'bar', dec: 1, min: 0, max: 180, spans: [20, 60, 120, 180], pri: 8,
      read: function (s) { return s.P; }, zones: [[131, 150, 1], [150, 160, 0], [160, 169, 1], [169, 180, 2]],
      band: function (s) { return s.filled ? [PWR.ptMin(s.Tavg), PWR.ptMax(s.Tavg)] : null; } },
    { name: 'PRZ level', brief: 'PRZ', unit: '%', dec: 0, min: 0, max: 100, spans: [40, 100], pri: 7,
      na: function (s) { return !s.filled; }, read: function (s) { return s.filled ? s.przLevel : 0; }, zones: [[0, 18, 2], [18, 40, 1], [40, 70, 0], [70, 80, 1], [80, 100, 2]] },
    { name: 'SG pressure', brief: 'SG', unit: 'bar', dec: 1, min: 0, max: 90, spans: [20, 45, 90], pri: 3,
      read: function (s) { return s.Psg; }, zones: [[55, 80, 0], [80, 86, 1], [86, 90, 2]] },
    { name: 'SG level', brief: 'SG', unit: '%', dec: 0, min: 0, max: 100, spans: [40, 100], pri: 6,
      read: function (s) { return s.sgLevel; }, zones: [[0, 30, 2], [30, 40, 1], [40, 65, 0], [65, 75, 1], [75, 100, 2]] },
    { name: 'Generator', brief: 'Gen.', unit: 'MWe', dec: 0, min: 0, max: 1200, spans: [200, 600, 1200], pri: 5,
      read: function (s) { return s.mwe; }, zones: [[1078, 1120, 0], [1120, 1200, 1]],
      ref: function (s) { return s.ctrl.turbTarget; }, refName: 'setpoint' }
  ];
  pens.forEach(function (p) { p.v = []; p.r = p.ref ? [] : null; p.lo = p.band ? [] : null; p.hi = p.band ? [] : null; });
  var T = [], phases = [{ t: 0, i: 0 }];

  this.sample = function (s) {
    var last = phases[phases.length - 1];
    if (s.phase !== last.i) phases.push({ t: s.t, i: s.phase });
    if (T.length && s.t - T[T.length - 1] < INTERVAL) return;
    T.push(s.t);
    pens.forEach(function (p) {
      p.v.push(p.read(s));
      if (p.r) p.r.push(p.ref(s));
      if (p.lo) { var b = p.band(s); p.lo.push(b ? b[0] : NaN); p.hi.push(b ? b[1] : NaN); }
    });
    while (T.length && T[0] < s.t - KEEP) {
      T.shift(); pens.forEach(function (p) { p.v.shift(); if (p.r) p.r.shift(); if (p.lo) { p.lo.shift(); p.hi.shift(); } });
    }
  };
  this.setSpan = function (h) { span = h * 3600; };

  /* ---------------- helpers ---------------- */
  function firstAfter(t) { var a = 0, b = T.length; while (a < b) { var m = (a + b) >> 1; if (T[m] < t) a = m + 1; else b = m; } return a; }
  // smallest allowed axis that holds the visible data, snapped so it does not jitter
  function axis(p, i0, now) {
    var a = now, b = now, st = Math.max(1, Math.floor((T.length - i0) / 400));
    for (var i = i0; i < T.length; i += st) { var v = p.v[i]; if (v < a) a = v; if (v > b) b = v; }
    a = clamp(a, p.min, p.max); b = clamp(b, p.min, p.max);
    for (var k = 0; k < p.spans.length; k++) {
      var w = p.spans[k], q = w / 4, lo = clamp(Math.floor((a - w * .06) / q) * q, p.min, Math.max(p.min, p.max - w));
      if (b <= lo + w * .98 || k === p.spans.length - 1) return [lo, Math.min(p.max, lo + w)];
    }
  }
  var ZONE = ['ok', 'warn', 'bad'];

  function line(g, xs, ys, i0, st, x, y) {
    var pen = false; g.beginPath();
    for (var i = i0; i < xs.length; i++) {
      if (i % st && i !== xs.length - 1) continue;
      if (ys[i] !== ys[i]) { pen = false; continue; }
      if (pen) g.lineTo(x(xs[i]), y(ys[i])); else { g.moveTo(x(xs[i]), y(ys[i])); pen = true; }
    }
  }

  // one lane: band, reference, trace. Shared by the recorder and the run report.
  function plot(g, p, i0, x, x0, x1, y0, y1, ax, nowT, nowV, s) {
    var st = Math.max(1, Math.ceil((T.length - i0) / ((x1 - x0) * 1.5)));
    function y(v) { return clamp(y1 - (y1 - y0) * (v - ax[0]) / (ax[1] - ax[0]), y0 - 40, y1 + 40); }
    g.save(); g.beginPath(); g.rect(x0, y0 - 1, x1 - x0 + 1, y1 - y0 + 2); g.clip();
    g.fillStyle = 'rgba(79,180,119,.13)';
    if (p.lo) {
      // allowed pressure window follows the temperature
      var open = false, i, from = i0;
      for (i = i0; i <= T.length; i++) {
        var ok = i < T.length && p.lo[i] === p.lo[i];
        if (ok && !open) { open = true; from = i; }
        if (!ok && open) {
          open = false; g.beginPath();
          for (var a = from; a < i; a += st) g.lineTo(x(T[a]), y(p.hi[a])); g.lineTo(x(T[i - 1]), y(p.hi[i - 1]));
          if (i === T.length && s) { var bd = p.band(s); g.lineTo(x1, y(bd[1])); g.lineTo(x1, y(bd[0])); }
          for (var b = i - 1; b >= from; b -= st) g.lineTo(x(T[b]), y(p.lo[b])); g.lineTo(x(T[from]), y(p.lo[from]));
          g.closePath(); g.fill();
        }
      }
    } else p.zones.forEach(function (z) {
      if (z[2] || z[0] <= p.min) return;               // a band only means something when it has two sides
      g.fillRect(x0, y(z[1]), x1 - x0, y(z[0]) - y(z[1]));
    });
    if (p.r) {
      g.strokeStyle = U.tok('ink-3'); g.lineWidth = 1.3; g.setLineDash([4, 4]);
      line(g, T, p.r, i0, st, x, y); if (s && T.length) g.lineTo(x1, y(p.ref(s))); g.stroke(); g.setLineDash([]);
    }
    g.strokeStyle = U.tok('trace'); g.lineWidth = 1.75; g.lineJoin = 'round'; g.lineCap = 'round';
    line(g, T, p.v, i0, st, x, y); if (nowV !== undefined && T.length) g.lineTo(x(nowT), y(nowV)); g.stroke();
    g.restore();
    return y;
  }
  function stamp(t) { var h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }

  /* ---------------- recorder ---------------- */
  this.draw = function (s) {
    if (!box.on) return;
    var w = box.w, h = box.h, g = ctx, foot = 20, tight = h - foot < 130, L = tight ? 122 : 98, R = w - 40;
    g.setTransform(box.dpr, 0, 0, box.dpr, 0, 0); g.clearRect(0, 0, w, h);
    // as many lanes as fit at a readable height, most important ones first
    var n = clamp(Math.floor((h - foot) / (tight ? 23 : 35)), 2, pens.length);
    var rank = pens.map(function (p) { return (p.priAt && p.priAt[s.phase]) || p.pri; });
    var show = pens.map(function (p, i) { return i; }).sort(function (a, b) { return rank[b] - rank[a]; }).slice(0, n).sort(function (a, b) { return a - b; });
    var lh = (h - foot) / n, t1 = s.t, t0 = t1 - span;
    function x(t) { return R - (t1 - t) / span * (R - L); }
    var i0 = Math.max(0, firstAfter(Math.max(t0, 0)) - 1);

    // shared time grid
    var hrs = span / 3600, step = hrs <= 1 ? 900 : hrs <= 4 ? 3600 : 6 * 3600;
    g.font = U.font(11); g.textBaseline = 'alphabetic'; g.lineWidth = 1;
    for (var k = 0; k * step <= span; k++) {
      var gx = Math.round(R - k * step / span * (R - L)) + .5;
      g.strokeStyle = U.tok('grid'); g.beginPath(); g.moveTo(gx, 4); g.lineTo(gx, h - foot + 3); g.stroke();
      g.fillStyle = U.tok('ink-3'); g.textAlign = k === 0 ? 'right' : k * step === span ? 'left' : 'center';
      g.fillText(k === 0 ? 'now' : hrs <= 1 ? '−' + k * 15 + ' min' : '−' + k * step / 3600 + ' h', k === 0 ? gx + 12 : k * step === span ? gx - 8 : gx, h - 5);
    }

    // crosshair position: nearest sample under the pointer
    var hi = -1;
    if (hoverX !== null && T.length) {
      var ht = t1 - (R - clamp(hoverX, L, R)) / (R - L) * span; hi = clamp(firstAfter(ht), 0, T.length - 1);
      if (hi > 0 && ht - T[hi - 1] < T[hi] - ht) hi--;
      if (ht < T[0] - 60) hi = -1;
    }

    show.forEach(function (pi, j) {
      var p = pens[pi], top = j * lh, y0 = top + (tight ? 4 : 7), y1 = top + lh - (tight ? 4 : 6), now = p.read(s), ax = axis(p, i0, now);
      g.strokeStyle = U.tok('grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(top + lh) - .5); g.lineTo(w, Math.round(top + lh) - .5); g.stroke();
      var y = plot(g, p, i0, x, L, R, y0, y1, ax, t1, now, s);

      // edgewise meter: zones, pointer, end values
      p.zones.forEach(function (z) {
        var a = clamp(z[0], ax[0], ax[1]), b = clamp(z[1], ax[0], ax[1]); if (b <= a) return;
        g.fillStyle = U.tok(ZONE[z[2]]); g.fillRect(R + 5, y(b) + .5, 3, Math.max(1, y(a) - y(b) - 1));
      });
      var py = clamp(y(now), y0, y1), off = hi < 0 && p.na && p.na(s);
      g.fillStyle = U.tok('ink-1'); g.beginPath(); g.moveTo(R + 9.5, py); g.lineTo(R + 15, py - 4); g.lineTo(R + 15, py + 4); g.closePath(); g.fill();
      g.beginPath(); g.arc(R, py, 2.6, 0, 7); g.fillStyle = U.tok('trace'); g.fill();
      g.fillStyle = U.tok('ink-3'); g.font = U.font(10.5); g.textAlign = 'right';
      if (Math.abs(py - y0) > 9) g.fillText(U.num(ax[1], ax[1] % 1 ? 1 : 0), w, y0 + 7);
      if (Math.abs(py - y1) > 9) g.fillText(U.num(ax[0], ax[0] % 1 ? 1 : 0), w, y1 + 1);

      // name and value (the value under the crosshair while it is showing)
      var v = hi >= 0 ? p.v[hi] : now, mid = top + lh / 2;
      var str = off ? '–' : U.num(v, p.dec);
      g.textAlign = 'left'; g.fillStyle = U.tok('ink-2'); g.font = U.font(12); g.fillText(tight ? p.brief : p.name, 0, tight ? mid + 4 : mid - 4);
      g.fillStyle = U.tok('ink-1');
      if (tight) { g.font = U.font(13, true); g.textAlign = 'right'; g.fillText(str, 88, mid + 4); g.textAlign = 'left'; }
      else { g.font = U.font(15, true); g.fillText(str, 0, mid + 13); }
      var ux = tight ? 91 : g.measureText(str).width + 4; g.fillStyle = U.tok('ink-3'); g.font = U.font(11); g.fillText(p.unit, ux, tight ? mid + 4 : mid + 13);
      if (hi >= 0) { g.fillStyle = U.tok('ink-1'); g.strokeStyle = U.tok('glass'); g.lineWidth = 2; g.beginPath(); g.arc(x(T[hi]), clamp(y(v), y0, y1), 4, 0, 7); g.fill(); g.stroke(); }
    });

    if (hi >= 0) {
      var cx = Math.round(x(T[hi])) + .5; g.strokeStyle = U.tok('ink-3'); g.lineWidth = 1; g.beginPath(); g.moveTo(cx, 2); g.lineTo(cx, h - foot + 3); g.stroke();
      var lab = 'T+' + stamp(T[hi]); g.font = U.font(11.5, true); var tw = g.measureText(lab).width + 12, tx = clamp(cx - tw / 2, L - 30, w - tw);
      U.rr(g, tx, h - foot + 2, tw, 17, 3); g.fillStyle = U.tok('ink-1'); g.fill(); g.fillStyle = U.tok('glass'); g.textAlign = 'left'; g.fillText(lab, tx + 6, h - 5);
    }
  };

  canvas.addEventListener('pointermove', function (e) { hoverX = e.offsetX; });
  canvas.addEventListener('pointerdown', function (e) { hoverX = e.offsetX; });
  ['pointerleave', 'pointercancel'].forEach(function (ev) { canvas.addEventListener(ev, function () { hoverX = null; }); });
  this.hovering = function () { return hoverX !== null; };

  /* ---------------- run report ----------------
   * One column per phase. Heatup takes hours and synchronization minutes, so each
   * column has its own time scale, with the duration written underneath. */
  this.report = function (cv, s, names) {
    var g = cv.getContext('2d'), w = cv.clientWidth, h = cv.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * d); cv.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    if (T.length < 2) return;
    var small = w < 520, L = small ? 86 : 104, R = w - 14, head = 26, foot = 22, b = s.t, cw = (R - L) / phases.length;
    function end(i) { return i + 1 < phases.length ? phases[i + 1].t : b; }
    function x(t) {
      var i = phases.length - 1; while (i > 0 && phases[i].t > t) i--;
      return L + (i + clamp((t - phases[i].t) / Math.max(1, end(i) - phases[i].t), 0, 1)) * cw;
    }
    var pick = [2, 3, 0, 7], ph = (h - head - foot) / pick.length;
    pick.forEach(function (pi, j) {
      var p = pens[pi], y0 = head + j * ph + 5, y1 = head + (j + 1) * ph - 5, top = pi === 2 ? 350 : p.max;
      g.strokeStyle = U.tok('grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(y1 + 5) - .5); g.lineTo(R, Math.round(y1 + 5) - .5); g.stroke();
      var ref = p.r; p.r = null; plot(g, p, 0, x, L, R, y0, y1, [p.min, top], b, p.v[p.v.length - 1]); p.r = ref;
      g.textAlign = 'left'; g.font = U.font(12); g.fillStyle = U.tok('ink-2'); g.fillText(p.name, 0, (y0 + y1) / 2 - 3);
      g.fillStyle = U.tok('ink-3'); g.font = U.font(11); g.fillText('0–' + top + ' ' + p.unit, 0, (y0 + y1) / 2 + 12);
    });
    phases.forEach(function (q, i) {
      var xa = Math.round(L + i * cw) + .5, sec = Math.round(end(i) - q.t), min = Math.round(sec / 60), hr = Math.floor(min / 60);
      var dur = sec < 120 ? sec + (small ? 's' : ' s') : small ? (hr ? hr + 'h' + (min % 60 < 10 ? '0' : '') + min % 60 : min + 'm') : (hr ? hr + ' h ' : '') + min % 60 + ' min';
      g.strokeStyle = U.tok('ink-3'); g.globalAlpha = .5; g.beginPath(); g.moveTo(xa, 6); g.lineTo(xa, h - 5); g.stroke(); g.globalAlpha = 1;
      g.textAlign = 'left'; g.font = U.font(11.5); g.fillStyle = U.tok('ink-1'); g.fillText(small ? String(q.i + 1) : names[q.i], xa + 6, 16);
      g.font = U.font(small ? 10 : 11); g.fillStyle = U.tok('ink-3'); g.fillText(dur, xa + (small ? 3 : 6), h - 6);
    });
    g.fillStyle = U.tok('ink-3'); g.font = U.font(11); g.fillText('Duration', 0, h - 6);
  };
};
