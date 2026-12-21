const b2 = require('../../../lib/b2');
const { ID_RE } = require('../../../lib/util');

// Note: this proxies the file through the function, so it's bound by Vercel's
// function execution time limit (Hobby: 10s, Pro: up to 300s/900s depending on
// config) — fine for normal files, but very large downloads can time out. If
// that happens in practice, switch to B2's native "friendly URL" / signed
// download links and redirect instead of streaming through here.
module.exports = async (req, res) => {
  const id = req.query.id;
  let name = '';
  try { name = decodeURIComponent(req.query.name); } catch {}
  if (!ID_RE.test(id)) { res.writeHead(404); return res.end('Not found'); }

  try {
    const files = await b2.listFiles(id);
    const known = files.find(f => f.name === name);
    if (!known) { res.writeHead(404); return res.end('Not found'); }
    await b2.downloadToResponse(`${id}/${name}`, res);
  } catch (err) {
    console.error('[download] Fehler:', err.message);
    if (!res.headersSent) { res.writeHead(500); res.end('Internal error'); }
  }
};
