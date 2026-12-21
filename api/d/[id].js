const b2 = require('../../lib/b2');
const { ID_RE, downloadPage } = require('../../lib/util');

module.exports = async (req, res) => {
  const id = req.query.id;
  const files = ID_RE.test(id) ? await b2.listFiles(id) : [];
  if (!files.length) console.log(`[download] Ordner ${id} leer oder nicht vorhanden`);
  const de = (req.headers['accept-language'] || '').toLowerCase().startsWith('de');
  res.writeHead(files.length ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(downloadPage(id, files, de));
};
