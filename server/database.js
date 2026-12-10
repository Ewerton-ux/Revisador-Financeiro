'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const initSqlJs = require('sql.js');
const scrypt = promisify(crypto.scrypt);

const dbPath = path.resolve(__dirname, process.env.DB_PATH || './data/revive.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
let database;
let transactionDepth = 0;

function persist() {
  if (!database || transactionDepth > 0) return;
  const temporaryPath = `${dbPath}.tmp`;
  fs.writeFileSync(temporaryPath, Buffer.from(database.export()), { mode: 0o600 });
  fs.renameSync(temporaryPath, dbPath);
}

function runStatement(sql, params, mode) {
  const statement = database.prepare(sql);
  try {
    statement.bind(params);
    if (mode === 'run') {
      while (statement.step()) { /* drain result rows */ }
      const changes = database.getRowsModified();
      persist();
      return { changes };
    }
    if (mode === 'get') return statement.step() ? statement.getAsObject() : undefined;
    const rows = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

const db = {
  exec(sql) {
    const result = database.exec(sql);
    persist();
    return result;
  },
  prepare(sql) {
    return {
      get: (...params) => runStatement(sql, params, 'get'),
      all: (...params) => runStatement(sql, params, 'all'),
      run: (...params) => runStatement(sql, params, 'run')
    };
  },
  transaction(callback) {
    return (...args) => {
      database.exec('BEGIN IMMEDIATE');
      transactionDepth++;
      try {
        const result = callback(...args);
        database.exec('COMMIT');
        transactionDepth--;
        persist();
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        transactionDepth--;
        throw error;
      }
    };
  }
};

const ready = initSqlJs({
  locateFile: (file) => path.join(path.dirname(require.resolve('sql.js')), file)
}).then((SQL) => {
  const contents = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  database = contents ? new SQL.Database(contents) : new SQL.Database();
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shared_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  runStatement(`INSERT OR IGNORE INTO shared_state (id, revision, payload, updated_at)
    VALUES (1, 0, ?, ?)`, [JSON.stringify({ clientes: [], lixeira: [], categorias: [
      'BPC/LOAS', 'Auxílio-acidente', 'Auxílio-doença', 'Auxílio-maternidade',
      'Aposentadoria por invalidez', 'Pensão por morte', 'Outros'
    ], alertas: {} }), new Date().toISOString()], 'run');
  persist();
});

async function addUser(email, password, role = 'user') {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    const error = new Error('E-mail inválido.');
    error.code = 'INVALID_USER_INPUT';
    throw error;
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    const error = new Error('A senha deve ter entre 12 e 200 caracteres.');
    error.code = 'INVALID_USER_INPUT';
    throw error;
  }
  if (!['admin', 'user'].includes(role)) {
    const error = new Error('Perfil inválido.');
    error.code = 'INVALID_USER_INPUT';
    throw error;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = (await scrypt(password, salt, 64)).toString('hex');
  db.prepare('INSERT INTO users (id, email, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), normalizedEmail, passwordHash, salt, role, new Date().toISOString());
}

module.exports = { db, addUser, ready };
