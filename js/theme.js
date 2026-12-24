/* Shared visual foundation for everything drawn on a canvas: design tokens
 * (read from the CSS custom properties, so style.css is the single source of
 * truth), the fluid-temperature colour ramp, HiDPI canvas sizing and a few
 * drawing helpers. Presentation only: nothing here touches the plant model. */
var PWR = (typeof window !== 'undefined') ? (window.PWR = window.PWR || {}) : {};

PWR.ui = (function () {
  var css = null, cache = {};

  function tok(name, fallback) {
    if (cache[name]) return cache[name];
    css = css || getComputedStyle(document.documentElement);
    var v = css.getPropertyValue('--' + name).trim();
    return (cache[name] = v || fallback || '#f0f');
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, x) { return a + (b - a) * x; }

  /* ---------------- fluid temperature ramp ----------------
   * Interpolated in OKLCH so equal temperature steps look equally different.
   * Hue only ever travels blue -> violet -> red -> amber and lightness rises
   * all the way, so the ramp never passes through green (which reads as a
   * status) and still orders correctly in greyscale or with colour blindness.
   * Resolution is concentrated at 250-345 C, where hot leg, cold leg and
   * pressurizer have to be told apart at power.
   *              T C    L     C     H                                       */
  var RAMP = [
    [20,  0.440, 0.095, 250],
    [90,  0.505, 0.110, 253],
    [170, 0.545, 0.125, 282],
    [240, 0.560, 0.145, 334],
    [286, 0.585, 0.175, 378],
    [319, 0.675, 0.180, 404],
    [345, 0.770, 0.155, 428],
    [370, 0.840, 0.140, 442]
  ];
  function gamma(u) { return u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055; }
  function oklch(L, C, Hdeg) {
    var h = Hdeg * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h);
    var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    var s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ].map(function (u) { return Math.round(255 * clamp(gamma(Math.max(0, u)), 0, 1)); });
  }
  var tCache = {};
  // colour of water at T (C); dL lightens (+) or darkens (-), a is opacity
  function temp(T, a, dL) {
    var t = Math.round(clamp(T, 20, 370)), d = Math.round((dL || 0) * 50) / 50;
    var key = t + '|' + d, rgb = tCache[key];
    if (!rgb) {
      var i = 1; while (i < RAMP.length - 1 && t > RAMP[i][0]) i++;
      var p = RAMP[i - 1], q = RAMP[i], x = (t - p[0]) / (q[0] - p[0]);
      rgb = tCache[key] = oklch(clamp(lerp(p[1], q[1], x) + d, 0.08, 0.97),
        lerp(p[2], q[2], x) * (d > 0.15 ? 0.7 : 1), lerp(p[3], q[3], x)).join(',');
    }
    return a === undefined || a === 1 ? 'rgb(' + rgb + ')' : 'rgba(' + rgb + ',' + a + ')';
  }

  /* ---------------- canvas helpers ---------------- */
  // Keeps a canvas' backing store matched to its CSS box at device resolution.
  // Uses ResizeObserver so drawing never has to force a layout.
  function fit(canvas, maxDpr, onResize) {
    var st = { w: 0, h: 0, dpr: 1, on: false };   // on: currently displayed
    function measure() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      var dpr = Math.min(maxDpr || 2, window.devicePixelRatio || 1);
      st.on = !!(w && h);
      if (!st.on || (w === st.w && h === st.h && dpr === st.dpr)) return;
      st.w = w; st.h = h; st.dpr = dpr;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      if (onResize) onResize(st);
    }
    if (window.ResizeObserver) new ResizeObserver(measure).observe(canvas);
    window.addEventListener('resize', measure);
    measure();
    return st;
  }

  function font(px, bold) {
    return (bold ? '700 ' : '400 ') + px + 'px ' + tok('font', 'B612, sans-serif');
  }

  // rounded rectangle path
  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // fixed-point number with a true minus sign, and never "-0.00"
  function num(v, dec) {
    var t = v.toFixed(dec || 0);
    return t.charAt(0) !== '-' ? t : +t === 0 ? t.slice(1) : '−' + t.slice(1);
  }

  var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  return {
    tok: tok, clamp: clamp, lerp: lerp, temp: temp, fit: fit, font: font, rr: rr, num: num,
    calm: function () { return reduced.matches; }
  };
})();
