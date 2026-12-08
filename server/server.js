'use strict';

require('dotenv').config();
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const { db, addUser, ready } = require('./database');

const app = express();
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const isProduction = process.env.NODE_ENV === 'production';
const secret = process.env.SESSION_SECRET || '';
if (secret.length < 32) throw new Error('Configure SESSION_SECRET com pelo menos 32 caracteres.');

if (isProduction) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"]
} } }));
app.use(express.json({ limit: '2mb' }));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const hashToken = (token) => crypto.createHmac('sha256', secret).update(token).digest('hex');

function authenticate(req, res, next) {
  const cookie = (req.get('cookie') || '').split(';')
    .map((part) => part.trim()).find((part) => part.startsWith('revive_session='));
  const token = cookie ? cookie.slice('revive_session='.length) : '';
  if (!token) return res.status(401).json({ error: 'Faça login para continuar.' });
  const session = db.prepare(`SELECT users.id, users.email, users.role, sessions.token_hash
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).get(hashToken(token), Date.now());
  if (!session) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
  req.user = session;
  next();
}

function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Origem não permitida.' });
    } catch (_error) {
      return res.status(403).json({ error: 'Origem não permitida.' });
    }
  }
  next();
}

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (password.length > 200) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  const user = db.prepare('SELECT id, email, role, password_hash, salt FROM users WHERE email = ?').get(email);
  const candidate = user
    ? crypto.scryptSync(password, user.salt, 64).toString('hex')
    : crypto.scryptSync(password, 'invalid-user-salt', 64).toString('hex');
  const valid = user && crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(user.password_hash, 'hex'));
  if (!valid) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + 14 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), user.id, expiresAt);
  res.cookie('revive_session', token, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/', maxAge: 14 * 24 * 60 * 60 * 1000 });
  res.json({ user: { email: user.email, role: user.role } });
});

app.get('/api/auth/me', authenticate, (req, res) => res.json({ user: { email: req.user.email, role: req.user.role } }));
app.post('/api/auth/logout', sameOrigin, authenticate, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.user.token_hash);
  res.clearCookie('revive_session', { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/' });
  res.json({ ok: true });
});

app.get('/api/state', authenticate, (req, res) => {
  const row = db.prepare('SELECT revision, payload, updated_at FROM shared_state WHERE id = 1').get();
  res.json({ revision: row.revision, state: JSON.parse(row.payload), updatedAt: row.updated_at });
});

app.put('/api/state', sameOrigin, authenticate, (req, res) => {
  const { revision, state } = req.body || {};
  const keys = ['clientes', 'lixeira', 'categorias', 'alertas'];
  if (!Number.isInteger(revision) || !state || typeof state !== 'object' ||
      !Array.isArray(state.clientes) || !Array.isArray(state.lixeira) ||
      !Array.isArray(state.categorias) || !state.alertas || typeof state.alertas !== 'object' ||
      Array.isArray(state.alertas) || Object.keys(state).some((key) => !keys.includes(key))) {
    return res.status(400).json({ error: 'Estrutura de dados inválida.' });
  }
  const current = db.prepare('SELECT revision, payload, updated_at FROM shared_state WHERE id = 1').get();
  if (revision !== current.revision) {
    return res.status(409).json({ error: 'Os dados foram alterados em outro aparelho.', current: {
      revision: current.revision, state: JSON.parse(current.payload), updatedAt: current.updated_at
    } });
  }
  const nextRevision = current.revision + 1;
  const updatedAt = new Date().toISOString();
  const save = db.transaction(() => {
    db.prepare('UPDATE shared_state SET revision = ?, payload = ?, updated_at = ? WHERE id = 1 AND revision = ?')
      .run(nextRevision, JSON.stringify(state), updatedAt, revision);
    db.prepare('INSERT INTO audit_log (user_id, action, created_at) VALUES (?, ?, ?)')
      .run(req.user.id, 'Atualização dos dados compartilhados', updatedAt);
  });
  save();
  res.json({ revision: nextRevision, state, updatedAt });
});

app.get('/api/users', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores.' });
  res.json(db.prepare('SELECT id, email, role, created_at AS createdAt FROM users ORDER BY created_at').all());
});

app.post('/api/users', sameOrigin, authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente administradores podem criar contas.' });
  try {
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    addUser(req.body?.email, req.body?.password, role);
    res.status(201).json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'Este e-mail já possui conta.' : error.message });
  }
});

const publicFiles = new Set(['index.html', 'styles.css', 'app.js', 'revive-logo-color.png']);
app.get('/:file', (req, res, next) => {
  if (!publicFiles.has(req.params.file)) return next();
  res.sendFile(path.join(__dirname, '..', req.params.file));
});
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'index.html')));
app.get('/api/*path', (_req, res) => res.status(404).json({ error: 'Endpoint não encontrado.' }));

ready.then(() => {
  if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count === 0) {
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
      throw new Error('Primeiro acesso: configure ADMIN_EMAIL e ADMIN_PASSWORD no arquivo server/.env.');
    }
    addUser(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, 'admin');
    console.log('Conta inicial de administracao criada.');
  }
  app.listen(port, host, () => console.log(`Revive Financeiro disponível em http://${host}:${port}.`));
}).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
