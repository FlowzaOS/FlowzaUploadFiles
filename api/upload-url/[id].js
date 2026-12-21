const b2 = require('../../lib/b2');
const { ID_RE, json, safeName } = require('../../lib/util');

const MAX_BYTES = (Number(process.env.MAX_GB) || 5) * 1024 ** 3;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });

  const id = req.query.id;
  if (!ID_RE.test(id)) return json(res, 404, { error: 'folder not found' });

  const size = Number(req.headers['x-filesize'] || 0);
  if (size > MAX_BYTES) return json(res, 413, { error: 'file too large' });

  let raw = 'file';
  try { raw = decodeURIComponent(req.headers['x-filename'] || 'file'); } catch {}
  const name = safeName(raw);
  const key = `${id}/${name}`;

  try {
    const { uploadUrl, authorizationToken } = await b2.getUploadAuth();
    json(res, 200, { uploadUrl, authorizationToken, fileName: encodeURIComponent(key), name });
  } catch (err) {
    console.error('[upload-url] B2 Fehler:', err.message);
    json(res, 500, { error: 'could not get upload url' });
  }
};
