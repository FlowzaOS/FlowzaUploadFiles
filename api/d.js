// Download-Seite: /d/<ordner>  (per vercel.json auf /api/d?id=<ordner> umgeleitet)
const b2 = require('./_b2');
const { ID_RE, esc, fmtSize, getQuery } = require('./_util');

function downloadPage(id, files, de) {
  const t = de
    ? { title: 'Dateien', empty: 'Dieser Ordner ist leer oder existiert nicht mehr.', dl: 'Herunterladen' }
    : { title: 'Files', empty: 'This folder is empty or no longer exists.', dl: 'Download' };
  const rows = files.map(f =>
    `<li><span class="n">${esc(f.name)}</span><span class="s">${fmtSize(f.size)}</span><a class="b" href="/api/f?id=${id}&amp;name=${encodeURIComponent(f.name)}">${t.dl}</a></li>`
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

module.exports = async (req, res) => {
  try {
    const id = String(getQuery(req).id || '');
    const files = ID_RE.test(id) ? await b2.listFiles(id) : [];
    const de = (req.headers['accept-language'] || '').toLowerCase().startsWith('de');
    res.statusCode = files.length ? 200 : 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(downloadPage(id, files, de));
  } catch (err) {
    console.error('[d] Fehler:', err.message);
    res.statusCode = 500; res.end('Speicher nicht erreichbar. Details unter /api/status');
  }
};
