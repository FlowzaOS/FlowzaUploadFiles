const b2 = require('../lib/b2');

const KEEP_DAYS = Number(process.env.KEEP_DAYS) || 30;

// A folder counts as inactive when its NEWEST file is older than KEEP_DAYS
// (not its oldest — otherwise a freshly-topped-up old folder gets nuked).
module.exports = async (req, res) => {
  // Vercel signs cron requests with this header; reject anything else so the
  // route can't be used to trigger mass deletes from the outside.
  if (process.env.VERCEL && req.headers['x-vercel-cron'] !== '1' && process.env.CRON_SECRET) {
    const auth = req.headers['authorization'];
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      res.writeHead(401); return res.end('unauthorized');
    }
  }

  if (!KEEP_DAYS) { res.writeHead(200); return res.end('cleanup disabled (KEEP_DAYS=0)'); }

  const limit = Date.now() - KEEP_DAYS * 86400000;
  let deleted = 0;
  try {
    const ids = await b2.listFolderIds();
    for (const id of ids) {
      try {
        const files = await b2.listFiles(id);
        if (!files.length) continue;
        const newest = Math.max(...files.map(f => f.uploadTimestamp || 0));
        if (newest >= limit) continue;
        for (const f of files) await b2.deleteFile(`${id}/${f.name}`);
        deleted++;
        console.log(`[cleanup] Ordner ${id} gelöscht (${files.length} Dateien)`);
      } catch (err) {
        console.error(`[cleanup] Fehler bei ${id}:`, err.message);
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, foldersDeleted: deleted }));
  } catch (err) {
    console.error('[cleanup] Ordner-Liste konnte nicht geholt werden:', err.message);
    res.writeHead(500); res.end('cleanup failed');
  }
};
