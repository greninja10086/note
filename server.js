import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const password = process.env.NOTE_ACCESS_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
if (!password || password.length < 12) throw new Error('Set NOTE_ACCESS_PASSWORD to a strong passphrase of at least 12 characters.');
if (!sessionSecret || sessionSecret.length < 32) throw new Error('Set SESSION_SECRET to a random secret of at least 32 characters.');

const databasePath = path.resolve(__dirname, process.env.DATABASE_PATH || './data/notes.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
const COOKIE_NAME = 'cloud_notes_session';
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const loginAttempts = new Map();
const secureCookie = process.env.NODE_ENV === 'production';

function equalSecret(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function makeSessionToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS })).toString('base64url');
  const signature = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}
function hasValidSession(req) {
  const cookie = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return false;
  const token = decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1));
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  if (!equalSecret(signature, expected)) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now() / 1000; }
  catch { return false; }
}
function requireSession(req, res, next) {
  if (!hasValidSession(req)) return res.status(401).json({ error: '请先输入访问密码。' });
  next();
}
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ error: '请求来源无效。' });
  next();
}
function setSessionCookie(res) {
  res.cookie(COOKIE_NAME, makeSessionToken(), {
    httpOnly: true, secure: secureCookie, sameSite: 'strict', path: '/', maxAge: SESSION_TTL_SECONDS * 1000,
  });
}
function loginLimiter(req, res, next) {
  const now = Date.now();
  const key = req.ip;
  let entry = loginAttempts.get(key);
  if (!entry || entry.until < now) entry = { count: 0, until: now + 15 * 60 * 1000 };
  if (entry.count >= 8) return res.status(429).json({ error: '尝试次数过多，请 15 分钟后再试。' });
  entry.count += 1;
  loginAttempts.set(key, entry);
  next();
}

app.get('/api/session', (req, res) => res.json({ unlocked: hasValidSession(req) }));
app.post('/api/session', sameOrigin, loginLimiter, (req, res) => {
  if (!equalSecret(req.body?.password || '', password)) return res.status(401).json({ error: '密码不正确。' });
  loginAttempts.delete(req.ip);
  setSessionCookie(res);
  res.json({ unlocked: true });
});
app.delete('/api/session', sameOrigin, (req, res) => {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: secureCookie, sameSite: 'strict', path: '/' });
  res.json({ unlocked: false });
});

const listNotes = db.prepare('SELECT id, title, content, created_at, updated_at FROM notes ORDER BY updated_at DESC');
app.get('/api/notes', requireSession, (_req, res) => res.json(listNotes.all()));
app.post('/api/notes', sameOrigin, requireSession, (req, res) => {
  const now = new Date().toISOString();
  const note = { id: crypto.randomUUID(), title: '新笔记', content: '', created_at: now, updated_at: now };
  db.prepare('INSERT INTO notes (id,title,content,created_at,updated_at) VALUES (@id,@title,@content,@created_at,@updated_at)').run(note);
  res.status(201).json(note);
});
app.put('/api/notes/:id', sameOrigin, requireSession, (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.slice(0, 500).trim() || '无标题' : null;
  const content = typeof req.body?.content === 'string' ? req.body.content : null;
  if (title === null || content === null || Buffer.byteLength(content, 'utf8') > 1024 * 1024) return res.status(400).json({ error: '笔记内容无效或超过 1 MB。' });
  const result = db.prepare('UPDATE notes SET title=?, content=?, updated_at=? WHERE id=?').run(title, content, new Date().toISOString(), req.params.id);
  if (!result.changes) return res.status(404).json({ error: '找不到这篇笔记。' });
  res.json(db.prepare('SELECT id,title,content,created_at,updated_at FROM notes WHERE id=?').get(req.params.id));
});
app.delete('/api/notes/:id', sameOrigin, requireSession, (req, res) => {
  const result = db.prepare('DELETE FROM notes WHERE id=?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: '找不到这篇笔记。' });
  res.status(204).end();
});
app.post('/api/notes/import-local', sameOrigin, requireSession, (req, res) => {
  const localNotes = Array.isArray(req.body?.notes) ? req.body.notes.slice(0, 2000) : [];
  const count = db.prepare('SELECT COUNT(*) AS count FROM notes').get().count;
  if (count || !localNotes.length) return res.json({ imported: 0 });
  const insert = db.prepare('INSERT OR IGNORE INTO notes (id,title,content,created_at,updated_at) VALUES (@id,@title,@content,@created_at,@updated_at)');
  const transaction = db.transaction((items) => {
    let imported = 0;
    for (const item of items) {
      if (typeof item?.content !== 'string' || Buffer.byteLength(item.content, 'utf8') > 1024 * 1024) continue;
      const created = new Date(item.createdAt || Date.now()).toISOString();
      const updated = new Date(item.updatedAt || created).toISOString();
      const result = insert.run({
        id: typeof item.id === 'string' && item.id.length <= 100 ? item.id : crypto.randomUUID(),
        title: typeof item.title === 'string' ? item.title.slice(0, 500) || '无标题' : '无标题',
        content: item.content, created_at: created, updated_at: updated,
      });
      imported += result.changes;
    }
    return imported;
  });
  res.json({ imported: transaction(localNotes) });
});

const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
}
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: '服务器内部错误。' });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, '127.0.0.1', () => console.log(`Cloud Notes listening on 127.0.0.1:${port}`));
