/* Plant synoptic: an engineering cutaway of the unit, drawn on a canvas.
 *
 * One primary loop is shown in section (vessel, pressurizer, steam generator,
 * coolant pump) next to the turbine hall. Everything that moves is driven by
 * the simulation state: fluid colour is the simulated temperature, levels are
 * the simulated levels, rods sit at their simulated insertion, flow markers
 * run only where there is flow.
 *
 * World coordinates are 1200 x 750. Equipment bodies are rendered once to two
 * cached layers (behind / in front of the fluids) and only the fluids, rods,
 * flow markers and readouts are redrawn each frame. */
var PWR = (typeof window !== 'undefined') ? (window.PWR = window.PWR || {}) : {};

PWR.Diagram = function (canvas) {
  var U = PWR.ui, clamp = U.clamp, lerp = U.lerp, temp = U.temp, rr = U.rr;
  var ctx = canvas.getContext('2d');
  var W = 1200, H = 750, TAU = Math.PI * 2;

  /* named camera views; phones start on the primary circuit */
  var VIEWS = {
    all: [0, 0, W, H],
    primary: [4, 52, 742, 696],
    secondary: [722, 40, 478, 672]
  };
  var cam = VIEWS.all.slice(), camTo = VIEWS.all;
  var back = null, front = null, layersKey = '';
  var phaseT = 0, stepT = 0;   // animation clock and its last step, real seconds while running
  var travel = {};             // distance covered per moving part
  // integrate speed over time: multiplying the clock by a changing speed would make markers jump
  function adv(key, speed) { return (travel[key] = (travel[key] || 0) + speed * stepT); }
  var headAnim = 0;            // 0 = head off, 1 = on the vessel
  var layoutCb = null, box = U.fit(canvas, 2, function () { layersKey = ''; if (layoutCb) layoutCb(); });

  /* ---------------- palette (equipment is neutral; colour is information) ---------------- */
  var K = {
    out0: '#0b0e0d', out1: '#0e1211',
    in0: '#181d1b', in1: '#101413',
    conc0: '#434c47', conc1: '#2c3330', concLine: 'rgba(190,205,196,.13)',
    line: '#070a09', edge: 'rgba(214,226,218,.30)',
    sec: '#a3ada7', secLo: '#79847e', hatch: 'rgba(38,46,42,.55)', clad: '#dfe6e1',
    cav: '#0d1110',
    st0: '#2b3230', st1: '#58625d', st2: '#a7b1ab', st3: '#d3dbd5', st4: '#6b7670', st5: '#363e3b',
    pt0: '#25302d', pt1: '#4b605a', pt2: '#87a098', pt3: '#5b716a', pt4: '#2e3b37',
    steam: '#dfe6e6'
  };
  function ink(n) { return U.tok('ink-' + n); }

  /* ---------------- geometry ---------------- */
  var NOZ = 462;                                   // loop nozzle elevation
  var RV = { x: 306, ro: 70, ri: 61, flange: 402, bend: 588, ryo: 66, ryi: 57, bar: 50,
             coreTop: 494, coreBot: 596, nA: 15, half: 46, crdTop: 258 };
  var PZ = { x: 474, ro: 40, ri: 34, top: 132, bot: 376, cap: 34 };
  var SG = { x: 628, rl: 50, ru: 66, top: 112, drum: 146, cone0: 250, cone1: 288, sheet: 392, bot: 438 };
  var RC = { x: 112 };
  var TB = { shaft: 300, deck: 372 };

  /* ---------------- low-level drawing ---------------- */
  function hGrad(g, x, w, stops) {
    var gr = g.createLinearGradient(x, 0, x + w, 0);
    for (var i = 0; i < stops.length; i++) gr.addColorStop(stops[i][0], stops[i][1]);
    return gr;
  }
  function vGrad(g, y, h, stops) {
    var gr = g.createLinearGradient(0, y, 0, y + h);
    for (var i = 0; i < stops.length; i++) gr.addColorStop(stops[i][0], stops[i][1]);
    return gr;
  }
  var STEEL = [[0, K.st0], [.06, K.st1], [.24, K.st3], [.42, K.st2], [.78, K.st4], [.93, K.st0], [1, K.st5]];
  var PAINT = [[0, K.pt0], [.07, K.pt1], [.26, K.pt2], [.48, K.pt3], [.86, K.pt4], [1, '#1c2422']];
  var DARKST = [[0, '#1d2321'], [.08, '#39423e'], [.27, '#75807a'], [.5, '#4b5550'], [.88, '#262d2a'], [1, '#1a1f1d']];

  // vertical cylinder seen from outside
  function vcyl(g, x, y, w, h, mat, r) {
    g.fillStyle = hGrad(g, x, w, mat || STEEL);
    rr(g, x, y, w, h, r || 0); g.fill();
    g.strokeStyle = K.line; g.lineWidth = 1.1; g.stroke();
  }
  // horizontal cylinder seen from outside
  function hcyl(g, x, y, w, h, mat, r) {
    g.fillStyle = vGrad(g, y, h, mat || STEEL);
    rr(g, x, y, w, h, r || 0); g.fill();
    g.strokeStyle = K.line; g.lineWidth = 1.1; g.stroke();
  }
  // section hatch inside the current clip
  function hatch(g, x, y, w, h, step, color, lw) {
    g.strokeStyle = color; g.lineWidth = lw || .7;
    g.beginPath();
    for (var k = -h; k < w; k += step) { g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); }
    g.stroke();
  }
  // steel cut face: fill + hatch + outline for whatever path fn traces
  function section(g, fn, bb) {
    g.save();
    fn(g); g.fillStyle = hGrad(g, bb[0], bb[2], [[0, '#8d9791'], [.3, '#b4bdb7'], [.7, '#9ca6a0'], [1, '#808a84']]); g.fill();
    fn(g); g.clip(); hatch(g, bb[0], bb[1], bb[2], bb[3], 5, K.hatch);
    g.restore();
    fn(g); g.strokeStyle = K.line; g.lineWidth = 1.5; g.lineJoin = 'round'; g.stroke();
  }
  function route(g, pts, r) {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length - 1; i++) g.arcTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r);
    g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  }
  // steel pipe body (static); the fluid core is stroked over it each frame
  function pipeBody(g, pts, w, r) {
    g.lineJoin = 'round'; g.lineCap = 'butt';
    route(g, pts, r); g.strokeStyle = K.line; g.lineWidth = w + 7; g.stroke();
    g.strokeStyle = '#69746e'; g.lineWidth = w + 5; g.stroke();
    g.strokeStyle = '#aab4ae'; g.lineWidth = w + 2.6; g.stroke();
    g.strokeStyle = K.cav; g.lineWidth = w; g.stroke();
  }
  function pipeFluid(g, pts, w, r, cLo, cMid, hi) {
    g.lineJoin = 'round'; g.lineCap = 'butt';
    route(g, pts, r); g.strokeStyle = cLo; g.lineWidth = w; g.stroke();
    g.strokeStyle = cMid; g.lineWidth = w * .58; g.stroke();
    g.save(); g.translate(-w * .13, -w * .2);
    route(g, pts, r); g.strokeStyle = hi || 'rgba(255,255,255,.2)'; g.lineWidth = Math.max(.8, w * .13); g.stroke();
    g.restore();
  }
  // moving flow markers
  // pts must be a persistent route: it remembers how far its markers have travelled
  function flow(g, pts, w, r, speed, a, gap) {
    if (!speed) return;
    gap = gap || 34;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    route(g, pts, r);
    g.setLineDash([w * .55, gap - w * .55]); 
    pts.run = ((pts.run || 0) + speed * stepT) % (gap * 100); g.lineDashOffset = -pts.run;
    g.strokeStyle = 'rgba(255,255,255,' + (a || .5) + ')'; g.lineWidth = Math.max(1.2, w * .3); g.stroke();
    g.restore();
  }

  /* ---------------- outlines reused by several layers ---------------- */
  function rvOuter(g) {
    var x = RV.x, o = RV.ro;
    g.beginPath();
    g.moveTo(x - 80, RV.flange); g.lineTo(x - 80, RV.flange + 17); g.lineTo(x - o, RV.flange + 27);
    g.lineTo(x - o, NOZ - 27); g.lineTo(x - o - 9, NOZ - 19); g.lineTo(x - o - 22, NOZ - 15);
    g.lineTo(x - o - 22, NOZ + 15); g.lineTo(x - o - 9, NOZ + 19); g.lineTo(x - o, NOZ + 27);
    g.lineTo(x - o, RV.bend);
    g.ellipse(x, RV.bend, o, RV.ryo, 0, Math.PI, 0, true);
    g.lineTo(x + o, NOZ + 27); g.lineTo(x + o + 9, NOZ + 19); g.lineTo(x + o + 22, NOZ + 15);
    g.lineTo(x + o + 22, NOZ - 15); g.lineTo(x + o + 9, NOZ - 19); g.lineTo(x + o, NOZ - 27);
    g.lineTo(x + o, RV.flange + 27); g.lineTo(x + 80, RV.flange + 17); g.lineTo(x + 80, RV.flange);
    g.closePath();
  }
  function rvCavity(g) {
    var x = RV.x, i = RV.ri, b = 10;
    g.beginPath();
    g.moveTo(x - i, RV.flange);
    g.lineTo(x - i, NOZ - b); g.lineTo(x - RV.ro - 22, NOZ - b); g.lineTo(x - RV.ro - 22, NOZ + b); g.lineTo(x - i, NOZ + b);
    g.lineTo(x - i, RV.bend);
    g.ellipse(x, RV.bend, i, RV.ryi, 0, Math.PI, 0, true);
    g.lineTo(x + i, NOZ + b); g.lineTo(x + RV.ro + 22, NOZ + b); g.lineTo(x + RV.ro + 22, NOZ - b); g.lineTo(x + i, NOZ - b);
    g.lineTo(x + i, RV.flange);
    g.closePath();
  }
  function pzPath(g, r, capr, inset) {
    var t = PZ.top + inset, b = PZ.bot - inset;
    g.beginPath();
    g.moveTo(PZ.x - r, t + capr);
    g.ellipse(PZ.x, t + capr, r, capr, 0, Math.PI, 0, false);
    g.lineTo(PZ.x + r, b - capr);
    g.ellipse(PZ.x, b - capr, r, capr, 0, 0, Math.PI, false);
    g.closePath();
  }
  function sgPath(g, d) {            // d = inset from the outer surface
    var x = SG.x, u = SG.ru - d, l = SG.rl - d;
    g.beginPath();
    g.moveTo(x - u, SG.drum);
    g.ellipse(x, SG.drum, u, SG.drum - SG.top - d, 0, Math.PI, 0, false);
    g.lineTo(x + u, SG.cone0); g.lineTo(x + l, SG.cone1); g.lineTo(x + l, SG.sheet);
    g.lineTo(x - l, SG.sheet); g.lineTo(x - l, SG.cone1); g.lineTo(x - u, SG.cone0);
    g.closePath();
  }
  function sgHead(g, d) {
    var x = SG.x, l = SG.rl - d;
    g.beginPath();
    g.moveTo(x - l, SG.sheet + 10); g.lineTo(x + l, SG.sheet + 10);
    g.ellipse(x, SG.sheet + 10, l, SG.bot - SG.sheet - 10 - d, 0, 0, Math.PI, false);
    g.closePath();
  }

  /* ---------------- pipe routes ---------------- */
  var P = {
    hot:   [[RV.x + 92, NOZ], [590, NOZ], [607, 432]],
    cross: [[649, 432], [662, 470], [662, 690], [RC.x, 690], [RC.x, 500]],
    cold:  [[146, NOZ], [RV.x - 92, NOZ]],
    surge: [[PZ.x, PZ.bot], [PZ.x, NOZ - 8]],
    spray: [[190, NOZ - 12], [190, 92], [PZ.x, 92], [PZ.x, PZ.top + 4]],
    relief: [[PZ.x + 16, PZ.top + 8], [PZ.x + 16, 104], [540, 104], [540, 594]],
    steam: [[SG.x, SG.top + 2], [SG.x, 78], [828, 78], [828, 276]],
    dump:  [[786, 78], [786, 446], [866, 446]],
    feed:  [[958, 556], [958, 640], [754, 640], [754, 240], [SG.x + SG.ru - 4, 240]],
    letdown: [[176, 680], [176, 628]],
    cwIn: [[1087, 711], [1087, 508], [1072, 508]], cwOut: [[1072, 452], [1106, 452], [1106, 711]],
    charge: [[207, 560], [207, NOZ + 12]]
  };

  /* ================================================================
     STATIC LAYER 1 - buildings, vessel bodies, empty cavities
     ================================================================ */
  function paintBack(g) {
    building(g);
    // soft contact shadow so equipment lifts off the background
    g.save(); g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 26; g.shadowOffsetY = 6; g.fillStyle = '#0c100f';
    rvOuter(g); g.fill(); pzPath(g, PZ.ro, PZ.cap + 4, 0); g.fill(); sgPath(g, 0); g.fill(); sgHead(g, 0); g.fill();
    rr(g, RC.x - 38, 236, 76, 252, 8); g.fill();
    g.restore();

    // pipes behind the vessels
    pipeBody(g, P.spray, 4, 12); pipeBody(g, P.relief, 5, 12);
    pipeBody(g, P.letdown, 5, 6); pipeBody(g, P.charge, 5, 6);
    pipeBody(g, P.cross, 20, 26);
    pipeBody(g, P.cold, 20, 10); pipeBody(g, P.hot, 20, 26);
    pipeBody(g, P.surge, 11, 6);
    pipeBody(g, P.steam, 13, 20); pipeBody(g, P.dump, 8, 16);
    pipeBody(g, P.feed, 9, 18);

    hcyl(g, 494, 592, 92, 28, [[0, '#39423e'], [.22, '#9aa49e'], [.45, '#7c8780'], [1, '#262d2a']], 13);
    g.fillStyle = '#2b3330'; g.fillRect(510, 620, 7, 8); g.fillRect(563, 620, 7, 8);

    pumpBody(g);
    // reactor vessel: cut wall, then the empty cavity
    section(g, rvOuter, [RV.x - 96, RV.flange, 192, 260]);
    rvCavity(g); g.fillStyle = K.cav; g.fill();
    // pressurizer
    skirt(g);
    section(g, function (q) { pzPath(q, PZ.ro, PZ.cap + 4, 0); }, [PZ.x - PZ.ro, PZ.top, PZ.ro * 2, PZ.bot - PZ.top]);
    pzPath(g, PZ.ri, PZ.cap, 6); g.fillStyle = K.cav; g.fill();
    // steam generator
    section(g, function (q) { sgPath(q, 0); }, [SG.x - SG.ru, SG.top, SG.ru * 2, SG.sheet - SG.top]);
    sgPath(g, 6); g.fillStyle = K.cav; g.fill();
    section(g, function (q) { sgHead(q, 0); }, [SG.x - SG.rl, SG.sheet, SG.rl * 2, 60]);
    sgHead(g, 6); g.fillStyle = K.cav; g.fill();
    turbineBack(g);
  }

  function building(g) {
    // surroundings
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, K.out0); bg.addColorStop(1, K.out1);
    g.fillStyle = bg; g.fillRect(-600, -600, W + 1200, H + 1200);

    function dome(q, x0, x1, spring, ry) {
      q.beginPath(); q.moveTo(x0, 712); q.lineTo(x0, spring);
      q.ellipse((x0 + x1) / 2, spring, (x1 - x0) / 2, ry, 0, Math.PI, 0, false);
      q.lineTo(x1, 712); q.closePath();
    }
    // containment: prestressed concrete shell with its steel liner
    dome(g, 14, 736, 122, 110);
    g.fillStyle = vGrad(g, 10, 700, [[0, K.conc0], [.4, '#373f3b'], [1, K.conc1]]); g.fill();
    g.save(); dome(g, 14, 736, 122, 110); g.clip(); hatch(g, 0, 0, 760, 720, 9, K.concLine, .8); g.restore();
    dome(g, 14, 736, 122, 110); g.strokeStyle = K.edge; g.lineWidth = 1; g.stroke();
    dome(g, 34, 716, 122, 90);
    var ig = g.createRadialGradient(340, 330, 60, 370, 400, 520);
    ig.addColorStop(0, '#1d2321'); ig.addColorStop(.6, K.in0); ig.addColorStop(1, K.in1);
    g.fillStyle = ig; g.fill();
    g.strokeStyle = '#050807'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = 'rgba(205,218,210,.34)'; g.lineWidth = .9; g.stroke();

    // foundation raft
    g.fillStyle = vGrad(g, 712, 30, [[0, '#3f4843'], [1, '#262d2a']]);
    g.fillRect(4, 712, 742, 26);
    g.save(); g.beginPath(); g.rect(4, 712, 742, 26); g.clip(); hatch(g, 4, 712, 742, 26, 9, K.concLine, .8); g.restore();
    g.strokeStyle = K.edge; g.lineWidth = 1; g.strokeRect(4, 712, 742, 26);

    // internal concrete: refuelling cavity, reactor pit
    g.fillStyle = 'rgba(120,136,127,.13)'; g.strokeStyle = 'rgba(200,214,206,.16)'; g.lineWidth = .9;
    [[206, 212, 12, 192], [394, 212, 12, 192], [208, 506, 16, 160], [388, 506, 16, 160]].forEach(function (b) { g.fillRect(b[0], b[1], b[2], b[3]); g.strokeRect(b[0], b[1], b[2], b[3]); });
    // polar crane rail beam
    g.fillStyle = '#2f3734'; g.strokeStyle = K.line; g.lineWidth = 1;
    g.fillRect(38, 146, 674, 6); g.strokeRect(38, 146, 674, 6);
    g.fillStyle = 'rgba(210,222,214,.14)'; g.fillRect(38, 146, 674, 1.2);
    [38, 700].forEach(function (x) { g.fillStyle = '#39423e'; g.fillRect(x, 152, 12, 10); });
    // crane trolley with its hook
    g.fillStyle = '#a9873a'; rr(g, 94, 137, 40, 9, 2); g.fill(); g.strokeStyle = K.line; g.lineWidth = 1; g.stroke();
    g.strokeStyle = '#7d8883'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(114, 152); g.lineTo(114, 164); g.stroke();

    // turbine hall
    g.beginPath(); g.moveTo(772, 712); g.lineTo(772, 60); g.lineTo(1190, 44); g.lineTo(1190, 712); g.closePath();
    g.fillStyle = vGrad(g, 44, 668, [[0, '#141918'], [1, '#0f1312']]); g.fill();
    g.strokeStyle = '#4a544f'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = 'rgba(205,218,210,.18)'; g.lineWidth = .8; g.stroke();
    g.fillStyle = vGrad(g, 712, 30, [[0, '#343c38'], [1, '#222826']]);
    g.fillRect(746, 712, 452, 26); g.strokeStyle = 'rgba(214,226,218,.16)'; g.lineWidth = .8; g.strokeRect(746, 712, 452, 26);
    // operating deck
    g.fillStyle = vGrad(g, TB.deck, 10, [[0, '#59635e'], [1, '#2f3633']]);
    g.fillRect(800, TB.deck, 388, 9);
    g.strokeStyle = K.line; g.strokeRect(800, TB.deck, 388, 9);
    // deck columns
    g.fillStyle = 'rgba(120,136,127,.12)';
    [808, 1078, 1172].forEach(function (x) { g.fillRect(x, TB.deck + 9, 10, 331); });
  }

  function skirt(g) {
    // pressurizer support skirt and heater connections
    g.fillStyle = hGrad(g, PZ.x - 34, 68, DARKST);
    g.beginPath(); g.moveTo(PZ.x - 34, 348); g.lineTo(PZ.x + 34, 348); g.lineTo(PZ.x + 38, 388); g.lineTo(PZ.x - 38, 388); g.closePath();
    g.fill(); g.strokeStyle = K.line; g.lineWidth = 1; g.stroke();
  }

  function pumpBody(g) {
    var x = RC.x;
    // motor
    vcyl(g, x - 28, 226, 56, 12, PAINT, 5);
    vcyl(g, x - 38, 236, 76, 104, PAINT, 5);
    g.strokeStyle = 'rgba(8,12,11,.38)'; g.lineWidth = 1.1; g.beginPath();
    for (var i = 1; i < 11; i++) { g.moveTo(x - 38 + i * 6.9, 252); g.lineTo(x - 38 + i * 6.9, 326); }
    g.stroke();
    g.fillStyle = 'rgba(8,12,11,.35)'; g.fillRect(x - 38, 247, 76, 1.6); g.fillRect(x - 38, 330, 76, 1.6);
    // air coolers
    vcyl(g, x - 48, 258, 11, 54, PAINT, 2); vcyl(g, x + 37, 258, 11, 54, PAINT, 2);
    // motor stand
    g.fillStyle = hGrad(g, x - 32, 64, DARKST);
    g.beginPath(); g.moveTo(x - 32, 340); g.lineTo(x + 32, 340); g.lineTo(x + 25, 388); g.lineTo(x - 25, 388); g.closePath(); g.fill();
    g.strokeStyle = K.line; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = '#0c100f';
    [[-19, 15], [4, 15]].forEach(function (q) { rr(g, x + q[0], 350, q[1], 28, 3); g.fill(); });
    // shaft and seal housing
    vcyl(g, x - 4, 346, 8, 46, STEEL, 0);
    vcyl(g, x - 17, 388, 34, 26, STEEL, 2);
    // main flange and studs
    vcyl(g, x - 38, 414, 76, 12, STEEL, 2);
    g.fillStyle = '#1f2624';
    for (var b = 0; b < 8; b++) { rr(g, x - 34.5 + b * 9.1, 409, 4.4, 20, 1); g.fill(); }
    // casing in section
    section(g, casingOuter, [x - 48, 426, 100, 80]);
    casingInner(g); g.fillStyle = K.cav; g.fill();
  }
  function casingOuter(g) {
    var x = RC.x;
    g.beginPath(); g.moveTo(x - 32, 426); g.bezierCurveTo(x - 54, 440, x - 52, 484, x - 22, 494);
    g.lineTo(x - 15, 506); g.lineTo(x + 15, 506); g.lineTo(x + 22, 494);
    g.bezierCurveTo(x + 32, 490, x + 36, 484, x + 40, 477); g.lineTo(x + 40, 447);
    g.bezierCurveTo(x + 38, 438, x + 36, 432, x + 32, 426); g.closePath();
  }
  function casingInner(g) {
    var x = RC.x;
    g.beginPath(); g.moveTo(x - 24, 433); g.bezierCurveTo(x - 43, 444, x - 42, 478, x - 16, 487);
    g.lineTo(x - 10, 496); g.lineTo(x - 10, 508); g.lineTo(x + 10, 508); g.lineTo(x + 10, 496); g.lineTo(x + 16, 487);
    g.bezierCurveTo(x + 24, 484, x + 28, 478, x + 31, NOZ + 10); g.lineTo(x + 44, NOZ + 10); g.lineTo(x + 44, NOZ - 10);
    g.lineTo(x + 31, NOZ - 10); g.bezierCurveTo(x + 30, 443, x + 28, 438, x + 24, 433); g.closePath();
  }

  /* ---------------- turbine hall, static part ---------------- */
  var LPS = [894, 962, 1030], LPIN = LPS.map(function (x) { return [[x, 217], [x, 250]]; });
  function turbineBack(g) {
    // condenser shell under the three low-pressure casings
    var cx0 = 866, cx1 = 1060;
    g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 20; g.shadowOffsetY = 5; g.fillStyle = '#0c100f'; g.fillRect(cx0, 392, cx1 - cx0, 160); g.restore();
    section(g, function (q) {
      q.beginPath(); q.moveTo(cx0, 404); q.lineTo(cx0, 548); q.arcTo(cx0, 556, cx0 + 8, 556, 8); q.lineTo(cx1 - 8, 556); q.arcTo(cx1, 556, cx1, 548, 8);
      q.lineTo(cx1, 404); q.closePath();
    }, [cx0, 400, cx1 - cx0, 160]);
    g.fillStyle = K.cav; g.fillRect(cx0 + 5, 404, cx1 - cx0 - 10, 147);
    // exhaust necks
    LPS.forEach(function (x) {
      g.fillStyle = hGrad(g, x - 31, 62, [[0, '#4d5752'], [.12, '#161b19'], [.88, '#161b19'], [1, '#4d5752']]);
      g.beginPath(); g.moveTo(x - 30, 352); g.lineTo(x + 30, 352); g.lineTo(x + 33, 406); g.lineTo(x - 33, 406); g.closePath(); g.fill();
      g.strokeStyle = K.line; g.lineWidth = 1; g.stroke();
    });
    // cooling-water connections on the condenser water box
    vcyl(g, cx1 - 2, 424, 14, 108, DARKST, 3);
    pipeBody(g, [[1072, 508], [1087, 508], [1087, 711]], 8, 8);
    pipeBody(g, [[1072, 452], [1106, 452], [1106, 711]], 8, 8);
    // main transformer and generator breaker
    transformer(g);
    // feedwater train
    pumpSymbolBody(g, 904, 640); heater(g, 828, 640);
  }
  function pumpSymbolBody(g, x, y) {
    g.save(); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
    g.beginPath(); g.arc(x, y, 17, 0, TAU); g.fillStyle = hGrad(g, x - 17, 34, STEEL); g.fill(); g.restore();
    g.strokeStyle = K.line; g.lineWidth = 1.2; g.stroke();
    g.beginPath(); g.arc(x, y, 12, 0, TAU); g.fillStyle = K.cav; g.fill();
    g.fillStyle = hGrad(g, x - 14, 28, DARKST); g.beginPath(); g.moveTo(x - 9, y + 15); g.lineTo(x + 9, y + 15); g.lineTo(x + 15, y + 27); g.lineTo(x - 15, y + 27); g.closePath(); g.fill();
    g.strokeStyle = K.line; g.stroke();
  }
  function heater(g, x, y) {
    hcyl(g, x - 30, y - 15, 60, 30, [[0, '#39423e'], [.22, '#9aa49e'], [.45, '#7c8780'], [1, '#262d2a']], 14);
    g.strokeStyle = 'rgba(8,12,11,.45)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x + 15, y - 15); g.lineTo(x + 15, y + 15); g.moveTo(x - 16, y - 15); g.lineTo(x - 16, y + 15); g.stroke();
    g.fillStyle = '#2b3330'; g.fillRect(x - 20, y + 15, 6, 10); g.fillRect(x + 13, y + 15, 6, 10);
  }
  function transformer(g) {
    var x = 1136, y = 560;
    g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14; g.shadowOffsetY = 4;
    vcyl(g, x - 4, y, 46, 62, PAINT, 3); g.restore();
    g.strokeStyle = 'rgba(8,12,11,.4)'; g.lineWidth = 1.2; g.beginPath();
    for (var i = 1; i < 8; i++) { g.moveTo(x - 4 + i * 5.8, y + 9); g.lineTo(x - 4 + i * 5.8, y + 54); } g.stroke();
    // bushings
    [x + 5, x + 19, x + 33].forEach(function (bx) {
      g.fillStyle = '#b8a58c'; g.fillRect(bx - 1.6, y - 17, 3.2, 17);
      g.fillStyle = '#8a775f'; for (var k = 0; k < 4; k++) g.fillRect(bx - 3.4, y - 15 + k * 4, 6.8, 1.8);
    });
  }

  /* ================================================================
     STATIC LAYER 2 - internals and fittings in front of the fluids
     ================================================================ */
  function paintFront(g) {
    vesselInternals(g, upperIn);
    sgInternals(g);
    // pressurizer: heater sheaths, spray nozzle, sight-glass reflections
    g.strokeStyle = 'rgba(20,26,24,.9)'; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath();
    for (var h = 0; h < 6; h++) { var hx = PZ.x - 25 + h * 10; if (h === 2 || h === 3) hx += h === 2 ? -3 : 3; g.moveTo(hx, 374); g.lineTo(hx, 312); }
    g.stroke();
    g.fillStyle = hGrad(g, PZ.x - 5, 10, STEEL); g.beginPath(); g.moveTo(PZ.x - 3, 134); g.lineTo(PZ.x + 3, 134); g.lineTo(PZ.x + 7, 148); g.lineTo(PZ.x - 7, 148); g.closePath(); g.fill();
    g.strokeStyle = K.line; g.lineWidth = .8; g.stroke();
    gloss(g, function (q) { pzPath(q, PZ.ri, PZ.cap, 6); }, PZ.x - PZ.ri, PZ.top, PZ.ri * 2, PZ.bot - PZ.top);
    turbineFront(g);
    // valves
    valve(g, 754, 440, 11, true); valve(g, 786, 214, 10, true); valve(g, 828, 150, 12, true);
    valve(g, 330, 92, 8, false); valve(g, 516, 104, 8, false);
    // penetrations through the containment wall
    g.fillStyle = '#6f7a74'; g.strokeStyle = K.line; g.lineWidth = 1;
    [[711, 66, 30, 24], [711, 230, 30, 20]].forEach(function (b) { rr(g, b[0], b[1], 5, b[3], 1); g.fill(); g.stroke(); rr(g, b[0] + b[2] - 5, b[1], 5, b[3], 1); g.fill(); g.stroke(); });
  }
  function gloss(g, fn, x, y, w, h) {
    g.save(); fn(g); g.clip();
    g.fillStyle = hGrad(g, x, w, [[0, 'rgba(0,0,0,.42)'], [.12, 'rgba(0,0,0,.06)'], [.2, 'rgba(255,255,255,.13)'], [.3, 'rgba(255,255,255,.02)'], [.75, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.45)']]);
    g.fillRect(x, y, w, h); g.restore();
  }
  function valve(g, x, y, r, vert) {
    g.save(); g.translate(x, y); if (vert) g.rotate(Math.PI / 2);
    g.beginPath(); g.moveTo(-r, -r * .82); g.lineTo(r, r * .82); g.lineTo(r, -r * .82); g.lineTo(-r, r * .82); g.closePath();
    g.fillStyle = vGrad(g, -r, 2 * r, [[0, '#c9d1cc'], [.5, '#8b958f'], [1, '#4c5551']]); g.fill();
    g.strokeStyle = K.line; g.lineWidth = 1.2; g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r * 1.35); g.strokeStyle = '#9aa49e'; g.lineWidth = 2; g.stroke();
    g.restore();
  }

  var upperIn = true;
  function vesselInternals(g, upper) {
    var x = RV.x, b = RV.bar;
    // core barrel with its outlet port, hung from the flange ledge
    g.strokeStyle = K.line; g.lineWidth = 4.6; g.lineCap = 'butt';
    function barrel() {
      g.beginPath();
      g.moveTo(x - RV.ri, RV.flange + 5); g.lineTo(x - b, RV.flange + 5); g.lineTo(x - b, 612);
      g.moveTo(x + RV.ri, RV.flange + 5); g.lineTo(x + b, RV.flange + 5); g.lineTo(x + b, NOZ - 11);
      g.moveTo(x + b, NOZ + 11); g.lineTo(x + b, 612);
      g.moveTo(x + b - 1, NOZ - 11); g.lineTo(x + RV.ri, NOZ - 11); g.moveTo(x + b - 1, NOZ + 11); g.lineTo(x + RV.ri, NOZ + 11);
    }
    barrel(); g.stroke(); g.strokeStyle = '#aab4ae'; g.lineWidth = 2.4; barrel(); g.stroke();
    // plates: upper support, upper core, lower core, lower support forging
    [[414, 5, 48, 1], [487, 4.5, 48, 1], [598, 4.5, 48], [607, 8, 48]].forEach(function (p) {
      if (p[3] && !upper) return;
      g.fillStyle = vGrad(g, p[0], p[1], [[0, '#c4cdc7'], [1, '#6f7a74']]); g.fillRect(x - p[2], p[0], p[2] * 2, p[1]);
      g.strokeStyle = K.line; g.lineWidth = .8; g.strokeRect(x - p[2], p[0], p[2] * 2, p[1]);
    });
    // secondary support and bottom-mounted instrument thimbles
    g.strokeStyle = 'rgba(188,200,192,.5)'; g.lineWidth = 1.1; g.beginPath();
    [-30, -18, -6, 6, 18, 30].forEach(function (o) { g.moveTo(x + o, 615); g.lineTo(x + o, 588 + Math.sqrt(1 - Math.pow(o / 61, 2)) * 57 + 9); });
    g.stroke();
    // baffle around the fuel
    g.fillStyle = '#8c968f'; g.fillRect(x - 48, RV.coreTop, 1.8, 102); g.fillRect(x + 46.2, RV.coreTop, 1.8, 102);
    // cladding highlight on the vessel inner wall
    g.strokeStyle = 'rgba(232,240,234,.5)'; g.lineWidth = .9; rvCavity(g); g.stroke();
  }

  function sgInternals(g) {
    var x = SG.x;
    // tube bundle wrapper
    g.strokeStyle = 'rgba(160,172,165,.75)'; g.lineWidth = 1.5; g.beginPath();
    g.moveTo(x - 40, 384); g.lineTo(x - 40, 290); g.quadraticCurveTo(x - 42, 262, x - 52, 252); g.lineTo(x - 52, 238); g.lineTo(x - 34, 232);
    g.moveTo(x + 40, 384); g.lineTo(x + 40, 290); g.quadraticCurveTo(x + 42, 262, x + 52, 252); g.lineTo(x + 52, 238); g.lineTo(x + 34, 232);
    g.stroke();
    // swirl-vane separators
    for (var i = -1; i <= 1; i++) {
      var sx = x + i * 25;
      g.fillStyle = hGrad(g, sx - 8, 16, [[0, 'rgba(70,80,75,.9)'], [.3, 'rgba(178,190,183,.85)'], [1, 'rgba(58,67,63,.9)']]);
      rr(g, sx - 8, 193, 16, 38, 2); g.fill(); g.strokeStyle = 'rgba(7,10,9,.8)'; g.lineWidth = .8; g.stroke();
      g.strokeStyle = 'rgba(12,16,15,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx - 7, 214); g.lineTo(sx + 7, 206); g.moveTo(sx - 7, 208); g.lineTo(sx + 7, 200); g.stroke();
    }
    // chevron dryers
    g.fillStyle = 'rgba(96,108,101,.5)'; g.fillRect(x - 46, 157, 92, 19);
    g.strokeStyle = 'rgba(206,218,210,.62)'; g.lineWidth = .9; g.beginPath();
    for (var c = 0; c < 15; c++) { var dx = x - 44 + c * 6.2; g.moveTo(dx, 158); g.lineTo(dx + 3, 166.5); g.lineTo(dx, 175); }
    g.stroke(); g.strokeStyle = 'rgba(7,10,9,.8)'; g.strokeRect(x - 46, 157, 92, 19);
    // feedwater ring
    g.strokeStyle = K.line; g.lineWidth = 6; g.beginPath(); g.moveTo(x - 56, 244); g.lineTo(x + 62, 244); g.stroke();
    g.strokeStyle = '#a4aea8'; g.lineWidth = 3.8; g.stroke();
    // tubesheet
    section(g, function (q) { q.beginPath(); q.rect(x - SG.rl, SG.sheet - 2, SG.rl * 2, 13); }, [x - SG.rl, SG.sheet - 2, SG.rl * 2, 13]);
    // channel-head partition plate
    g.fillStyle = '#b4beb8'; g.fillRect(x - 1.5, SG.sheet + 11, 3, 28);
    g.strokeStyle = K.line; g.lineWidth = .7; g.strokeRect(x - 1.5, SG.sheet + 11, 3, 28);
    // outlet nozzle
    vcyl(g, x - 11, SG.top - 8, 22, 13, STEEL, 2);
    gloss(g, function (q) { sgPath(q, 6); }, x - SG.ru, SG.top, SG.ru * 2, SG.sheet - SG.top);
  }

  function turbineFront(g) {
    var y = TB.shaft;
    // shaft
    hcyl(g, 798, y - 4, 388, 8, [[0, '#4b5550'], [.3, '#dbe2dd'], [.6, '#8d9791'], [1, '#2b3230']], 1);
    // bearings
    [800, 858, 928, 996, 1064, 1168].forEach(function (x) { hcyl(g, x - 5, y - 11, 10, 22, [[0, '#39423e'], [.3, '#a1aba5'], [1, '#222826']], 2); g.fillStyle = 'rgba(64,74,69,.9)'; g.fillRect(x - 4, y + 11, 8, TB.deck - y - 11); });
    // cross-over to the reheater leaves behind the high-pressure cylinder
    pipeBody(g, CROSS, 9, 12);
    turbineCasing(g, 828, 23, 15, 25);
    // low-pressure cylinders with their exhaust hoods
    LPS.forEach(function (x) {
      g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 12; g.shadowOffsetY = 4;
      hood(g, x); g.fillStyle = vGrad(g, 246, 130, [[0, '#4b605a'], [.16, '#8ea69e'], [.4, '#66807a'], [1, '#33423e']]); g.fill(); g.restore();
      hood(g, x); g.strokeStyle = K.line; g.lineWidth = 1.3; g.stroke();
      // window showing the double-flow blading
      g.save(); g.beginPath(); g.ellipse(x, y, 26, 34, 0, 0, TAU); g.fillStyle = '#0f1413'; g.fill();
      g.strokeStyle = 'rgba(8,11,10,.9)'; g.lineWidth = 2; g.stroke(); g.restore();
    });
    // generator
    g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 14; g.shadowOffsetY = 4;
    hcyl(g, 1076, y - 34, 84, 68, [[0, '#2c3936'], [.14, '#617a73'], [.3, '#a2b8b0'], [.52, '#6b857d'], [.85, '#33433e'], [1, '#1e2725']], 9); g.restore();
    g.strokeStyle = 'rgba(10,14,13,.4)'; g.lineWidth = 1.3; g.beginPath();
    for (var i = 1; i < 9; i++) { g.moveTo(1076 + i * 9.4, y - 33); g.lineTo(1076 + i * 9.4, y + 33); } g.stroke();
    hcyl(g, 1160, y - 24, 8, 48, [[0, '#39423e'], [.3, '#a1aba5'], [1, '#222826']], 2);
    hcyl(g, 1070, y - 24, 7, 48, [[0, '#39423e'], [.3, '#a1aba5'], [1, '#222826']], 2);
    hcyl(g, 1170, y - 14, 16, 28, [[0, '#2c3936'], [.3, '#91a89f'], [1, '#222c29']], 3);
    g.fillStyle = '#39443f'; g.fillRect(1082, y + 34, 72, TB.deck - y - 34); g.strokeStyle = K.line; g.lineWidth = 1; g.strokeRect(1082, y + 34, 72, TB.deck - y - 34);
    // moisture separator reheater
    LPS.forEach(function (x) { pipeBody(g, [[x, 208], [x, 250]], 8, 4); });
    hcyl(g, 866, 192, 190, 24, [[0, '#4b5550'], [.25, '#d3dbd5'], [.5, '#97a19b'], [1, '#2f3633']], 12);
    g.strokeStyle = 'rgba(8,12,11,.35)'; g.lineWidth = 1; g.beginPath(); [900, 928, 994, 1022].forEach(function (x) { g.moveTo(x, 193); g.lineTo(x, 215); }); g.stroke();
    g.fillStyle = '#4c5651'; [886, 1030].forEach(function (x) { g.fillRect(x, 216, 5, 14); });
  }
  var CROSS = [[846, 281], [846, 204], [872, 204]];
  function hood(g, x) {
    g.beginPath(); g.moveTo(x - 31, 372); g.lineTo(x - 31, 280); g.bezierCurveTo(x - 31, 258, x - 18, 248, x, 248);
    g.bezierCurveTo(x + 18, 248, x + 31, 258, x + 31, 280); g.lineTo(x + 31, 372); g.closePath();
  }
  function turbineCasing(g, x, hw, r0, r1) {
    var y = TB.shaft;
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
    g.beginPath(); g.moveTo(x - hw, y - r0); g.lineTo(x - 6, y - r1 - 8); g.lineTo(x + 6, y - r1 - 8); g.lineTo(x + hw, y - r0);
    g.lineTo(x + hw, y + r0); g.lineTo(x + 6, y + r1 + 8); g.lineTo(x - 6, y + r1 + 8); g.lineTo(x - hw, y + r0); g.closePath();
    g.fillStyle = vGrad(g, y - r1 - 8, 2 * r1 + 16, [[0, '#4b605a'], [.2, '#9db3ab'], [.45, '#66807a'], [1, '#2a3733']]); g.fill(); g.restore();
    g.strokeStyle = K.line; g.lineWidth = 1.3; g.stroke();
    g.beginPath(); g.moveTo(x - hw + 5, y - r0 + 3); g.lineTo(x, y - r1); g.lineTo(x + hw - 5, y - r0 + 3); g.lineTo(x + hw - 5, y + r0 - 3); g.lineTo(x, y + r1); g.lineTo(x - hw + 5, y + r0 - 3); g.closePath();
    g.fillStyle = '#0f1413'; g.fill();
    g.fillStyle = 'rgba(64,74,69,.9)'; g.fillRect(x - 16, y + r1, 6, TB.deck - y - r1); g.fillRect(x + 10, y + r1, 6, TB.deck - y - r1);
  }

  /* ================================================================
     DYNAMIC - fluids
     ================================================================ */
  function waterRect(g, x, y, w, h, T, a) {
    g.fillStyle = vGrad(g, y, h, [[0, temp(T, a, .03)], [1, temp(T, a, -.07)]]);
    g.fillRect(x, y, w, h);
  }
  function surface(g, x0, x1, y, T, lively) {
    g.beginPath(); g.moveTo(x0, y);
    var n = 10, amp = lively ? 1.5 : .5;
    for (var i = 0; i <= n; i++) { var xx = lerp(x0, x1, i / n); g.lineTo(xx, y + Math.sin(i * 1.7 + phaseT * (lively ? 5 : 1.6)) * amp); }
    g.strokeStyle = temp(T, .95, .2); g.lineWidth = 1.6; g.stroke();
  }
  function vapour(g, x, y, w, h, a) {
    if (h <= 1) return;
    g.fillStyle = vGrad(g, y, h, [[0, 'rgba(214,226,226,' + a * .55 + ')'], [1, 'rgba(214,226,226,' + a + ')']]);
    g.fillRect(x, y, w, h);
  }
  function bubbles(g, key, x, y, w, h, n, rate, r) {
    var rise = adv(key, rate);
    g.fillStyle = 'rgba(236,244,244,.55)';
    for (var i = 0; i < n; i++) {
      var s = (i * 0.618) % 1, k = ((rise * (.6 + s * .8) + i * .37) % 1);
      var bx = x + w * ((i * .7548) % 1) + Math.sin(phaseT * 3 + i) * 1.4, by = y + h * (1 - k);
      g.globalAlpha = .75 * (1 - Math.abs(k - .5) * 1.3); if (g.globalAlpha <= 0) continue;
      g.beginPath(); g.arc(bx, by, r * (.6 + k * .8), 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
  }

  function pipes(g, s) {
    var hot = s.filled ? s.tHot() : s.Tavg, cold = s.filled ? s.tCold() : s.Tavg;
    var run = s.nPumps() / 4, v = run ? 46 + 60 * run : 0;
    function water(pts, w, r, T, speed, a) { pipeFluid(g, pts, w, r, temp(T, a, -.09), temp(T, a, .01)); flow(g, pts, w, r, speed); }
    var wet = s.headOn && !s.filled ? .5 : 1;        // loops partly drained before fill & vent
    water(P.cross, 20, 26, cold, v, wet); water(P.cold, 20, 10, cold, v, wet); water(P.hot, 20, 26, hot, v, wet);
    var surgeT = s.filled ? (s.bubble ? s.Tprz : lerp(s.Tprz, s.Tavg, .3)) : s.Tavg;
    water(P.surge, 11, 6, surgeT, 0, wet);
    // spray
    var spr = s.filled && s.ctrl.spray > 0 && (s.ctrl.rcp[0] || s.ctrl.rcp[1]);
    water(P.spray, 4, 12, cold, spr ? 40 + s.ctrl.spray : 0, s.filled ? 1 : .35);
    // relief line
    pipeFluid(g, P.relief, 5, 12, s.porvOpen ? '#c9d4d4' : '#1c2321', s.porvOpen ? '#f2f7f7' : '#242c29');
    if (s.porvOpen) flow(g, P.relief, 5, 12, 150, .9, 20);
    // chemical and volume control
    water(P.charge, 5, 6, 60, s.filled && s.ctrl.charging > .05 ? 12 + s.ctrl.charging * 2.2 : 0, s.filled ? 1 : .35);
    water(P.letdown, 5, 6, cold, s.filled && s.ctrl.letdown > .05 ? 12 + s.ctrl.letdown * 2.2 : 0, s.filled ? 1 : .35);

    // secondary side: steam is pale, feedwater carries its own temperature
    var hotSec = clamp((s.Tsg - 90) / 60, 0, 1), sa = lerp(.1, 1, hotSec);
    function steam(pts, w, r, on, speed, live) {
      var a = live === false ? .25 : 1;
      pipeFluid(g, pts, w, r, 'rgba(150,164,164,' + sa * a + ')', 'rgba(222,231,231,' + sa * a + ')');
      if (on) flow(g, pts, w, r, speed, .95, 30);
    }
    var turbOn = s.qTurb > 1 || s.ctrl.turbLatched, dumpOn = s.qDump > 1;
    steam(P.steam, 13, 20, s.steamFlow > 5, 60 + clamp(s.steamFlow / 14, 0, 140));
    if (!turbOn) pipeFluid(g, [[828, 158], [828, 276]], 13, 4, '#1a201e', '#222927');
    steam(P.dump, 8, 16, dumpOn, 60 + s.ctrl.dump * 1.4);
    if (!dumpOn) pipeFluid(g, [[786, 222], [786, 446], [866, 446]], 8, 16, '#1a201e', '#222927');
    var fT = s.ctrl.breaker ? 180 : 90, fOn = s.feedFlow > 1;
    water(P.feed, 9, 18, fT, fOn ? 30 + clamp(s.feedFlow / 16, 0, 130) : 0, fOn ? 1 : .42);
  }

  function pumpFluid(g, s) {
    var T = s.filled ? s.tCold() : s.Tavg, n = s.nPumps(), x = RC.x;
    g.save(); casingInner(g); g.clip();
    waterRect(g, x - 50, 426, 100, 84, T, s.filled ? 1 : .5);
    // impeller: vanes sweep across as the shaft turns
    g.fillStyle = 'rgba(12,16,15,.9)'; g.beginPath(); g.moveTo(x - 17, 448); g.lineTo(x + 17, 448); g.lineTo(x + 22, 470); g.lineTo(x + 9, 484); g.lineTo(x - 9, 484); g.lineTo(x - 22, 470); g.closePath(); g.fill();
    g.strokeStyle = n ? '#e4ebe6' : '#87918b'; g.lineWidth = 2; g.lineCap = 'round';
    for (var i = 0; i < 5; i++) {
      var ph = ((i / 5 + (n ? phaseT * 1.9 : .1)) % 1), c = Math.cos(ph * Math.PI);
      g.globalAlpha = .35 + .6 * Math.sin(ph * Math.PI);
      g.beginPath(); g.moveTo(x + c * 13, 452); g.quadraticCurveTo(x + c * 22, 466, x + c * 9, 481); g.stroke();
    }
    g.globalAlpha = 1; g.restore();
  }

  function vessel(g, s) {
    var x = RV.x, b = RV.bar - 2;
    var hot = s.filled ? s.tHot() : s.Tavg, cold = s.filled ? s.tCold() : s.Tavg;
    var level = s.filled || !s.headOn ? RV.flange : NOZ - 20;   // mid-loop until fill & vent
    g.save(); rvCavity(g); g.clip();
    waterRect(g, x - 100, level, 200, RV.bend + 70 - level, cold, 1);
    g.fillStyle = vGrad(g, RV.coreTop, 102, [[0, temp(hot)], [1, temp(cold, 1, -.03)]]); g.fillRect(x - b, RV.coreTop, b * 2, 104);
    g.fillStyle = temp(hot, 1, -.01); g.fillRect(x - b, level, b * 2, RV.coreTop - level + 1);
    g.fillRect(x + b - 1, NOZ - 10, 60, 20);
    if (level > RV.flange) surface(g, x - RV.ri, x + RV.ri, level, cold);
    // downcomer and core flow
    var v = s.nPumps() * 16;
    if (v && s.filled) {
      g.save(); g.lineCap = 'round'; g.setLineDash([5, 22]); g.lineWidth = 2.2; g.strokeStyle = 'rgba(255,255,255,.42)';
      g.lineDashOffset = -(adv('core', 24 + v) % 27); g.beginPath();
      [-1, 1].forEach(function (d) { g.moveTo(x + d * 55.5, NOZ + (d < 0 ? 2 : 14)); g.lineTo(x + d * 55.5, 590); g.quadraticCurveTo(x + d * 48, 628, x + d * 22, 624); });
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.3)'; g.beginPath();
      [-24, 0, 24].forEach(function (o) { g.moveTo(x + o, 490); g.lineTo(x + o, 470); }); g.moveTo(x - 6, NOZ); g.lineTo(x + 92, NOZ); g.stroke();
      g.restore();
    }
    g.restore();
    fuel(g, s);
  }

  // the core is loaded from the periphery inwards
  function loadOrder(i) { return i < RV.nA / 2 ? i * 2 : (RV.nA - 1 - i) * 2 + 1; }

  function fuel(g, s) {
    var x = RV.x, n = RV.nA, pitch = RV.half * 2 / n, loaded = s.coreLoaded / 100 * n, y0 = RV.coreTop + 1, h = 101;
    var p = s.thermalPower();
    // fission power on a log scale: source range is dark, full power is bright
    var gI = s.coreLoaded >= 100 ? clamp((Math.log10(Math.max(p, 1e-6)) + 2) / 5.5, 0, 1) : 0;
    for (var i = 0; i < n; i++) {
      var fx = x - RV.half + i * pitch + .5, w = pitch - 1;
      if (loadOrder(i) >= loaded) {
        g.strokeStyle = 'rgba(200,214,206,.16)'; g.lineWidth = .6; g.strokeRect(fx + .4, y0 + .4, w - .8, h - .8); continue;
      }
      g.fillStyle = hGrad(g, fx, w, [[0, '#2f3734'], [.35, '#8f9a94'], [1, '#39423e']]); g.fillRect(fx, y0, w, h);
      if (gI > 0) {
        var radial = 1 - .45 * Math.pow(Math.abs(i - (n - 1) / 2) / (n / 2), 2);
        var a = gI * radial;
        g.fillStyle = vGrad(g, y0, h, [[0, 'rgba(255,170,72,' + a * .16 + ')'], [.22, 'rgba(255,186,92,' + a * .7 + ')'], [.52, 'rgba(255,226,170,' + a * .95 + ')'], [.8, 'rgba(255,186,92,' + a * .7 + ')'], [1, 'rgba(255,170,72,' + a * .16 + ')']]);
        g.fillRect(fx, y0, w, h);
      }
      // nozzles and spacer grids
      g.fillStyle = '#c6cfc9'; g.fillRect(fx, y0, w, 3); g.fillRect(fx, y0 + h - 3, w, 3);
      g.fillStyle = 'rgba(14,19,17,.5)'; for (var k = 1; k < 7; k++) g.fillRect(fx, y0 + 3 + k * 13.7, w, 1.3);
    }
    if (gI > .35) {
      var rg = g.createRadialGradient(x, y0 + h / 2, 6, x, y0 + h / 2, 84), ga = (gI - .35) / .65;
      rg.addColorStop(0, 'rgba(255,206,130,' + .34 * ga + ')'); rg.addColorStop(1, 'rgba(255,150,60,0)');
      g.save(); rvCavity(g); g.clip(); g.fillStyle = rg; g.fillRect(x - 80, y0 - 40, 160, h + 80); g.restore();
    }
  }

  // rod cluster assemblies: S = shutdown bank, C = control bank
  var RCCA = [[1, 'S'], [4, 'C'], [7, 'S'], [10, 'C'], [13, 'S']];
  function rods(g, s, assembled) {
    var x = RV.x, pitch = RV.half * 2 / RV.nA, loaded = s.coreLoaded / 100 * RV.nA;
    RCCA.forEach(function (r) {
      var pos = r[1] === 'C' ? s.cbPos : s.sdPos, cx = x - RV.half + (r[0] + .5) * pitch;
      if (loadOrder(r[0]) >= loaded) return;       // clusters travel with their assembly
      var tip = RV.coreTop + 3 + 96 * (1 - pos / 100), top = tip - 97;
      var tone = r[1] === 'C' ? U.tok('rod-cb') : U.tok('rod-sd');
      if (assembled) {
        // guide tube above the core, then the drive shaft up into its mechanism
        g.fillStyle = 'rgba(16,21,19,.55)'; g.fillRect(cx - 4.4, 420, 8.8, 67);
        g.strokeStyle = K.line; g.lineWidth = 3; g.lineCap = 'butt'; g.beginPath(); g.moveTo(cx, top); g.lineTo(cx, top - 130); g.stroke();
        g.strokeStyle = '#c9d2cc'; g.lineWidth = 1.5; g.stroke();
      }
      // absorber fingers under the spider
      g.strokeStyle = K.line; g.lineWidth = 7.4; g.beginPath(); g.moveTo(cx, top); g.lineTo(cx, tip); g.stroke();
      g.strokeStyle = tone; g.lineWidth = 1.7; g.beginPath();
      [-2.1, 0, 2.1].forEach(function (o) { g.moveTo(cx + o, top); g.lineTo(cx + o, tip); }); g.stroke();
      g.fillStyle = tone; g.fillRect(cx - 4, top - 2, 8, 3);
    });
  }

  function closureHead(g) {
    // drawn in vessel coordinates; the caller translates it during the lift
    var x = RV.x;
    // control rod drive mechanisms
    [-36.8, -18.4, 0, 18.4, 36.8].forEach(function (o) {
      var yb = 386 - Math.sqrt(1 - Math.pow(o / 70, 2)) * 44, t = RV.crdTop;
      g.fillStyle = hGrad(g, x + o - 3.4, 6.8, STEEL); g.fillRect(x + o - 3.4, t, 6.8, yb - t + 4);
      g.strokeStyle = K.line; g.lineWidth = .8; g.strokeRect(x + o - 3.4, t, 6.8, yb - t + 4);
      vcyl(g, x + o - 7, 294, 14, 34, PAINT, 2);
      g.fillStyle = 'rgba(8,12,11,.45)'; g.fillRect(x + o - 7, 304, 14, 1.3); g.fillRect(x + o - 7, 316, 14, 1.3);
    });
    g.fillStyle = '#79847e'; g.fillRect(x - 50, 278, 100, 4.5); g.strokeStyle = K.line; g.lineWidth = .8; g.strokeRect(x - 50, 278, 100, 4.5);
    function dome(q) {
      q.beginPath(); q.moveTo(x - 80, 402); q.lineTo(x - 80, 384); q.lineTo(x - 68, 380);
      q.ellipse(x, 384, 68, 46, 0, Math.PI, 0, false); q.lineTo(x + 80, 384); q.lineTo(x + 80, 402); q.closePath();
    }
    section(g, dome, [x - 80, 336, 160, 68]);
  }
  function headCavity(g) {
    g.beginPath(); g.moveTo(RV.x - RV.ri, 403); g.lineTo(RV.x - RV.ri, 386); g.ellipse(RV.x, 386, RV.ri, 39, 0, Math.PI, 0, false); g.lineTo(RV.x + RV.ri, 403); g.closePath();
  }
  function studs(g) {
    [-75, 75].forEach(function (o) {
      vcyl(g, RV.x + o - 3.2, 374, 6.4, 40, STEEL, 1); vcyl(g, RV.x + o - 5.4, 377, 10.8, 6, DARKST, 1);
    });
  }

  function headAssembly(s, dt) {
    // the head is lowered when it is installed (visual only, real time)
    var to = s.headOn ? 1 : 0;
    if (U.calm()) headAnim = to; else headAnim = to ? Math.min(1, headAnim + dt / 1.7) : 0;
    var e = headAnim * headAnim * (3 - 2 * headAnim);
    return { on: headAnim >= 1, dy: lerp(-96, 0, e), a: clamp(headAnim * 5, 0, 1), lifting: headAnim > 0 && headAnim < 1 };
  }

  function refuelling(g, s, hd) {
    var x = RV.x;
    if (!s.headOn) {
      // flooded refuelling cavity over the open vessel
      g.save(); g.beginPath(); g.rect(218, 232, 176, 171); g.clip();
      g.fillStyle = vGrad(g, 232, 171, [[0, 'rgba(66,130,170,.30)'], [1, 'rgba(46,110,160,.62)']]); g.fillRect(218, 232, 176, 171);
      if (s.coreLoaded > 0) {
        var ck = g.createRadialGradient(x, 410, 8, x, 400, 130), a = .5 * s.coreLoaded / 100;
        ck.addColorStop(0, 'rgba(96,190,255,' + a + ')'); ck.addColorStop(1, 'rgba(60,140,230,0)'); g.fillStyle = ck; g.fillRect(218, 232, 176, 171);
      }
      g.restore(); surface(g, 218, 394, 232, 45);
      // refuelling machine: bridge, trolley, telescopic mast
      var n = RV.nA, cur = Math.min(n - 1, Math.floor(s.coreLoaded / 100 * n)), i = cur % 2 ? n - 1 - (cur - 1) / 2 : cur / 2;
      var busy = !!s._loading, mx = busy ? x - RV.half + (i + .5) * RV.half * 2 / n : 356;
      var frac = busy ? (s.coreLoaded / 100 * n) % 1 : 0, drop = busy ? lerp(250, 490, Math.min(1, frac * 1.25)) : 262;
      hcyl(g, 210, 206, 192, 8, [[0, '#d9b45a'], [.4, '#c39a3a'], [1, '#6f551c']], 1);
      vcyl(g, mx - 13, 192, 26, 16, PAINT, 2);
      vcyl(g, mx - 3.4, 208, 6.8, Math.max(20, drop - 224), STEEL, 1);
      if (busy) { g.fillStyle = hGrad(g, mx - 2.8, 5.6, [[0, '#4b5550'], [.4, '#dfe6e1'], [1, '#59635e']]); g.fillRect(mx - 2.8, drop - 18, 5.6, 101); g.fillStyle = 'rgba(14,19,17,.5)'; for (var k = 1; k < 7; k++) g.fillRect(mx - 2.8, drop - 14 + k * 13.7, 5.6, 1.2); }
    }
    if (hd.lifting) {
      // the closure head comes down on the polar crane
      g.fillStyle = '#c39a3a'; rr(g, x - 20, 137, 40, 9, 2); g.fill(); g.strokeStyle = K.line; g.lineWidth = 1; g.stroke();
      var top = RV.crdTop + hd.dy; g.strokeStyle = '#aab4ae'; g.lineWidth = 1.3; g.beginPath();
      g.moveTo(x - 6, 146); g.lineTo(x - 30, top + 12); g.moveTo(x + 6, 146); g.lineTo(x + 30, top + 12); g.stroke();
    }
  }

  function pressurizer(g, s) {
    var x = PZ.x, y0 = PZ.top + 6, y1 = PZ.bot - 6, lv = s.filled ? s.przLevel / 100 : 0, yw = lerp(y1, y0, lv);
    if (!s.filled) return;
    g.save(); pzPath(g, PZ.ri, PZ.cap, 6); g.clip();
    if (s.bubble) vapour(g, x - 40, y0, 80, yw - y0, .34);
    waterRect(g, x - 40, yw, 80, y1 - yw + 1, s.Tprz, 1);
    var q = s.ctrl.heater / 100 + (s.ctrl.heaterBackup ? 1 : 0), cov = !(s.bubble && s.przLevel < 8);
    if (q > .02 && cov) bubbles(g, 'prz', x - 26, Math.max(yw, y1 - 120), 52, Math.min(120, y1 - yw), Math.round(6 + q * 14), .5, 1.5);
    if (s.bubble) surface(g, x - 34, x + 34, yw, s.Tprz, q > .3);
    // spray cone
    if (s.bubble && s.ctrl.spray > 0 && (s.ctrl.rcp[0] || s.ctrl.rcp[1])) {
      g.strokeStyle = temp(s.tCold(), .9, .22); g.lineWidth = 1.2; g.lineCap = 'round'; g.setLineDash([4, 6]); g.lineDashOffset = -phaseT * 60; g.beginPath();
      for (var j = -3; j <= 3; j++) { g.moveTo(x + j * 1.6, 149); g.lineTo(x + j * 9.5, Math.min(yw, 149 + 64)); }
      g.stroke(); g.setLineDash([]);
    }
    g.restore();
  }
  function heaters(g, s) {
    if (!s.filled) return;
    var prop = s.ctrl.heater / 100, bk = s.ctrl.heaterBackup ? 1 : 0, cut = s.bubble && s.przLevel < 8;
    g.lineCap = 'round';
    for (var h = 0; h < 6; h++) {
      var hx = PZ.x - 25 + h * 10; if (h === 2 || h === 3) hx += h === 2 ? -3 : 3;
      var a = cut ? 0 : (h === 1 || h === 4) ? bk : prop;            // backup groups sit between the proportional ones
      if (a <= .01) continue;
      g.strokeStyle = 'rgba(255,196,96,' + .28 * a + ')'; g.lineWidth = 7; g.beginPath(); g.moveTo(hx, 372); g.lineTo(hx, 314); g.stroke();
      g.strokeStyle = 'rgba(255,214,140,' + (.35 + .65 * a) + ')'; g.lineWidth = 2; g.stroke();
    }
  }

  // narrow-range level covers the tube bundle top (0 %) to the dryers (100 %)
  function sgY(l) { return lerp(268, 180, l / 100); }
  function steamGen(g, s) {
    var x = SG.x, yw = sgY(s.sgLevel), hot = s.filled ? s.tHot() : s.Tavg, cold = s.filled ? s.tCold() : s.Tavg;
    var boil = clamp((s.Tsg - 95) / 40, 0, 1);
    // channel head
    g.save(); sgHead(g, 6); g.clip(); g.globalAlpha = s.filled ? 1 : .45;
    g.fillStyle = temp(hot, 1, -.02); g.fillRect(x - 50, SG.sheet, 50, 60); g.fillStyle = temp(cold, 1, -.02); g.fillRect(x, SG.sheet, 50, 60); g.restore();
    g.save(); sgPath(g, 6); g.clip();
    if (boil > 0) vapour(g, x - 66, SG.top, 132, yw - SG.top, .3 * boil);
    waterRect(g, x - 66, yw, 132, SG.sheet - yw, s.Tsg, 1);
    // tube bundle: primary water cools as it climbs one leg and falls in the other
    var tg = hGrad(g, x - 36, 72, [[0, temp(hot, 1, .05)], [.5, temp((hot + cold) / 2, 1, .05)], [1, temp(cold, 1, .05)]]);
    for (var i = 0; i < 6; i++) {
      var r = 7 + i * 5.4;
      g.beginPath(); g.moveTo(x - r, SG.sheet); g.lineTo(x - r, 312); g.arc(x, 312, r, Math.PI, 0, false); g.lineTo(x + r, SG.sheet);
      g.strokeStyle = 'rgba(9,13,12,.75)'; g.lineWidth = 4; g.stroke();
      g.strokeStyle = tg; g.globalAlpha = s.filled ? 1 : .4; g.lineWidth = 2.5; g.stroke(); g.globalAlpha = 1;
    }
    // tube support plates
    g.fillStyle = 'rgba(176,188,181,.5)'; [328, 344, 360, 376].forEach(function (yy) { g.fillRect(x - 39, yy, 78, 1.3); });
    if (boil > .3 && s.steamFlow > 1) bubbles(g, 'sg', x - 38, yw, 76, SG.sheet - yw - 6, Math.round(10 + clamp(s.steamFlow / 60, 0, 26)), .32 + s.steamFlow / 5000, 1.5);
    surface(g, x - 60, x + 60, yw, s.Tsg, s.steamFlow > 50);
    g.restore();
  }

  function turbine(g, s) {
    var y = TB.shaft, spin = s.rpm / 3000, sh = adv('rotor', spin > 0 ? 1.2 + spin * 3 : 0);
    var sOn = s.qTurb > 1, hotSteam = clamp((s.Tsg - 90) / 60, 0, 1);
    function blades(x, hw, r0, r1, n) {
      for (var side = -1; side <= 1; side += 2) for (var i = 0; i < n; i++) {
        var f = i / (n - 1), bx = x + side * (3 + f * hw), h = lerp(r0, r1, f), sc = spin > .01 ? .72 + .28 * Math.sin(sh * 9 + i * 1.3 + side) : .72;
        g.strokeStyle = 'rgba(214,225,218,' + sc * .85 + ')'; g.lineWidth = i % 2 ? 1.1 : 2; g.beginPath(); g.moveTo(bx, y - h); g.lineTo(bx, y + h); g.stroke();
      }
    }
    if (sOn) {
      var a = clamp(s.mwe / 1100, .15, 1);
      LPS.forEach(function (x) { var rg = g.createRadialGradient(x, y, 2, x, y, 32); rg.addColorStop(0, 'rgba(226,236,236,' + .4 * a + ')'); rg.addColorStop(1, 'rgba(226,236,236,' + .06 * a + ')'); g.fillStyle = rg; g.beginPath(); g.ellipse(x, y, 25, 33, 0, 0, TAU); g.fill(); });
    }
    blades(828, 13, 21, 11, 5);
    LPS.forEach(function (x) { blades(x, 18, 8, 25, 6); });
    // rotor line over the windows
    g.fillStyle = vGrad(g, y - 3.5, 7, [[0, '#7f8a84'], [.35, '#eef3ef'], [1, '#4b5550']]);
    LPS.concat([828]).forEach(function (x) { g.fillRect(x - 24, y - 3.5, 48, 7); });
    // cross-over steam
    var c0 = sOn ? 'rgba(150,164,164,1)' : '#1a201e', c1 = sOn ? 'rgba(222,231,231,1)' : '#222927';
    pipeFluid(g, CROSS, 9, 12, c0, c1); if (sOn) flow(g, CROSS, 9, 12, 110, .95, 26);
    LPIN.forEach(function (p) { pipeFluid(g, p, 8, 4, c0, c1); if (sOn) flow(g, p, 8, 4, 90, .95, 22); });

    // condenser: exhaust steam, tube bundles, hotwell
    var load = clamp((s.qTurb + s.qDump) / 3000, 0, 1);
    g.save(); g.beginPath(); g.rect(871, 400, 184, 151); g.clip();
    if (load > .001) { g.fillStyle = vGrad(g, 400, 116, [[0, 'rgba(214,226,226,' + (.12 + .3 * load) + ')'], [1, 'rgba(214,226,226,.03)']]); g.fillRect(871, 400, 184, 116); }
    for (var b = 0; b < 2; b++) for (var r = 0; r < 6; r++) for (var c = 0; c < 9; c++) {
      var tx = 886 + b * 88 + c * 8.6 + (r % 2 ? 4.3 : 0), ty = 432 + r * 12;
      g.beginPath(); g.arc(tx, ty, 2.7, 0, TAU); g.fillStyle = temp(22 + load * 12, 1, .06); g.fill(); g.strokeStyle = 'rgba(8,12,11,.8)'; g.lineWidth = .9; g.stroke();
    }
    waterRect(g, 871, 520, 184, 32, 40, 1); surface(g, 871, 1055, 520, 40, load > .1);
    if (load > .02) { g.strokeStyle = temp(40, .7, .2); g.lineWidth = 1; g.setLineDash([3, 9]); g.lineDashOffset = -phaseT * 42; g.beginPath(); for (var d = 0; d < 16; d++) { g.moveTo(882 + d * 11, 500 + (d % 3) * 3); g.lineTo(882 + d * 11, 520); } g.stroke(); g.setLineDash([]); }
    g.restore();
    // cooling water
    var cw = load > .001 ? 34 + load * 40 : 0;
    pipeFluid(g, P.cwIn, 8, 8, temp(20, 1, -.05), temp(20, 1, .04)); flow(g, P.cwIn, 8, 8, cw);
    pipeFluid(g, P.cwOut, 8, 8, temp(20 + load * 40, 1, -.05), temp(20 + load * 40, 1, .05)); flow(g, P.cwOut, 8, 8, cw);

    // feed pump
    var fOn = s.feedFlow > 1; g.save(); g.translate(904, 640); if (fOn) g.rotate(-phaseT * 7);
    g.beginPath(); g.arc(0, 0, 11, 0, TAU); g.fillStyle = temp(s.ctrl.breaker ? 180 : 90, fOn ? 1 : .35, -.04); g.fill();
    g.strokeStyle = fOn ? '#eef3ef' : '#7d8883'; g.lineWidth = 2.1; g.lineCap = 'round';
    for (var v = 0; v < 5; v++) { g.rotate(TAU / 5); g.beginPath(); g.moveTo(2, 0); g.quadraticCurveTo(7, 1, 9, 5); g.stroke(); } g.restore();

    grid(g, s);
  }

  function grid(g, s) {
    // isolated-phase bus -> generator breaker -> transformer -> 400 kV line
    var on = s.ctrl.breaker, live = s.rpm > 2985, x = 1155, col = on ? U.tok('ok') : '#66716b';
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = K.line; g.lineWidth = 6; g.beginPath(); g.moveTo(x, 381); g.lineTo(x, 426); g.moveTo(x, 466); g.lineTo(x, 543); g.stroke();
    g.strokeStyle = live ? U.tok('ok') : '#66716b'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 381); g.lineTo(x, 426); g.stroke();
    g.strokeStyle = col; g.beginPath(); g.moveTo(x, 466); g.lineTo(x, 543); g.stroke();
    // breaker
    rr(g, x - 15, 426, 30, 40, 3); g.fillStyle = '#1b211f'; g.fill(); g.strokeStyle = '#8b958f'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = on ? U.tok('ok') : '#c4cdc7'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 430); g.lineTo(x, 437);
    if (on) g.lineTo(x, 455); else { g.moveTo(x, 455); g.lineTo(x - 9, 440); } g.moveTo(x, 455); g.lineTo(x, 462); g.stroke();
    // line leaving the transformer
    g.strokeStyle = col; g.lineWidth = 2.4; g.beginPath(); g.moveTo(1155, 622); g.lineTo(1155, 711); g.stroke();
    if (on) { g.save(); g.setLineDash([2, 13]); g.lineDashOffset = -phaseT * 60; g.strokeStyle = '#f4fff8'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 381); g.lineTo(x, 426); g.moveTo(x, 466); g.lineTo(x, 543); g.moveTo(1155, 622); g.lineTo(1155, 711); g.stroke(); g.restore(); }
  }

  function valves(g, s) {
    // actuator heads: filled when open, hollow when shut
    function act(x, y, vert, open, warn) {
      var dx = vert ? 15 : 0, dy = vert ? 0 : -13;
      g.beginPath(); g.arc(x + dx, y + dy, 5, 0, TAU); g.fillStyle = open ? (warn || '#eef3ef') : '#1b211f'; g.fill();
      g.strokeStyle = open && warn ? warn : '#aab4ae'; g.lineWidth = 1.4; g.stroke();
    }
    act(754, 440, true, s.feedFlow > 1); act(786, 214, true, s.qDump > 1);
    act(828, 150, true, s.ctrl.turbLatched);
    act(330, 92, false, s.ctrl.spray > 0 && s.filled); act(516, 104, false, s.porvOpen, U.tok('bad'));
    // steam generator safety valve lifting through the roof
    if (s.qSafety > 1) {
      var a = clamp(s.qSafety / 400, .3, 1);
      for (var i = 0; i < 14; i++) { var k = (phaseT * .9 + i / 14) % 1; g.fillStyle = 'rgba(226,236,236,' + a * .5 * (1 - k) + ')'; g.beginPath(); g.arc(754 + Math.sin(i * 2.1 + phaseT * 2) * (3 + k * 12), 62 - k * 58, 3 + k * 11, 0, TAU); g.fill(); }
    }
  }

  function safetyStack(g) {
    vcyl(g, 749, 56, 10, 16, STEEL, 1);
    g.fillStyle = '#c4cdc7'; g.beginPath(); g.moveTo(746, 56); g.lineTo(762, 56); g.lineTo(759, 50); g.lineTo(749, 50); g.closePath(); g.fill(); g.strokeStyle = K.line; g.lineWidth = .9; g.stroke();
  }

  /* ================================================================
     READOUTS
     ================================================================ */
  var sc = 1;                                       // css px per world unit, for text sizing
  function px(base, lo, hi) { return clamp(base * sc, lo, hi) / sc; }
  function text(x, y, str, o) {
    o = o || {};
    ctx.font = U.font(o.size || px(13.5, 9.5, 14), o.bold);
    ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic';
    if (o.halo !== false) { ctx.lineWidth = 3.5 / Math.min(1, sc); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(14,18,17,.82)'; ctx.strokeText(str, x, y); }
    ctx.fillStyle = o.color || ink(2); ctx.fillText(str, x, y);
    return ctx.measureText(str).width;
  }
  // value + unit, baseline-aligned; severity colours the plate, never just the text
  function value(x, y, val, unit, o) {
    o = o || {};
    var vs = o.size || px(17, 11.5, 19), us = vs * .68, align = o.align || 'left';
    ctx.font = U.font(vs, true); var wv = ctx.measureText(val).width;
    ctx.font = U.font(us); var wu = unit ? ctx.measureText(unit).width + vs * .28 : 0;
    var w = wv + wu, x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
    if (o.sev) {
      rr(ctx, x0 - vs * .32, y - vs * .98, w + vs * .64, vs * 1.3, vs * .18);
      ctx.fillStyle = U.tok(o.sev === 2 ? 'bad-fill' : 'warn'); ctx.fill();
    }
    var c = o.sev ? (o.sev === 2 ? '#fff' : '#231600') : ink(1);
    text(x0, y, val, { size: vs, bold: true, color: c, halo: !o.sev });
    if (unit) text(x0 + wv + vs * .28, y, unit, { size: us, color: o.sev ? c : ink(3), halo: !o.sev });
    return w;
  }
  function name(x, y, str, align) { text(x, y, str, { color: ink(2), align: align || 'left' }); }

  function scale(x, y0, y1, side, marks) {
    // level scale beside a vessel
    ctx.strokeStyle = ink(3); ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(x, y0); ctx.lineTo(x, y1);
    for (var i = 0; i <= 10; i++) { var y = lerp(y0, y1, i / 10); ctx.moveTo(x, y); ctx.lineTo(x + side * (i % 5 ? 3 : 6), y); }
    ctx.stroke();
    if (marks) { ctx.fillStyle = U.tok('ok'); ctx.fillRect(x - side * 3.4 - (side > 0 ? 0 : 0), lerp(y0, y1, marks[1] / 100), side * 2.2, lerp(y0, y1, marks[0] / 100) - lerp(y0, y1, marks[1] / 100)); }
  }

  // source-range style notation for very small powers
  function sci(v) { return v < 1000 ? v.toFixed(v < 10 ? 1 : 0) : v.toExponential(1).replace('e+', 'E'); }

  function labels(s, hd) {
    var al = s.alarms || {}, big = sc > .62;
    var nm = px(15, 11, 15), vs = px(18.5, 12, 20), lh = vs * (big ? 1.27 : 1.2), small = px(16, 12, 17);

    // reactor coolant pumps: one lamp per loop
    name(RC.x, 188, big ? 'Coolant pumps' : 'Pumps', 'center');
    for (var i = 0; i < 4; i++) {
      var on = s.ctrl.rcp[i], lx = RC.x - 43 + i * 22;
      rr(ctx, lx, 197, 19, 19, 3); ctx.fillStyle = on ? U.tok('ok') : '#161c1a'; ctx.fill();
      ctx.strokeStyle = on ? U.tok('ok') : ink(3); ctx.lineWidth = 1.1; ctx.stroke();
      ctx.font = U.font(12.5, true); ctx.textAlign = 'center'; ctx.fillStyle = on ? '#06140c' : ink(3); ctx.fillText(String(i + 1), lx + 9.5, 211);
    }

    // legs
    if (s.filled) {
      if (big) { name(135, NOZ + 38, 'Cold leg'); name(404, NOZ - 40, 'Hot leg'); }
      value(big ? 135 : 144, NOZ + (big ? 57 : 38), s.tCold().toFixed(0) + (big ? '' : '°'), big ? '°C' : '', { size: small });
      value(404, NOZ - 20, s.tHot().toFixed(0) + (big ? '' : '°'), big ? '°C' : '', { size: small, sev: al.HI_TAVG ? 2 : 0 });
    }

    // reactor
    var rx = 424, ry = 522, pw = s.powerPct();
    name(rx, ry, 'Reactor');
    if (pw >= .1) value(rx, ry + lh, pw.toFixed(1), big ? '% power' : '%', { sev: pw > 103 ? 2 : pw > 100.5 ? 1 : 0 });
    else value(rx, ry + lh, sci(s.Pn * 1e9), 'cps');
    value(rx, ry + lh * 2, s.Tavg.toFixed(1) + (sc < .5 ? '°' : ''), big ? '°C avg' : sc < .5 ? '' : '°C', { sev: al.HI_TAVG ? 2 : 0 });

    // rods, or loading progress while the vessel is open
    if (hd.on) {
      var bx = big ? 218 : 208, br = big ? 396 : 414;
      ctx.font = U.font(nm); var room = br - bx - 18 - ctx.measureText(big ? 'Shutdown banks' : 'Shutdown').width;
      var bk = Math.min(1, (br - bx - 10) / (br - bx - 10 - room + measure('100', '%', small)));     // tiny canvas: shrink to fit
      [['cbPos', big ? 'Control bank' : 'Control', 'rod-cb'], ['sdPos', big ? 'Shutdown banks' : 'Shutdown', 'rod-sd']].forEach(function (r, i) {
        var y = 214 + i * (nm * 1.45);
        ctx.fillStyle = U.tok(r[2]); ctx.fillRect(bx, y - nm * .78, 4, nm * .92);
        text(bx + 10, y, r[1], { size: nm * bk });
        value(br, y, s[r[0]].toFixed(0), '%', { size: small * bk, align: 'right' });
      });
    } else if (!hd.lifting) {
      name(RV.x, 186, s.coreLoaded >= 100 ? 'Core loaded, head off' : s._loading ? 'Loading fuel ' + s.coreLoaded.toFixed(0) + ' %' : 'Vessel open, no fuel', 'center');
    }

    // pressurizer: header above the vessel, level scale beside it
    scale(PZ.x - PZ.ro - 6, PZ.bot - 6, PZ.top + 6, -1, [40, 70]);
    var pBad = s.P > 160 || al.PT_HI || al.PT_LO, pv = [[s.P.toFixed(1), 'bar', pBad]];
    if (s.filled) pv.push([s.przLevel.toFixed(0), big ? '% level' : '%', al.PRZ_HI_L || al.PRZ_LO_L]);
    var ws = pv.map(function (q) { return measure(q[0], q[1], vs); }), gap = vs * (big ? 1.1 : .6);
    var x0 = PZ.x - (ws.reduce(function (a, b) { return a + b; }, 0) + gap * (pv.length - 1)) / 2;
    if (big) name(PZ.x, 78 - vs * 1.28, 'Pressurizer', 'center');
    else {                                    // no height under the dome for two lines
      ctx.font = U.font(nm); var tag = ctx.measureText('PRZ').width + nm * .5;
      x0 -= tag / 2; name(x0, 79, 'PRZ'); x0 += tag;
    }
    pv.forEach(function (q, i) { value(x0, 78, q[0], q[1], { sev: q[2] ? 2 : 0 }); x0 += ws[i] + gap; });

    // steam generator
    scale(SG.x - SG.ru - 5, sgY(0), sgY(100), -1, [40, 60]);
    var gx = big ? 556 : 549, lv = s.sgLevel;
    name(gx, ry, big ? 'Steam gen.' : 'SG');
    value(gx, ry + lh, s.Psg.toFixed(1), 'bar', { sev: al.SG_SAFETY ? 2 : 0 });
    value(gx, ry + lh * 2, lv.toFixed(0), big ? '% level' : '%', { sev: lv < 30 || lv > 75 ? 2 : lv < 40 || lv > 65 ? 1 : 0 });

    // chemical and volume control (off-page connection)
    cvcsBox(s);

    // secondary side
    name(846, 84, big ? 'Main steam' : 'Steam'); value(846, 84 + lh, String(Math.round(s.steamFlow)), 'kg/s');
    name(932, 668 + nm * .2, 'Feedwater'); value(932, 668 + nm * .2 + lh, String(Math.round(s.feedFlow)), 'kg/s');
    name(801, big ? 404 : 401, 'Dump'); value(801, (big ? 404 : 401) + nm * (big ? 1.4 : 1.25), s.ctrl.dump.toFixed(0), '%', { size: small });
    name(944, 580, 'Condenser', 'right');
    // unit output
    var ox = 1184, os = px(35, 19, 40);
    name(ox, 84, big ? 'Generator output' : 'Generator', 'right');
    value(ox, 84 + os * 1.05, String(Math.round(s.mwe)), 'MWe', { size: os, align: 'right' });
    value(ox, 84 + os * 1.05 + lh * 1.05, String(Math.round(s.rpm)), 'rpm', { size: small, align: 'right' });
    var bkx = big ? 1144 : 1135;
    name(bkx, 400, 'Breaker', 'right');
    text(bkx, 400 + nm * 1.3, s.ctrl.breaker ? 'closed' : 'open', { align: 'right', size: nm, bold: true, color: ink(1) });

    // names engraved in the base slab
    [[375, 'Reactor building'], [880, 'Turbine hall'], [1090, 'Cooling'], [1162, '400 kV']].forEach(function (q) {
      text(q[0], 730, q[1], { align: 'center', size: Math.min(nm, 17) * .94, color: ink(2), halo: false });
    });
    if (big) text(488, 611, 'Relief tank', { align: 'right', size: nm * .94, color: ink(3) });
    if (s.qSafety > 1) value(770, 40, 'Safety valves open', '', { size: vs * .85, sev: 2 });
    if (s.porvOpen) value(552, 330, 'Open', '', { size: vs * .8, sev: 2 });
    legend(nm, big);
  }
  function measure(val, unit, vs) {
    ctx.font = U.font(vs, true); var w = ctx.measureText(val).width;
    ctx.font = U.font(vs * .68); return w + (unit ? ctx.measureText(unit).width + vs * .28 : 0);
  }

  function cvcsBox(s) {
    var big = sc > .62, x = big ? 136 : 128, y = 560, w = big ? 94 : 105, h = 70, ct = s.ctrl, f = px(14.5, 10.5, 15);
    rr(ctx, x, y, w, h, 4); ctx.fillStyle = '#171d1b'; ctx.fill(); ctx.strokeStyle = 'rgba(190,203,195,.42)'; ctx.lineWidth = 1; ctx.stroke();
    text(x + w / 2, y + 18, 'CVCS', { align: 'center', halo: false, size: Math.min(f, 18) });
    var b = String(Math.round(s.boron)), bs = Math.min(px(16, 11, 16), 23);
    value(x + (w - measure(b, 'ppm', bs)) / 2, y + 40, b, 'ppm', { size: bs });
    text(x + w / 2, y + 60, ct.cvcs === 'dilute' ? 'Diluting' : ct.cvcs === 'borate' ? 'Borating' : 'Normal', { align: 'center', halo: false, size: Math.min(f, 18), color: ct.cvcs === 'normal' ? ink(2) : ink(1) });
  }

  function legend(nm, big) {
    // fluid temperature scale
    var x = 424, y = 650, w = 204, h = 6, f = nm * .86;
    text(x, y - 7, big ? 'Water temperature, °C' : 'Water, °C', { size: f, color: ink(3) });
    for (var i = 0; i < w; i += 2) { ctx.fillStyle = temp(20 + 325 * i / w, 1, .02); ctx.fillRect(x + i, y, 2.4, h); }
    (big ? [20, 120, 220, 345] : [20, 180, 345]).forEach(function (t) {
      text(clamp(x + w * (t - 20) / 325, x + f * .6, x + w - f * .9), y + h + f * 1.05, String(t), { align: 'center', size: f, color: ink(3) });
    });
  }

  /* ================================================================
     FRAME
     ================================================================ */
  function layer(fn, s0, ox, oy) {
    var c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    var g = c.getContext('2d'); g.setTransform(s0, 0, 0, s0, ox, oy); fn(g); return c;
  }

  this.setView = function (n) { camTo = VIEWS[n]; if (layoutCb) layoutCb(); };
  // called whenever equipment moves on screen, now included
  this.onLayout = function (cb) { layoutCb = cb; cb(); };

  // world rectangle -> CSS pixels inside the canvas, for the equipment hot spots
  this.toCss = function (x, y, w, h) {
    var f = place(camTo);
    return { x: (x - f.x) * f.k, y: (y - f.y) * f.k, w: w * f.k, h: h * f.k };
  };
  // scale and world origin that bring camera rectangle c into the canvas; spare
  // room shows neighbouring equipment, never the void beyond the drawing
  function place(c) {
    var k = box.w ? Math.min(box.w / c[2], box.h / c[3]) : 1, vw = box.w / k, vh = box.h / k;
    return { k: k, x: vw < W ? clamp(c[0] + (c[2] - vw) / 2, 0, W - vw) : (W - vw) / 2, y: vh < H ? clamp(c[1] + (c[3] - vh) / 2, 0, H - vh) : (H - vh) / 2 };
  }

  // dt drives fluids and rotors (0 while paused), dtUi the camera and the vessel head
  this.draw = function (s, dt, dtUi) {
    if (!box.on) return;
    stepT = U.calm() ? 0 : dt; phaseT += stepT;
    // ease the camera towards the selected view
    var moving = false;
    for (var i = 0; i < 4; i++) {
      var d = camTo[i] - cam[i];
      if (Math.abs(d) > .4) { cam[i] += U.calm() ? d : d * .2; moving = true; } else cam[i] = camTo[i];
    }
    var f = place(cam); sc = f.k;
    var k = sc * box.dpr, ox = -f.x * k, oy = -f.y * k;
    upperIn = s.headOn;
    var key = [canvas.width, canvas.height, k.toFixed(4), ox.toFixed(1), oy.toFixed(1), upperIn].join();
    if (moving) { back = front = null; layersKey = ''; }
    else if (key !== layersKey) { back = layer(paintBack, k, ox, oy); front = layer(paintFront, k, ox, oy); layersKey = key; }

    function world() { ctx.setTransform(k, 0, 0, k, ox, oy); }
    function put(l, fn) { if (l) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(l, 0, 0); world(); } else { world(); fn(ctx); } }

    put(back, paintBack);
    var hd = headAssembly(s, dtUi === undefined ? dt : dtUi);
    pipes(ctx, s); pumpFluid(ctx, s); vessel(ctx, s); pressurizer(ctx, s); steamGen(ctx, s);
    put(front, paintFront);
    if (hd.on || hd.lifting) {
      ctx.save(); if (hd.lifting) { ctx.translate(0, hd.dy); ctx.globalAlpha = hd.a; }
      closureHead(ctx); headCavity(ctx); ctx.fillStyle = K.cav; ctx.fill();
      if (hd.on && s.filled) { ctx.save(); headCavity(ctx); ctx.clip(); ctx.fillStyle = temp(s.tHot(), 1, -.03); ctx.fillRect(RV.x - 70, 340, 140, 70); ctx.restore(); }
      studs(ctx); ctx.restore();
    }
    rods(ctx, s, hd.on);
    refuelling(ctx, s, hd);
    heaters(ctx, s); turbine(ctx, s); valves(ctx, s); safetyStack(ctx);
    labels(s, hd);
  };
};
