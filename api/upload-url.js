// Liefert dem Browser eine Upload-URL + Token, damit er die Datei DIREKT zu B2 hochlädt.
// (Vercel-Funktionen nehmen nur ~4,5 MB Request-Body an – deshalb darf die Datei nicht hier durchlaufen.)
const b2 = require('./_b2');
const { ID_RE, MAX_BYTES, json, safeName, readJson } = require('./_util');

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { error: 'method not allowed' }); }
  try {
    const body = await readJson(req);
    const id = String(body.id || '');
    if (!ID_RE.test(id)) return json(res, 404, { error: 'folder not found' });
    if (Number(body.size) > MAX_BYTES) return json(res, 413, { error: 'file too large' });

    const name = safeName(body.name || 'file');
    // Fehler hier sollen den Upload nicht blockieren
    await b2.ensureCors(`https://${req.headers.host}`).catch(e => console.error('[cors] Fehler:', e.message));
    const { uploadUrl, authorizationToken } = await b2.getUploadUrl();
    console.log(`[upload-url] ${id}/${name} (${body.size || '?'} Bytes)`);
    json(res, 200, { uploadUrl, authorizationToken, fileName: encodeURIComponent(`${id}/${name}`), name });
  } catch (err) {
    console.error('[upload-url] Fehler:', err.message);
    json(res, 500, { error: 'could not prepare upload' });
  }
};
