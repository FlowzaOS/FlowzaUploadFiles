// Flowza – einfacher Datei-Server (ohne npm-Pakete)
// Start: node server.js   →   http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');

const PORT = process.env.PORT || 3000;
const MAX_BYTES = (Number(process.env.MAX_GB) || 5) * 1024 ** 3; // Standard: 5 GB pro Datei
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads'); // z. B. /data auf Render mit Disk
const KEEP_DAYS = Number(process.env.KEEP_DAYS) || 30; // Ordner älter als X Tage werden gelöscht (0 = nie)
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ID_RE = /^[A-Za-z0-9]{8}$/;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newId() {
  const bytes = crypto.randomBytes(8);
  return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join('');
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtSize(b) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return b.toFixed(i ? 1 : 0) + ' ' + u[i];
}
function safeName(dir, raw) {
  let name = path.basename(raw).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150) || 'file';
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let n = name, i = 1;
  while (fs.existsSync(path.join(dir, n))) n = `${base}_${i++}${ext}`;
  return n;
}

function downloadPage(id, files, de) {
  const t = de
    ? { title: 'Dateien', empty: 'Dieser Ordner ist leer oder existiert nicht mehr.', dl: 'Herunterladen' }
    : { title: 'Files', empty: 'This folder is empty or no longer exists.', dl: 'Download' };
  const rows = files.map(f =>
    `<li><span class="n">${esc(f.name)}</span><span class="s">${fmtSize(f.size)}</span><a class="b" href="/f/${id}/${encodeURIComponent(f.name)}">${t.dl}</a></li>`
  ).join('');
  return `<!DOCTYPE html><html lang="${de ? 'de' : 'en'}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Flowza – ${t.title}</title>
<style>
body{margin:0;min-height:100vh;background:radial-gradient(60vmax 40vmax at 10% -10%,#ff3fb455,transparent),radial-gradient(50vmax 36vmax at 100% 10%,#8a4dff55,transparent),#0e0615;color:#f6ecfb;font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;display:flex;justify-content:center;padding:48px 16px}
main{width:100%;max-width:640px}
a.home{color:#b49ac6;text-decoration:none;font-weight:600}
h1{font-size:1.6rem;margin:14px 0 20px;letter-spacing:-.02em}
ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
li{display:flex;align-items:center;gap:14px;background:rgba(30,14,44,.7);border:1px solid rgba(255,120,220,.18);border-radius:14px;padding:12px 16px}
.n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.s{color:#b49ac6;font-size:.9rem;white-space:nowrap}
.b{background:linear-gradient(135deg,#ff3fb4,#8a4dff);color:#fff;text-decoration:none;font-weight:600;padding:8px 16px;border-radius:10px;white-space:nowrap}
p.e{color:#b49ac6}
</style></head><body><main>
<a class="home" href="/">Flowza</a><h1>${t.title}</h1>
${files.length ? `<ul>${rows}</ul>` : `<p class="e">${t.empty}</p>`}
</main></body></html>`;
}

function listFiles(id) {
  const dir = path.join(UPLOAD_DIR, id);
  try {
    return fs.readdirSync(dir).map(name => ({ name, size: fs.statSync(path.join(dir, name)).size }));
  } catch { return []; }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);

  // Startseite
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
  }

  // Neuen Ordner anlegen
  if (req.method === 'POST' && url.pathname === '/api/folder') {
    const id = newId();
    fs.mkdirSync(path.join(UPLOAD_DIR, id));
    console.log(`[folder] neu: ${id}`);
    return json(res, 200, { id });
  }

  // Datei hochladen: POST /api/upload/<ordner>, Dateiname im Header X-Filename
  if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'upload' && parts[2]) {
    const id = parts[2];
    const dir = path.join(UPLOAD_DIR, id);
    if (!ID_RE.test(id) || !fs.existsSync(dir)) return json(res, 404, { error: 'folder not found' });
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > MAX_BYTES) return json(res, 413, { error: 'file too large' });

    let raw = 'file';
    try { raw = decodeURIComponent(req.headers['x-filename'] || 'file'); } catch {}
    const name = safeName(dir, raw);
    const target = path.join(dir, name);
    let size = 0, aborted = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BYTES && !aborted) { aborted = true; req.destroy(); fs.unlink(target, () => {}); }
    });
    pipeline(req, fs.createWriteStream(target), err => {
      if (err || aborted) { fs.unlink(target, () => {}); if (!res.headersSent) json(res, 500, { error: 'upload failed' }); return; }
      console.log(`[upload] ${id}/${name} (${fmtSize(size)}) gespeichert`);
      json(res, 200, { name, size });
    });
    return;
  }

  // Download-Seite: /d/<ordner>
  if (req.method === 'GET' && parts[0] === 'd' && parts[1]) {
    const id = parts[1];
    const files = ID_RE.test(id) ? listFiles(id) : [];
    if (!files.length) console.log(`[download] Ordner ${id} leer oder nicht vorhanden`);
    const de = (req.headers['accept-language'] || '').toLowerCase().startsWith('de');
    res.writeHead(files.length ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(downloadPage(id, files, de));
  }

  // Datei laden: /f/<ordner>/<name>
  if (req.method === 'GET' && parts[0] === 'f' && parts[1] && parts[2]) {
    const id = parts[1];
    let name = '';
    try { name = decodeURIComponent(parts[2]); } catch {}
    const known = ID_RE.test(id) ? listFiles(id).find(f => f.name === name) : null;
    if (!known) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': known.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
    return fs.createReadStream(path.join(UPLOAD_DIR, id, name)).pipe(res);
  }

  res.writeHead(404); res.end('Not found');
});

// Alte Ordner automatisch aufräumen (stündlich)
function cleanup() {
  if (!KEEP_DAYS) return;
  const limit = Date.now() - KEEP_DAYS * 86400000;
  for (const id of fs.readdirSync(UPLOAD_DIR)) {
    if (!ID_RE.test(id)) continue;
    const dir = path.join(UPLOAD_DIR, id);
    try { if (fs.statSync(dir).mtimeMs < limit) fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}
cleanup();
setInterval(cleanup, 3600 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => {
  let n = 0;
  try { n = fs.readdirSync(UPLOAD_DIR).length; } catch {}
  console.log(`Flowza läuft auf Port ${PORT} · Speicher: ${UPLOAD_DIR} · vorhandene Ordner: ${n}`);
});
