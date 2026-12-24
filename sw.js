/* Offline support. Each release is stored whole, so an offline start never
 * mixes files of two versions. When you change any file, raise VERSION here and
 * the ?v= numbers in index.html together (test/webapp_test.js checks them). */
var VERSION = 7;
var PREFIX = 'pwr-simulator-', CACHE = PREFIX + VERSION;
var FILES = ['./', 'manifest.webmanifest',
  'assets/fonts/b612-400.woff2', 'assets/fonts/b612-700.woff2',
  'assets/fonts/b612-sym-400.woff2', 'assets/fonts/b612-sym-700.woff2',
  'assets/img/icon-192.png'
].concat(['css/style.css', 'assets/img/icon.svg', 'assets/img/icon-180.png',
  'js/water.js', 'js/simulation.js', 'js/phases.js', 'js/autopilot.js', 'js/theme.js',
  'js/ptdiagram.js', 'js/diagram.js', 'js/instruments.js', 'js/panels.js', 'js/main.js'
].map(function (f) { return f + '?v=' + VERSION; }));

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  // other sites on the same github.io address have caches too: touch only ours
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || r.url.indexOf(self.registration.scope) !== 0) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    // the page: newest when online, the stored release when not
    if (r.mode === 'navigate') {
      return fetch(r).catch(function () { return c.match('./').then(function (hit) { return hit || Response.error(); }); });
    }
    return c.match(r).then(function (hit) { return hit || fetch(r); });
  }));
});
