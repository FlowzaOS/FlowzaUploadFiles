// Minimaler Backblaze-B2-Client (native API v3, keine npm-Pakete)
const https = require('https');

function cfg() {
  // Leerzeichen und Anführungszeichen vom Kopieren entfernen
  const [B2_KEY_ID, B2_APP_KEY, B2_BUCKET_ID, B2_BUCKET_NAME] = ['B2_KEY_ID', 'B2_APP_KEY', 'B2_BUCKET_ID', 'B2_BUCKET_NAME']
    .map(n => (process.env[n] || '').trim().replace(/^["']+|["']+$/g, ''));
  if (!B2_KEY_ID || !B2_APP_KEY || !B2_BUCKET_ID || !B2_BUCKET_NAME) {
    throw new Error('B2_KEY_ID / B2_APP_KEY / B2_BUCKET_ID / B2_BUCKET_NAME fehlen (Vercel → Settings → Environment Variables)');
  }
  return { B2_KEY_ID, B2_APP_KEY, B2_BUCKET_ID, B2_BUCKET_NAME };
}

let auth = null; // wird in warmen Serverless-Instanzen wiederverwendet

function request(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const r = https.request(new URL(url), { method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    r.end(body);
  });
}

async function authorize() {
  const { B2_KEY_ID, B2_APP_KEY } = cfg();
  const basic = Buffer.from(`${B2_KEY_ID}:${B2_APP_KEY}`).toString('base64');
  const { status, body } = await request('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: { Authorization: `Basic ${basic}` }
  });
  if (status !== 200) throw new Error(`B2 auth failed (${status}): ${body}`);
  const parsed = JSON.parse(body);
  const s = parsed.apiInfo && parsed.apiInfo.storageApi;
  if (!s || !s.apiUrl) throw new Error(`B2 auth response unerwartet: ${body}`);
  auth = { accountId: parsed.accountId, authorizationToken: parsed.authorizationToken, apiUrl: s.apiUrl, downloadUrl: s.downloadUrl };
  return auth;
}

async function apiCall(name, payload) {
  const call = () => request(`${auth.apiUrl}/b2api/v3/${name}`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: Buffer.from(JSON.stringify(payload))
  });
  if (!auth) await authorize();
  let res = await call();
  if (res.status === 401) { await authorize(); res = await call(); } // Token abgelaufen
  if (res.status >= 400) throw new Error(`B2 ${name} failed (${res.status}): ${res.body}`);
  return JSON.parse(res.body);
}

// CORS selbst einrichten, damit der Browser direkt zu B2 hochladen darf
let corsDone = '';
async function ensureCors(origin) {
  if (corsDone === origin) return;
  const { B2_BUCKET_ID } = cfg();
  if (!auth) await authorize();
  const list = await apiCall('b2_list_buckets', { accountId: auth.accountId, bucketId: B2_BUCKET_ID });
  const rules = (list.buckets[0] && list.buckets[0].corsRules) || [];
  if (!rules.some(r => r.allowedOrigins.includes(origin) && r.allowedOperations.includes('b2_upload_file'))) {
    const others = rules.filter(r => r.corsRuleName !== 'flowza-direct-upload');
    await apiCall('b2_update_bucket', {
      accountId: auth.accountId, bucketId: B2_BUCKET_ID,
      corsRules: [...others, {
        corsRuleName: 'flowza-direct-upload', allowedOrigins: [origin], allowedOperations: ['b2_upload_file'],
        allowedHeaders: ['authorization', 'content-type', 'x-bz-file-name', 'x-bz-content-sha1'],
        exposeHeaders: [], maxAgeSeconds: 3600
      }]
    });
  }
  corsDone = origin;
}

// Upload-URL + Token für einen DIREKTEN Upload vom Browser zu B2
async function getUploadUrl() {
  const { B2_BUCKET_ID } = cfg();
  const r = await apiCall('b2_get_upload_url', { bucketId: B2_BUCKET_ID });
  return { uploadUrl: r.uploadUrl, authorizationToken: r.authorizationToken };
}

async function listFiles(id) {
  const { B2_BUCKET_ID } = cfg();
  const r = await apiCall('b2_list_file_names', { bucketId: B2_BUCKET_ID, prefix: `${id}/`, maxFileCount: 10000 });
  return r.files.map(f => ({ name: f.fileName.slice(id.length + 1), size: f.contentLength, uploadTimestamp: f.uploadTimestamp }));
}

async function listFolderIds() {
  const { B2_BUCKET_ID } = cfg();
  const ids = [];
  let startFileName = null;
  do {
    const r = await apiCall('b2_list_file_names', {
      bucketId: B2_BUCKET_ID, delimiter: '/', maxFileCount: 10000,
      ...(startFileName ? { startFileName } : {})
    });
    for (const f of r.files) if (f.action === 'folder') ids.push(f.fileName.replace(/\/$/, ''));
    startFileName = r.nextFileName || null;
  } while (startFileName);
  return ids;
}

async function deleteFile(fileName) {
  const { B2_BUCKET_ID } = cfg();
  const list = await apiCall('b2_list_file_versions', { bucketId: B2_BUCKET_ID, prefix: fileName, maxFileCount: 100 });
  for (const f of list.files) {
    if (f.fileName !== fileName) continue;
    await apiCall('b2_delete_file_version', { fileName: f.fileName, fileId: f.fileId });
  }
}

const rfc5987 = s => encodeURIComponent(s).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// Kurzlebiger, signierter Download-Link direkt bei B2 (Datei läuft nicht durch Vercel)
async function signedDownloadUrl(key, filename, validSeconds = 600) {
  const { B2_BUCKET_ID, B2_BUCKET_NAME } = cfg();
  const disposition = `attachment; filename*=UTF-8''${rfc5987(filename)}`;
  const r = await apiCall('b2_get_download_authorization', {
    bucketId: B2_BUCKET_ID, fileNamePrefix: key, validDurationInSeconds: validSeconds, b2ContentDisposition: disposition
  });
  const p = key.split('/').map(encodeURIComponent).join('/');
  return `${auth.downloadUrl}/file/${B2_BUCKET_NAME}/${p}?Authorization=${encodeURIComponent(r.authorizationToken)}&b2ContentDisposition=${encodeURIComponent(disposition)}`;
}

// Fallback: Datei durch die Funktion streamen (nur falls signierte Links nicht möglich sind)
async function downloadToResponse(key, filename, res, retry = true) {
  const { B2_BUCKET_NAME } = cfg();
  if (!auth) await authorize();
  const p = key.split('/').map(encodeURIComponent).join('/');
  const u = new URL(`${auth.downloadUrl}/file/${B2_BUCKET_NAME}/${p}`);
  return new Promise((resolve, reject) => {
    const r = https.get(u, { headers: { Authorization: auth.authorizationToken } }, b2res => {
      if (b2res.statusCode === 401 && retry) {
        b2res.resume();
        return authorize().then(() => downloadToResponse(key, filename, res, false)).then(resolve, reject);
      }
      if (b2res.statusCode >= 400) { b2res.resume(); return reject(new Error(`B2 download failed: ${b2res.statusCode}`)); }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      if (b2res.headers['content-length']) res.setHeader('Content-Length', b2res.headers['content-length']);
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${rfc5987(filename)}`);
      b2res.pipe(res);
      b2res.on('end', resolve);
      b2res.on('error', reject);
    });
    r.on('error', reject);
  });
}

module.exports = { ensureCors, getUploadUrl, listFiles, listFolderIds, deleteFile, signedDownloadUrl, downloadToResponse };
