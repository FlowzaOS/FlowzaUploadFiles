// EINMALIG ausführen: erlaubt dem Browser, direkt zu deinem B2-Bucket hochzuladen (CORS).
//
// Benötigt einen B2-Key MIT "writeBuckets"-Recht (z. B. ein temporärer Key mit "Read and Write" auf ALLE Buckets,
// oder dein Master-Key). Den normalen, auf einen Bucket beschränkten App-Key aus Vercel kannst du dafür meist NICHT nehmen.
//
//   B2_KEY_ID=... B2_APP_KEY=... B2_BUCKET_ID=... node scripts/set-cors.js
//   (optional) ALLOWED_ORIGINS="https://flowza-upload-files.vercel.app,https://meine-domain.de"
//
// Danach den temporären Key in Backblaze wieder löschen.
const { B2_KEY_ID, B2_APP_KEY, B2_BUCKET_ID } = process.env;
const origins = (process.env.ALLOWED_ORIGINS || 'https://flowza-upload-files.vercel.app').split(',').map(s => s.trim()).filter(Boolean);

(async () => {
  if (!B2_KEY_ID || !B2_APP_KEY || !B2_BUCKET_ID) throw new Error('B2_KEY_ID, B2_APP_KEY und B2_BUCKET_ID setzen.');
  const basic = Buffer.from(`${B2_KEY_ID}:${B2_APP_KEY}`).toString('base64');
  const a = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', { headers: { Authorization: `Basic ${basic}` } });
  if (!a.ok) throw new Error(`Auth fehlgeschlagen (${a.status}): ${await a.text()}`);
  const auth = await a.json();

  const r = await fetch(`${auth.apiInfo.storageApi.apiUrl}/b2api/v3/b2_update_bucket`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accountId: auth.accountId,
      bucketId: B2_BUCKET_ID,
      corsRules: [{
        corsRuleName: 'flowza-direct-upload',
        allowedOrigins: origins,
        allowedOperations: ['b2_upload_file'],
        allowedHeaders: ['authorization', 'content-type', 'x-bz-file-name', 'x-bz-content-sha1'],
        exposeHeaders: [],
        maxAgeSeconds: 3600
      }]
    })
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`b2_update_bucket fehlgeschlagen (${r.status}): ${text}`);
  console.log('CORS gesetzt für:', origins.join(', '));
})().catch(e => { console.error(e.message); process.exit(1); });
