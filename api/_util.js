// Gemeinsame Helfer (Dateien mit "_" am Anfang werden von Vercel nicht als Funktion veröffentlicht)
const crypto = require('crypto');
const path = require('path');

const ID_RE = /^[A-Za-z0-9]{8}$/;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BYTES = (Number(process.env.MAX_GB) || 5) * 1024 ** 3;

function newId() {
  const bytes = crypto.randomBytes(8);
  return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join('');
}
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtSize(b) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return b.toFixed(i ? 1 : 0) + ' ' + u[i];
}
function safeName(raw) {
  return path.basename(String(raw)).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150) || 'file';
}
function getQuery(req) {
  const q = {};
  new URL(req.url, 'http://x').searchParams.forEach((v, k) => { q[k] = v; });
  return Object.assign(q, req.query || {});
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}

module.exports = { ID_RE, MAX_BYTES, newId, json, esc, fmtSize, safeName, getQuery, readJson };
