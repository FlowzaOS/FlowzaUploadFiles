// Diagnose: /api/status zeigt, was fehlt (ohne Geheimnisse auszugeben)
const b2 = require('./_b2');
const { json } = require('./_util');

module.exports = async (req, res) => {
  const fehlt = ['B2_KEY_ID', 'B2_APP_KEY', 'B2_BUCKET_ID', 'B2_BUCKET_NAME'].filter(n => !(process.env[n] || '').trim());
  if (fehlt.length) return json(res, 200, { ok: false, problem: 'Variablen fehlen in Vercel', fehlt });
  try {
    await b2.listFiles('statustest');
  } catch (err) {
    console.error('[status]', err.message);
    const code = (err.message.match(/\((\d{3})\)/) || [])[1];
    return json(res, 200, { ok: false, problem: code === '401' ? 'B2_KEY_ID oder B2_APP_KEY ist falsch' : 'B2 lehnt ab: B2_BUCKET_ID und Rechte des Keys pruefen', code });
  }
  try {
    await b2.ensureCors(`https://${req.headers.host}`);
  } catch (err) {
    console.error('[status] CORS', err.message);
    return json(res, 200, { ok: false, problem: 'CORS konnte nicht gesetzt werden (Key braucht Read and Write)' });
  }
  json(res, 200, { ok: true, info: 'Alles bereit' });
};
