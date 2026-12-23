'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = __dirname;

/* ============================================================================
   Load .env if present (zero dependencies)
   ============================================================================ */
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.ETH_DB_PATH || path.join(ROOT_DIR, 'eth.db');
const TURSO_URL = process.env.TURSO_DATABASE_URL || '';
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN || '';
const USE_TURSO = Boolean(
  TURSO_URL &&
  TURSO_TOKEN &&
  !TURSO_URL.includes('your-db-name') &&
  !TURSO_TOKEN.includes('your-turso-auth-token')
);

/* ============================================================================
   Crypto Helpers (Password Hashing & Session Tokens)
   ============================================================================ */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/* ============================================================================
   Database Adapter (Turso Hrana HTTP v2 OR local node:sqlite)
   ============================================================================ */
function encodeTursoArg(val) {
  if (val === null || val === undefined) return { type: 'null' };
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { type: 'integer', value: String(val) }
      : { type: 'float', value: val };
  }
  if (typeof val === 'boolean') {
    return { type: 'integer', value: val ? '1' : '0' };
  }
  return { type: 'text', value: String(val) };
}

function decodeTursoCell(cell) {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer' || cell.type === 'float') return Number(cell.value);
  return cell.value;
}

function createTursoAdapter(rawUrl, token) {
  const httpBase = rawUrl.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '');
  const pipelineUrl = `${httpBase}/v2/pipeline`;

  async function pipeline(stmts) {
    const requests = stmts.map((s) => ({
      type: 'execute',
      stmt: {
        sql: s.sql,
        args: (s.args || []).map(encodeTursoArg)
      }
    }));
    requests.push({ type: 'close' });

    const res = await fetch(pipelineUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests })
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Turso HTTP ${res.status}: ${txt}`);
    }

    const data = await res.json();
    const out = [];
    for (let i = 0; i < stmts.length; i++) {
      const item = data.results[i];
      if (!item || item.type === 'error') {
        throw new Error((item && item.error && item.error.message) || 'Turso execution error');
      }
      const result = item.response.result;
      const cols = result.cols.map((c) => c.name);
      const rows = (result.rows || []).map((r) => {
        const obj = {};
        cols.forEach((col, idx) => {
          obj[col] = decodeTursoCell(r[idx]);
        });
        return obj;
      });
      out.push(rows);
    }
    return out;
  }

  return {
    engine: 'turso',
    async queryAll(sql, args = []) {
      const [rows] = await pipeline([{ sql, args }]);
      return rows;
    },
    async queryGet(sql, args = []) {
      const rows = await this.queryAll(sql, args);
      return rows[0] || null;
    },
    async execute(sql, args = []) {
      await pipeline([{ sql, args }]);
    },
    async batch(stmts) {
      await pipeline(stmts);
    }
  };
}

function createLocalSqliteAdapter(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');

  return {
    engine: 'node:sqlite',
    async queryAll(sql, args = []) {
      return db.prepare(sql).all(...args);
    },
    async queryGet(sql, args = []) {
      return db.prepare(sql).get(...args) || null;
    },
    async execute(sql, args = []) {
      if (args.length === 0) db.exec(sql);
      else db.prepare(sql).run(...args);
    },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        for (const s of stmts) {
          if (!s.args || s.args.length === 0) db.exec(s.sql);
          else db.prepare(s.sql).run(...s.args);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  };
}

const db = USE_TURSO
  ? createTursoAdapter(TURSO_URL, TURSO_TOKEN)
  : createLocalSqliteAdapter(DB_PATH);

/* ============================================================================
   Schema Initialization, Migration & Seeding
   ============================================================================ */
function dateKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function initSchemaAndSeed() {
  const schemaSql = fs.readFileSync(path.join(ROOT_DIR, 'schema.sql'), 'utf8');
  const statements = schemaSql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sql) => ({ sql }));

  await db.batch(statements);

  // Safe column migrations for existing databases
  for (const colSql of [
    'ALTER TABLE users ADD COLUMN username TEXT',
    'ALTER TABLE users ADD COLUMN password_hash TEXT'
  ]) {
    try {
      await db.execute(colSql);
    } catch (e) {
      // Column already exists
    }
  }

  const countRow = await db.queryGet('SELECT COUNT(*) AS cnt FROM users');
  if (!countRow || Number(countRow.cnt) === 0) {
    const today = dateKey(0);
    const yesterday = dateKey(-1);
    const defaultHash = hashPassword('123456');

    const seedStmts = [];

    const words = [
      ['w1', 'apple', 'яблоко', 'Food', 1],
      ['w2', 'bread', 'хлеб', 'Food', 1],
      ['w3', 'cheese', 'сыр', 'Food', 2],
      ['w4', 'honey', 'мёд', 'Food', 2],
      ['w5', 'breakfast', 'завтрак', 'Food', 3],
      ['w6', 'journey', 'путешествие', 'Travel', 1],
      ['w7', 'ticket', 'билет', 'Travel', 1],
      ['w8', 'luggage', 'багаж', 'Travel', 2],
      ['w9', 'departure', 'отправление', 'Travel', 3],
      ['w10', 'destination', 'пункт назначения', 'Travel', 3],
      ['w11', 'homework', 'домашнее задание', 'School', 1],
      ['w12', 'mistake', 'ошибка', 'School', 1],
      ['w13', 'knowledge', 'знание', 'School', 2],
      ['w14', 'effort', 'усилие', 'School', 2],
      ['w15', 'improve', 'улучшать', 'School', 3],
      ['w16', 'remember', 'помнить', 'Verbs', 1],
      ['w17', 'forget', 'забывать', 'Verbs', 1],
      ['w18', 'suggest', 'предлагать', 'Verbs', 2],
      ['w19', 'borrow', 'брать взаймы', 'Verbs', 2],
      ['w20', 'achieve', 'достигать', 'Verbs', 3],
      ['w21', 'brave', 'смелый', 'Adjectives', 1],
      ['w22', 'tired', 'усталый', 'Adjectives', 1],
      ['w23', 'curious', 'любопытный', 'Adjectives', 2],
      ['w24', 'proud', 'гордый', 'Adjectives', 2]
    ];
    for (const w of words) {
      seedStmts.push({
        sql: 'INSERT INTO words (id, word, translation, category, difficulty) VALUES (?, ?, ?, ?, ?)',
        args: w
      });
    }

    const tasks = [
      ['t1', 'choice', 'I ___ a student.', ['am', 'is', 'are', 'be'], ['am'], 'Форма глагола to be для местоимения I', 'Grammar', 1, 10, 0, 1, 0, 1],
      ['t2', 'choice', 'She ___ to school every day.', ['go', 'goes', 'going', 'gone'], ['goes'], 'Present Simple для 3-го лица ед. ч. (she)', 'Grammar', 1, 10, 0, 1, 0, 2],
      ['t3', 'choice', 'We have lived here ___ 2015.', ['from', 'since', 'for', 'at'], ['since'], 'С точкой отсчёта времени используется since', 'Grammar', 2, 10, 0, 1, 0, 3],
      ['t4', 'fill', 'He is interested ___ music.', [], ['in'], 'Предлог после interested', 'Prepositions', 1, 10, 0, 1, 0, 4],
      ['t5', 'fill', 'If it rains, we ___ (stay) at home.', [], ['will stay', "'ll stay"], 'First Conditional: If + Present Simple, will + V1', 'Conditionals', 2, 10, 0, 1, 0, 5],
      ['t6', 'fill', "This is the ___ (interesting) book I've ever read.", [], ['most interesting'], 'Превосходная степень длинного прилагательного', 'Superlatives', 3, 10, 0, 1, 0, 6],
      ['t7', 'translate', 'Я люблю читать книги по вечерам.', [], ['i like to read books in the evening', 'i love reading books in the evening'], 'Используйте in the evening', 'Translation', 2, 15, 0, 1, 0, 7],
      ['t8', 'translate', 'Она никогда не была в Лондоне.', [], ['she has never been to london'], 'Present Perfect: has never been to...', 'Present Perfect', 3, 15, 0, 1, 0, 8],
      ['t9', 'translate', 'Мы друзья с детства.', [], ['we have been friends since childhood'], 'Present Perfect + since childhood', 'Present Perfect', 3, 15, 0, 1, 0, 9],
      ['t10', 'choice', 'By next year, I ___ here for a decade.', ['will work', 'will have worked', 'work', 'am working'], ['will have worked'], 'Future Perfect: действие завершится к моменту в будущем', 'Tenses', 3, 50, 1, 2, 0, 10],
      ['t11', 'fill', 'Hardly ___ I entered the room when the phone rang.', [], ['had'], 'Инверсия с Hardly ... when требует Past Perfect', 'Inversion', 3, 50, 1, 2, 0, 11],
      ['t12', 'translate', 'Напиши 3 предложения о планах на лето с конструкцией “going to”.', [], [], 'Например: I am going to travel...', 'Writing', 3, 50, 1, 2, 1, 12]
    ];
    for (const t of tasks) {
      seedStmts.push({
        sql: 'INSERT INTO tasks (id, type, question, options, answers, hint, category, difficulty, xp, is_extra, min_level, requires_review, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [t[0], t[1], t[2], JSON.stringify(t[3]), JSON.stringify(t[4]), t[5], t[6], t[7], t[8], t[9], t[10], t[11], t[12]]
      });
    }

    const mariaWordProgress = {};
    ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w13', 'w12', 'w14', 'w20'].forEach((wid) => {
      mariaWordProgress[wid] = { box: 5, mastered: true };
    });
    mariaWordProgress.w10 = { box: 3, mastered: false };

    const userSql = 'INSERT INTO users (id, name, username, password_hash, avatar, role, xp, completed_tasks, attempts, word_progress, badges, streak, last_active_day, daily_xp, daily_day, has_perfect_test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
    seedStmts.push({ sql: userSql, args: ['u_teacher', 'Учитель', 'teacher', defaultHash, '🧑‍🏫', 'teacher', 0, '[]', '{}', '{}', '[]', 0, '', 0, today, 0, yesterday] });
    seedStmts.push({ sql: userSql, args: ['u_maria', 'Мария', 'maria', defaultHash, '🦊', 'student', 320, JSON.stringify(['t1', 't2', 't3', 't4', 't7']), JSON.stringify({ t1: 1, t2: 1, t3: 1, t4: 1, t7: 1 }), JSON.stringify(mariaWordProgress), JSON.stringify(['first_step', 'excellent', 'vocab_10', 'marathon']), 4, yesterday, 0, today, 0, yesterday] });
    seedStmts.push({ sql: userSql, args: ['u_ivan', 'Иван', 'ivan', defaultHash, '🐼', 'student', 150, JSON.stringify(['t1', 't2', 't4']), JSON.stringify({ t1: 1, t2: 1, t4: 2 }), JSON.stringify({ w1: { box: 5, mastered: true }, w2: { box: 3, mastered: false }, w13: { box: 2, mastered: false } }), JSON.stringify(['first_step']), 2, yesterday, 0, today, 0, yesterday] });
    seedStmts.push({ sql: userSql, args: ['u_alex', 'Алекс', 'alex', defaultHash, '🐸', 'student', 60, JSON.stringify(['t1']), JSON.stringify({ t1: 1 }), '{}', JSON.stringify(['first_step']), 1, yesterday, 0, today, 0, yesterday] });

    seedStmts.push({
      sql: 'INSERT INTO submissions (id, task_id, user_id, answer, status, comment, created_at, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      args: ['s1', 't12', 'u_ivan', 'I am going to visit my grandmother. I am going to swim in the river. I am going to read three books.', 'pending', '', new Date(Date.now() - 86400000).toISOString(), null]
    });

    seedStmts.push({
      sql: 'INSERT INTO settings (key, value) VALUES (?, ?)',
      args: ['app', JSON.stringify({ theme: 'paper', sound: true, dailyGoal: 30 })]
    });

    await db.batch(seedStmts);
  } else {
    // Backfill demo credentials on existing databases if username/password_hash are empty
    const demoLogins = [
      ['u_teacher', 'teacher'],
      ['u_maria', 'maria'],
      ['u_ivan', 'ivan'],
      ['u_alex', 'alex']
    ];
    for (const [id, uname] of demoLogins) {
      const row = await db.queryGet('SELECT id, username, password_hash FROM users WHERE id = ?', [id]);
      if (row && (!row.username || !row.password_hash)) {
        await db.execute(
          'UPDATE users SET username = ?, password_hash = ? WHERE id = ?',
          [row.username || uname, row.password_hash || hashPassword('123456'), id]
        );
      }
    }
  }
}

/* ============================================================================
   Serialization & Scoped Queries
   ============================================================================ */
function mapUserRow(r) {
  return {
    id: r.id,
    name: r.name,
    username: r.username || '',
    avatar: r.avatar,
    role: r.role,
    xp: Number(r.xp) || 0,
    completedTasks: JSON.parse(r.completed_tasks || '[]'),
    attempts: JSON.parse(r.attempts || '{}'),
    wordProgress: JSON.parse(r.word_progress || '{}'),
    badges: JSON.parse(r.badges || '[]'),
    streak: Number(r.streak) || 0,
    lastActiveDay: r.last_active_day || '',
    dailyXp: Number(r.daily_xp) || 0,
    dailyDay: r.daily_day || '',
    hasPerfectTest: Boolean(r.has_perfect_test),
    createdAt: r.created_at || ''
  };
}

function mapPublicStudentRow(r) {
  return {
    id: r.id,
    name: r.name,
    avatar: r.avatar,
    role: r.role,
    xp: Number(r.xp) || 0,
    completedTasks: JSON.parse(r.completed_tasks || '[]'),
    wordProgress: JSON.parse(r.word_progress || '{}')
  };
}

function mapTaskRow(r) {
  return {
    id: r.id,
    type: r.type,
    question: r.question,
    options: JSON.parse(r.options || '[]'),
    answers: JSON.parse(r.answers || '[]'),
    hint: r.hint || '',
    category: r.category,
    difficulty: Number(r.difficulty) || 1,
    xp: Number(r.xp) || 10,
    isExtra: Boolean(r.is_extra),
    minLevel: Number(r.min_level) || 1,
    requiresReview: Boolean(r.requires_review),
    order: Number(r.sort_order) || 0
  };
}

function mapSubRow(r) {
  return {
    id: r.id,
    taskId: r.task_id,
    userId: r.user_id,
    answer: r.answer,
    status: r.status,
    comment: r.comment || '',
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at
  };
}

async function getAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const session = await db.queryGet('SELECT * FROM sessions WHERE token = ?', [token]);
  if (!session) return null;
  if (session.expires_at && new Date(session.expires_at).getTime() < Date.now()) {
    await db.execute('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }

  const userRow = await db.queryGet('SELECT * FROM users WHERE id = ?', [session.user_id]);
  return userRow ? { token, user: mapUserRow(userRow) } : null;
}

async function createSessionForUser(userId) {
  const token = generateToken();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  await db.execute(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, userId, now, expiresAt]
  );
  return token;
}

async function getScopedBootstrapData(authUser) {
  const [userRows, words, taskRows, subRows, settingsRow] = await Promise.all([
    db.queryAll('SELECT * FROM users'),
    db.queryAll('SELECT * FROM words'),
    db.queryAll('SELECT * FROM tasks ORDER BY sort_order ASC'),
    authUser.role === 'teacher'
      ? db.queryAll('SELECT * FROM submissions')
      : db.queryAll('SELECT * FROM submissions WHERE user_id = ?', [authUser.id]),
    db.queryGet('SELECT value FROM settings WHERE key = ?', ['app'])
  ]);

  const users = authUser.role === 'teacher'
    ? userRows.map(mapUserRow)
    : userRows.map((r) => (r.id === authUser.id ? mapUserRow(r) : mapPublicStudentRow(r)));

  return {
    currentUser: authUser,
    users,
    words,
    tasks: taskRows.map(mapTaskRow),
    submissions: subRows.map(mapSubRow),
    settings: settingsRow ? JSON.parse(settingsRow.value) : { theme: 'paper', sound: true, dailyGoal: 30 }
  };
}

function buildUpdateOwnUserStmt(u) {
  return {
    sql: `UPDATE users SET
      name = ?, avatar = ?, xp = ?, completed_tasks = ?, attempts = ?,
      word_progress = ?, badges = ?, streak = ?, last_active_day = ?,
      daily_xp = ?, daily_day = ?, has_perfect_test = ?
      WHERE id = ?`,
    args: [
      u.name, u.avatar || '🦊', Number(u.xp) || 0,
      JSON.stringify(u.completedTasks || []), JSON.stringify(u.attempts || {}),
      JSON.stringify(u.wordProgress || {}), JSON.stringify(u.badges || []),
      Number(u.streak) || 0, u.lastActiveDay || '',
      Number(u.dailyXp) || 0, u.dailyDay || dateKey(0),
      u.hasPerfectTest ? 1 : 0, u.id
    ]
  };
}

function buildTeacherReplaceUsersStmts(users, existingRows) {
  const existingMap = new Map(existingRows.map((r) => [r.id, r]));
  const stmts = [{ sql: 'DELETE FROM users' }];
  const sql = 'INSERT INTO users (id, name, username, password_hash, avatar, role, xp, completed_tasks, attempts, word_progress, badges, streak, last_active_day, daily_xp, daily_day, has_perfect_test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  for (const u of users) {
    const prev = existingMap.get(u.id);
    stmts.push({
      sql,
      args: [
        u.id, u.name, u.username || (prev && prev.username) || u.id,
        (prev && prev.password_hash) || hashPassword('123456'),
        u.avatar || '🦊', u.role || 'student', Number(u.xp) || 0,
        JSON.stringify(u.completedTasks || []), JSON.stringify(u.attempts || {}),
        JSON.stringify(u.wordProgress || {}), JSON.stringify(u.badges || []),
        Number(u.streak) || 0, u.lastActiveDay || '', Number(u.dailyXp) || 0,
        u.dailyDay || dateKey(0), u.hasPerfectTest ? 1 : 0, u.createdAt || dateKey(0)
      ]
    });
  }
  return stmts;
}

function buildReplaceTasksStmts(tasks) {
  const stmts = [{ sql: 'DELETE FROM tasks' }];
  const sql = 'INSERT INTO tasks (id, type, question, options, answers, hint, category, difficulty, xp, is_extra, min_level, requires_review, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  tasks.forEach((t, idx) => {
    stmts.push({
      sql,
      args: [
        t.id, t.type, t.question, JSON.stringify(t.options || []), JSON.stringify(t.answers || []),
        t.hint || '', t.category || 'Grammar', Number(t.difficulty) || 1, Number(t.xp) || 10,
        t.isExtra ? 1 : 0, Number(t.minLevel) || 1, t.requiresReview ? 1 : 0, Number(t.order) || idx + 1
      ]
    });
  });
  return stmts;
}

function buildReplaceWordsStmts(words) {
  const stmts = [{ sql: 'DELETE FROM words' }];
  const sql = 'INSERT INTO words (id, word, translation, category, difficulty) VALUES (?, ?, ?, ?, ?)';
  for (const w of words) {
    stmts.push({ sql, args: [w.id, w.word, w.translation, w.category || 'General', Number(w.difficulty) || 1] });
  }
  return stmts;
}

function buildReplaceSubmissionsStmts(subs) {
  const stmts = [{ sql: 'DELETE FROM submissions' }];
  const sql = 'INSERT INTO submissions (id, task_id, user_id, answer, status, comment, created_at, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
  for (const s of subs) {
    stmts.push({
      sql,
      args: [s.id, s.taskId, s.userId, s.answer, s.status || 'pending', s.comment || '', s.createdAt || new Date().toISOString(), s.reviewedAt || null]
    });
  }
  return stmts;
}

/* ============================================================================
   HTTP Server & REST API
   ============================================================================ */
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const BLOCKED_FILES = new Set(['.env', '.env.example', 'server.js', 'migrate-to-turso.js', 'schema.sql']);

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.searchParams.get('__path') || url.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      await db.queryGet('SELECT 1 AS ok');
      return sendJson(res, 200, {
        ok: true,
        engine: db.engine,
        location: USE_TURSO ? TURSO_URL.replace(/\/\/.*@/, '//***@') : DB_PATH
      });
    }

    // Auth Endpoints
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = body.role === 'teacher' ? 'teacher' : 'student';
      const avatar = String(body.avatar || '🦊');

      if (name.length < 2 || name.length > 24) {
        return sendJson(res, 400, { error: 'Имя должно быть от 2 до 24 символов' });
      }
      if (!/^[a-z0-9_.-]{3,24}$/i.test(username)) {
        return sendJson(res, 400, { error: 'Логин: 3–24 символа (латиница, цифры, _ . -)' });
      }
      if (password.length < 4) {
        return sendJson(res, 400, { error: 'Пароль должен быть не короче 4 символов' });
      }

      const existing = await db.queryGet('SELECT id FROM users WHERE LOWER(username) = ?', [username]);
      if (existing) {
        return sendJson(res, 409, { error: 'Этот логин уже занят' });
      }

      const userId = uid('u');
      const today = dateKey(0);
      const pwHash = hashPassword(password);

      await db.execute(
        'INSERT INTO users (id, name, username, password_hash, avatar, role, xp, completed_tasks, attempts, word_progress, badges, streak, last_active_day, daily_xp, daily_day, has_perfect_test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, name, username, pwHash, avatar, role, 0, '[]', '{}', '{}', '[]', 0, '', 0, today, 0, today]
      );

      const token = await createSessionForUser(userId);
      const userRow = await db.queryGet('SELECT * FROM users WHERE id = ?', [userId]);
      return sendJson(res, 201, { token, user: mapUserRow(userRow) });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!username || !password) {
        return sendJson(res, 400, { error: 'Введите логин и пароль' });
      }

      const userRow = await db.queryGet('SELECT * FROM users WHERE LOWER(username) = ?', [username]);
      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        return sendJson(res, 401, { error: 'Неверный логин или пароль' });
      }

      const token = await createSessionForUser(userRow.id);
      return sendJson(res, 200, { token, user: mapUserRow(userRow) });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const auth = await getAuthUser(req);
      if (auth) {
        await db.execute('DELETE FROM sessions WHERE token = ?', [auth.token]);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const auth = await getAuthUser(req);
      if (!auth) return sendJson(res, 401, { error: 'Требуется авторизация' });
      return sendJson(res, 200, { user: auth.user });
    }

    // Protected Data Endpoints
    if (pathname === '/api/bootstrap' && req.method === 'GET') {
      const auth = await getAuthUser(req);
      if (!auth) return sendJson(res, 401, { error: 'Требуется авторизация' });
      return sendJson(res, 200, await getScopedBootstrapData(auth.user));
    }

    if (pathname === '/api/sync' && req.method === 'POST') {
      const auth = await getAuthUser(req);
      if (!auth) return sendJson(res, 401, { error: 'Требуется авторизация' });

      const body = await readJsonBody(req);
      const stmts = [];

      if (auth.user.role === 'teacher') {
        if (Array.isArray(body.users)) {
          const existingRows = await db.queryAll('SELECT id, username, password_hash FROM users');
          stmts.push(...buildTeacherReplaceUsersStmts(body.users, existingRows));
        }
        if (Array.isArray(body.tasks)) stmts.push(...buildReplaceTasksStmts(body.tasks));
        if (Array.isArray(body.words)) stmts.push(...buildReplaceWordsStmts(body.words));
        if (Array.isArray(body.submissions)) stmts.push(...buildReplaceSubmissionsStmts(body.submissions));
        if (body.settings && typeof body.settings === 'object') {
          stmts.push({
            sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
            args: ['app', JSON.stringify(body.settings)]
          });
        }
      } else {
        // Student: only allowed to update their own profile & their own submissions & settings
        if (Array.isArray(body.users)) {
          const own = body.users.find((u) => u.id === auth.user.id);
          if (own) stmts.push(buildUpdateOwnUserStmt(own));
        }
        if (Array.isArray(body.submissions)) {
          stmts.push({ sql: 'DELETE FROM submissions WHERE user_id = ?', args: [auth.user.id] });
          const subSql = 'INSERT INTO submissions (id, task_id, user_id, answer, status, comment, created_at, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
          for (const s of body.submissions.filter((x) => x.userId === auth.user.id)) {
            stmts.push({
              sql: subSql,
              args: [s.id, s.taskId, auth.user.id, s.answer, s.status || 'pending', s.comment || '', s.createdAt || new Date().toISOString(), s.reviewedAt || null]
            });
          }
        }
        if (body.settings && typeof body.settings === 'object') {
          stmts.push({
            sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
            args: ['app', JSON.stringify(body.settings)]
          });
        }
      }

      if (stmts.length > 0) await db.batch(stmts);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'API endpoint not found' });
    }

    const STATIC_MAP = {
      '/': path.join(ROOT_DIR, 'index.html'),
      '/index.html': path.join(ROOT_DIR, 'index.html'),
      '/style.css': path.join(ROOT_DIR, 'style.css'),
      '/script.js': path.join(ROOT_DIR, 'script.js')
    };

    const mappedPath = STATIC_MAP[pathname];
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const baseName = path.basename(relPath);
    const safePath = mappedPath || path.normalize(path.join(ROOT_DIR, relPath));
    if (!safePath.startsWith(ROOT_DIR) || safePath.endsWith('.db') || BLOCKED_FILES.has(baseName)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    fs.readFile(safePath, (err, content) => {
      if (err) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(safePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
}

let readyPromise = null;
function ensureReady() {
  if (!readyPromise) {
    readyPromise = initSchemaAndSeed();
  }
  return readyPromise;
}

if (require.main === module) {
  const server = http.createServer(handleRequest);
  ensureReady()
    .then(() => {
      server.listen(PORT, () => {
        console.log(`English Tutor Hub server running at http://localhost:${PORT} (engine: ${db.engine})`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize database:', err);
      process.exit(1);
    });
}

async function vercelHandler(req, res) {
  await ensureReady();
  return handleRequest(req, res);
}
vercelHandler.handleRequest = handleRequest;
vercelHandler.ensureReady = ensureReady;

module.exports = vercelHandler;
