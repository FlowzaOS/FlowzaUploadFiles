// Löscht Ordner, deren neueste Datei älter als KEEP_DAYS ist. Läuft täglich per Vercel Cron (siehe vercel.json).
const b2 = require('./_b2');
const { json } = require('./_util');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET; // Vercel schickt "Authorization: Bearer <CRON_SECRET>" mit
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return json(res, 401, { error: 'unauthorized' });

  const keepDays = process.env.KEEP_DAYS === undefined ? 30 : Number(process.env.KEEP_DAYS);
  if (!keepDays) return json(res, 200, { skipped: 'KEEP_DAYS=0' });

  const limit = Date.now() - keepDays * 86400000;
  const deleted = [];
  try {
    for (const id of await b2.listFolderIds()) {
      try {
        const files = await b2.listFiles(id);
        if (!files.length) continue;
        const newest = Math.max(...files.map(f => f.uploadTimestamp || 0));
        if (newest >= limit) continue;
        for (const f of files) await b2.deleteFile(`${id}/${f.name}`);
        deleted.push(id);
        console.log(`[cleanup] Ordner ${id} gelöscht (${files.length} Dateien)`);
      } catch (err) { console.error(`[cleanup] Fehler bei ${id}:`, err.message); }
    }
    json(res, 200, { deleted });
  } catch (err) {
    console.error('[cleanup] Fehler:', err.message);
    json(res, 500, { error: 'cleanup failed' });
  }
};
