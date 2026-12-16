// Flowza – Datei-Server mit Backblaze B2 Backend (ohne npm-Pakete)
// Start: node server.js   →   http://localhost:3000
// Benötigt: B2_KEY_ID, B2_APP_KEY, B2_BUCKET_ID, B2_BUCKET_NAME als Umgebungsvariablen
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const b2 = require('./b2');

const PORT = process.env.PORT || 3000;
const MAX_BYTES = (Number(process.env.MAX_GB) || 5) * 1024 ** 3; // Standard: 5 GB pro Datei
const KEEP_DAYS = Number(process.env.KEEP_DAYS) || 30; // Ordner älter als X Tage werden gelöscht (0 = nie)
const META_FILE = path.join(__dirname, 'folders.json');
const TMP_DIR = path.join(os.tmpdir(), 'flowza-uploads');
fs.mkdirSync(TMP_DIR, { recursive: true });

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
function safeName(raw) {
  return path.basename(raw).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150) || 'file';
}

// --- Ordner-Metadaten (Erstellzeit) lokal tracken, da B2 keine Ordner kennt ---
function loadMeta() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; }
}
function saveMeta(meta) {
  fs.writeFileSync(META_FILE, JSON.stringify(meta));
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);

  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    }

    // Neuen Ordner anlegen (nur Metadaten, B2 braucht keinen echten Ordner)
    if (req.method === 'POST' && url.pathname === '/api/folder') {
      const id = newId();
      const meta = loadMeta();
      meta[id] = Date.now();
      saveMeta(meta);
      console.log(`[folder] neu: ${id}`);
      return json(res, 200, { id });
    }

    // Upload: POST /api/upload/<ordner>, Dateiname im Header X-Filename
    if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'upload' && parts[2]) {
      const id = parts[2];
      const meta = loadMeta();
      if (!ID_RE.test(id) || !(id in meta)) return json(res, 404, { error: 'folder not found' });

      const declared = Number(req.headers['content-length'] || 0);
      if (declared > MAX_BYTES) return json(res, 413, { error: 'file too large' });

      let raw = 'file';
      try { raw = decodeURIComponent(req.headers['x-filename'] || 'file'); } catch {}
      const name = safeName(raw);
      const tmpPath = path.join(TMP_DIR, crypto.randomBytes(16).toString('hex'));

      let size = 0, aborted = false;
      const ws = fs.createWriteStream(tmpPath);
      req.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES && !aborted) { aborted = true; req.destroy(); ws.destroy(); fs.unlink(tmpPath, () => {}); }
      });
      req.pipe(ws);
      ws.on('finish', async () => {
        if (aborted) return;
        try {
          await b2.uploadFile(`${id}/${name}`, tmpPath);
          fs.unlink(tmpPath, () => {});
          console.log(`[upload] ${id}/${name} (${fmtSize(size)}) → B2`);
          json(res, 200, { name, size });
        } catch (err) {
          fs.unlink(tmpPath, () => {});
          console.error('[upload] B2 Fehler:', err.message);
          if (!res.headersSent) json(res, 500, { error: 'upload failed' });
        }
      });
      ws.on('error', () => { fs.unlink(tmpPath, () => {}); if (!res.headersSent) json(res, 500, { error: 'upload failed' }); });
      return;
    }

    // Download-Seite: /d/<ordner>
    if (req.method === 'GET' && parts[0] === 'd' && parts[1]) {
      const id = parts[1];
      const meta = loadMeta();
      const exists = ID_RE.test(id) && (id in meta);
      const files = exists ? await b2.listFiles(id) : [];
      if (!files.length) console.log(`[download] Ordner ${id} leer oder nicht vorhanden`);
      const de = (req.headers['accept-language'] || '').toLowerCase().startsWith('de');
      res.writeHead(exists ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(downloadPage(id, files, de));
    }

    // Datei laden: /f/<ordner>/<name>
    if (req.method === 'GET' && parts[0] === 'f' && parts[1] && parts[2]) {
      const id = parts[1];
      let name = '';
      try { name = decodeURIComponent(parts[2]); } catch {}
      if (!ID_RE.test(id)) { res.writeHead(404); return res.end('Not found'); }
      const files = await b2.listFiles(id);
      const known = files.find(f => f.name === name);
      if (!known) { res.writeHead(404); return res.end('Not found'); }
      await b2.downloadToResponse(`${id}/${name}`, res);
      return;
    }

    res.writeHead(404); res.end('Not found');
  } catch (err) {
    console.error('[server] Fehler:', err.message);
    if (!res.headersSent) { res.writeHead(500); res.end('Internal error'); }
  }
});

// Alte Ordner automatisch aufräumen (stündlich) — löscht Dateien in B2 + Metadaten-Eintrag
async function cleanup() {
  if (!KEEP_DAYS) return;
  const limit = Date.now() - KEEP_DAYS * 86400000;
  const meta = loadMeta();
  for (const id of Object.keys(meta)) {
    if (meta[id] >= limit) continue;
    try {
      const files = await b2.listFiles(id);
      for (const f of files) await b2.deleteFile(`${id}/${f.name}`);
      delete meta[id];
      console.log(`[cleanup] Ordner ${id} gelöscht (${files.length} Dateien)`);
    } catch (err) {
      console.error(`[cleanup] Fehler bei ${id}:`, err.message);
    }
  }
  saveMeta(meta);
}
cleanup();
setInterval(cleanup, 3600 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => {
  const meta = loadMeta();
  console.log(`Flowza läuft auf Port ${PORT} · Backend: Backblaze B2 (${process.env.B2_BUCKET_NAME}) · Ordner: ${Object.keys(meta).length}`);
});
