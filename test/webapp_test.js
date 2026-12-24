/* The offline copy must hold exactly the files the page loads, at the same version. */
var fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
var FILES = new Function('self', read('sw.js') + '; return FILES;')({ addEventListener: function () {} });
var man = JSON.parse(read('manifest.webmanifest')), bad = [];
var used = [];
read('index.html').replace(/(?:src|href)="((?:js|css|assets)\/[^"]+|manifest[^"]+)"/g, function (_, f) { used.push(f); });
read('css/style.css').replace(/url\(\.\.\/([^)]+)\)/g, function (_, f) { used.push(f); });
used.forEach(function (f) { if (FILES.indexOf(f) < 0) bad.push('not available offline: ' + f); });
FILES.concat(man.icons.map(function (i) { return i.src; })).forEach(function (f) {
  if (f !== './' && !fs.existsSync(path.join(root, f.split('?')[0]))) bad.push('missing file: ' + f);
  if (/\?v=/.test(f) && used.indexOf(f) < 0) bad.push('stored but not used by the page: ' + f);
});
console.log(bad.length ? bad.join('\n') + '\nWEB APP CHECK FAILED' : used.length + ' files, all available offline\nWEB APP CHECK PASSED');
process.exit(bad.length ? 1 : 0);
