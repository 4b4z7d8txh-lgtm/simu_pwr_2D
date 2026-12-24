/* Live P-T ("chaussette") diagram: operating domains, limits, the plant's trail
 * and its current operating point. Modeled after the French CPP
 * temperature-pressure diagram:
 *   APR       refueling shutdown (open/cold, ~1 bar)
 *   AN/RIS-RA cold shutdown on RHR (<= 31 bar, < 177 C), the green domain
 *   AN/GV     normal shutdown on steam generators, the blue sock
 *   RP        reactor in production (155 bar, ~290-310 C)
 */
var PWR = (typeof window !== 'undefined') ? (window.PWR = window.PWR || {}) : {};

PWR.PTDiagram = function (canvas) {
  var U = PWR.ui, ctx = canvas.getContext('2d'), face = null;
  var box = U.fit(canvas, 2, function () { face = null; });
  var TMAX = 360, PMAX = 180, L = 34, R = 10, TOP = 16, B = 24;

  function X(t) { return L + (box.w - L - R) * t / TMAX; }
  function Y(p) { return box.h - B - (box.h - B - TOP) * p / PMAX; }

  // axes, domains and limits never change: draw them once per size
  function drawFace(g) {
    var w = box.w, h = box.h, t, p;
    g.lineWidth = 1; g.font = U.font(11); g.textBaseline = 'alphabetic';
    for (t = 0; t <= TMAX; t += 60) {
      var x = Math.round(X(t)) + .5; g.strokeStyle = U.tok('grid'); g.beginPath(); g.moveTo(x, Y(0)); g.lineTo(x, TOP); g.stroke();
      g.fillStyle = U.tok('ink-3'); g.textAlign = 'center'; if (t < TMAX) g.fillText(t, X(t), h - 7);
    }
    for (p = 0; p <= PMAX; p += 30) {
      var y = Math.round(Y(p)) + .5; g.strokeStyle = U.tok('grid'); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
      g.fillStyle = U.tok('ink-3'); g.textAlign = 'right'; g.fillText(p, L - 6, Y(p) + 4);
    }
    g.textAlign = 'right'; g.fillText('°C', w - R + 4, h - 7);
    g.textAlign = 'left'; g.fillText('bar', 0, 10);

    g.save(); g.beginPath(); g.rect(L, TOP - 4, w - L - R, Y(0) - TOP + 5); g.clip();
    function area(name, a, path) { g.beginPath(); path(); g.closePath(); g.globalAlpha = a; g.fillStyle = U.tok(name); g.fill(); g.globalAlpha = 1; }
    area('pt-cold', .30, function () { g.rect(X(15), Y(31), X(177) - X(15), Y(1) - Y(31)); });
    area('pt-hot', .30, function () {
      for (var a = 177; a <= 310; a += 2) g.lineTo(X(a), Y(Math.max(28, PWR.ptMin(a))));
      for (a = 310; a >= 177; a -= 2) g.lineTo(X(a), Y(PWR.ptMax(Math.max(178, a))));
    });
    area('pt-open', .9, function () { g.rect(X(15), Y(4), X(70) - X(15), Y(0) - Y(4)); });

    function curve(fn, a, b) { g.beginPath(); for (var q = a; q <= b; q += 1) g.lineTo(X(q), Y(Math.min(PMAX + 6, fn(q)))); }
    // saturation: beyond it the coolant boils
    g.strokeStyle = U.tok('bad'); g.lineWidth = 1.5; g.setLineDash([5, 4]); curve(PWR.water.psat, 100, 358); g.stroke(); g.setLineDash([]);
    // upper (overpressure) and lower (35 K margin to saturation) limits
    g.strokeStyle = U.tok('ink-2'); g.lineWidth = 1.6; g.lineJoin = 'round';
    curve(PWR.ptMax, 15, 310); g.stroke(); curve(PWR.ptMin, 130, 322); g.stroke();
    // production window
    g.fillStyle = 'rgba(233,226,207,.32)'; g.strokeStyle = U.tok('sel'); g.lineWidth = 1.3;
    g.beginPath(); g.rect(X(286), Y(159), X(320) - X(286), Y(151) - Y(159)); g.fill(); g.stroke();
    g.restore();

    // direct labels in text ink; the shapes carry the colour
    function label(s, lx, ly, al, c) { g.font = U.font(11, true); g.textAlign = al || 'left'; g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = U.tok('glass'); g.strokeText(s, lx, ly); g.fillStyle = c || U.tok('ink-1'); g.fillText(s, lx, ly); }
    label('APR', X(18), Y(4) - 4);
    label('AN/RIS-RA', Math.max(X(92), X(18) + g.measureText('APR').width + 8 + g.measureText('AN/RIS-RA').width / 2), Y(31) + 15, 'center');
    label('AN/GV', X(232), Y(100), 'center'); label('RP', X(303), Y(159) - 9, 'center');
    g.font = U.font(11);
    var plain = function (s, lx, ly, al) { g.font = U.font(11); g.textAlign = al; g.fillStyle = U.tok('ink-3'); g.fillText(s, lx, ly); };
    plain('overpressure limit', X(17), Y(31) - 5, 'left'); plain('saturation', X(359), Y(38), 'right');
  }

  this.draw = function (s) {
    if (!box.on) return;
    if (!face) {
      face = document.createElement('canvas'); face.width = canvas.width; face.height = canvas.height;
      var fg = face.getContext('2d'); fg.setTransform(box.dpr, 0, 0, box.dpr, 0, 0); drawFace(fg);
    }
    var g = ctx; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(face, 0, 0);
    g.setTransform(box.dpr, 0, 0, box.dpr, 0, 0);

    // trail, fading into the past
    var q = s.ptHistory, n = q.length;
    g.strokeStyle = U.tok('trace'); g.lineWidth = 1.75; g.lineJoin = 'round'; g.lineCap = 'round';
    for (var a = 0, st = Math.max(8, Math.ceil(n / 24)); a < n - 1; a += st) {
      g.globalAlpha = .18 + .72 * Math.min(1, (a + st) / n); g.beginPath();
      for (var i = a; i <= Math.min(n - 1, a + st); i++) g.lineTo(X(q[i][0]), Y(Math.min(PMAX, q[i][1])));
      if (a + st >= n - 1 && s.filled) g.lineTo(X(s.Tavg), Y(Math.min(PMAX, s.P)));
      g.stroke();
    }
    g.globalAlpha = 1;

    // operating point
    var x0 = X(s.Tavg), y0 = Y(Math.min(PMAX, s.P)), bad = s.alarms.PT_HI || s.alarms.PT_LO;
    if (s.filled) {
      g.strokeStyle = U.tok('ink-3'); g.globalAlpha = .55; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(x0) + .5, Y(0)); g.lineTo(Math.round(x0) + .5, TOP);
      g.moveTo(L, Math.round(y0) + .5); g.lineTo(box.w - R, Math.round(y0) + .5); g.stroke(); g.globalAlpha = 1;
    }
    g.beginPath(); g.arc(x0, y0, 9, 0, 7); g.strokeStyle = bad ? U.tok('bad') : U.tok('sel'); g.lineWidth = 1.6; g.stroke();
    g.beginPath(); g.arc(x0, y0, 5, 0, 7); g.fillStyle = bad ? U.tok('bad') : U.tok('sel'); g.fill(); g.strokeStyle = U.tok('glass'); g.lineWidth = 1.5; g.stroke();
  };
};
