// b2.js – minimaler B2-Client (S3-kompatibler eu-central-003 Endpunkt, native B2-API)
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');

const B2_KEY_ID = process.env.B2_KEY_ID;
const B2_APP_KEY = process.env.B2_APP_KEY;
const B2_BUCKET_ID = process.env.B2_BUCKET_ID;
const B2_BUCKET_NAME = process.env.B2_BUCKET_NAME;

let auth = null;

function request(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const r = https.request(u, { method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    if (body && body.pipe) body.pipe(r);
    else r.end(body);
  });
}

async function authorize() {
  const basic = Buffer.from(`${B2_KEY_ID}:${B2_APP_KEY}`).toString('base64');
  const { status, body } = await request('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: { Authorization: `Basic ${basic}` }
  });
  if (status !== 200) throw new Error(`B2 auth failed: ${body}`);
  const parsed = JSON.parse(body);
  const storageApi = parsed.apiInfo && parsed.apiInfo.storageApi;
  if (!storageApi || !storageApi.apiUrl) throw new Error(`B2 auth response unerwartet: ${body}`);
  auth = {
    authorizationToken: parsed.authorizationToken,
    apiUrl: storageApi.apiUrl,
    downloadUrl: storageApi.downloadUrl
  };
  return auth;
}

async function apiCall(path, payload) {
  if (!auth) await authorize();
  let res = await request(`${auth.apiUrl}/b2api/v3/${path}`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: Buffer.from(JSON.stringify(payload))
  });
  if (res.status === 401) { // token expired, retry once
    await authorize();
    res = await request(`${auth.apiUrl}/b2api/v3/${path}`, {
      method: 'POST',
      headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
      body: Buffer.from(JSON.stringify(payload))
    });
  }
  if (res.status >= 400) throw new Error(`B2 ${path} failed (${res.status}): ${res.body}`);
  return JSON.parse(res.body);
}

async function sha1OfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(filePath);
    stream.on('data', d => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

// Lädt eine lokale Datei (Stream) nach B2 hoch unter key = "<id>/<name>"
async function uploadFile(key, filePath, contentType = 'b2/x-auto') {
  const sha1 = await sha1OfFile(filePath);
  const size = fs.statSync(filePath).size;
  const { uploadUrl, authorizationToken } = await apiCall('b2_get_upload_url', { bucketId: B2_BUCKET_ID });

  return new Promise((resolve, reject) => {
    const u = new URL(uploadUrl);
    const r = https.request(u, {
      method: 'POST',
      headers: {
        Authorization: authorizationToken,
        'X-Bz-File-Name': encodeURIComponent(key),
        'Content-Type': contentType,
        'X-Bz-Content-Sha1': sha1,
        'Content-Length': size
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`B2 upload failed (${res.statusCode}): ${Buffer.concat(chunks)}`));
        resolve({ size, sha1 });
      });
    });
    r.on('error', reject);
    fs.createReadStream(filePath).pipe(r);
  });
}

// Listet alle Dateien mit Prefix "<id>/"
async function listFiles(id) {
  if (!auth) await authorize();
  const result = await apiCall('b2_list_file_names', {
    bucketId: B2_BUCKET_ID,
    prefix: `${id}/`,
    maxFileCount: 10000
  });
  return result.files.map(f => ({
    name: f.fileName.slice(id.length + 1),
    size: f.contentLength,
    uploadTimestamp: f.uploadTimestamp
  }));
}

// Listet alle Top-Level-Ordner-IDs direkt aus B2 (für zustandsloses Cleanup, keine lokale Datei nötig)
async function listFolderIds() {
  if (!auth) await authorize();
  const ids = [];
  let startFileName = null;
  do {
    const result = await apiCall('b2_list_file_names', {
      bucketId: B2_BUCKET_ID,
      delimiter: '/',
      maxFileCount: 10000,
      ...(startFileName ? { startFileName } : {})
    });
    for (const f of result.files) {
      if (f.action === 'folder') ids.push(f.fileName.replace(/\/$/, ''));
    }
    startFileName = result.nextFileName || null;
  } while (startFileName);
  return ids;
}

// Streamt eine Datei direkt an den HTTP-Response weiter
async function downloadToResponse(key, res) {
  if (!auth) await authorize();
  const url = `${auth.downloadUrl}/file/${B2_BUCKET_NAME}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const r = https.get(u, { headers: { Authorization: auth.authorizationToken } }, b2res => {
      if (b2res.statusCode === 401) {
        authorize().then(() => downloadToResponse(key, res).then(resolve, reject));
        return;
      }
      if (b2res.statusCode >= 400) { reject(new Error(`B2 download failed: ${b2res.statusCode}`)); return; }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': b2res.headers['content-length'],
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(key.split('/').slice(1).join('/'))}`
      });
      b2res.pipe(res);
      b2res.on('end', resolve);
    });
    r.on('error', reject);
  });
}

// Löscht eine Datei komplett (alle Versionen) — nötig für Auto-Cleanup
async function deleteFile(fileName) {
  const list = await apiCall('b2_list_file_versions', { bucketId: B2_BUCKET_ID, prefix: fileName, maxFileCount: 100 });
  for (const f of list.files) {
    if (f.fileName !== fileName) continue;
    await apiCall('b2_delete_file_version', { fileName: f.fileName, fileId: f.fileId });
  }
}

module.exports = { uploadFile, listFiles, listFolderIds, downloadToResponse, deleteFile, sha1OfFile };
