// Datei laden: /f/<ordner>/<name>  (per vercel.json auf /api/f?id=..&name=.. umgeleitet)
// Leitet auf einen kurzlebigen, signierten B2-Link weiter – die Datei läuft nicht durch Vercel.
const b2 = require('./_b2');
const { ID_RE, getQuery } = require('./_util');

module.exports = async (req, res) => {
  const q = getQuery(req);
  const id = String(q.id || ''), name = String(q.name || '');
  if (!ID_RE.test(id) || !name) { res.statusCode = 404; return res.end('Not found'); }
  try {
    const files = await b2.listFiles(id);
    if (!files.some(f => f.name === name)) { res.statusCode = 404; return res.end('Not found'); }
    const key = `${id}/${name}`;
    try {
      const link = await b2.signedDownloadUrl(key, name);
      res.statusCode = 302;
      res.setHeader('Location', link);
      res.setHeader('Cache-Control', 'no-store');
      return res.end();
    } catch (e) {
      console.error('[f] signierter Link nicht möglich, streame stattdessen:', e.message);
    }
    await b2.downloadToResponse(key, name, res);
  } catch (err) {
    console.error('[f] Fehler:', err.message);
    if (!res.headersSent) { res.statusCode = 500; res.end('Internal error'); } else res.end();
  }
};
