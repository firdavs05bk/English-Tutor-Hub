'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = __dirname;

function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile();

const TURSO_URL = process.env.TURSO_DATABASE_URL || '';
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN || '';
const DB_PATH = process.env.ETH_DB_PATH || path.join(ROOT_DIR, 'eth.db');

if (!TURSO_URL || !TURSO_TOKEN || TURSO_URL.includes('your-db-name')) {
  console.error('Ошибка: укажите реальные TURSO_DATABASE_URL и TURSO_AUTH_TOKEN в .env');
  process.exit(1);
}

if (!fs.existsSync(DB_PATH)) {
  console.error(`Локальная база ${DB_PATH} не найдена. Запустите server.js хотя бы один раз или используйте автоматический сид Turso при старте server.js.`);
  process.exit(1);
}

function encodeArg(val) {
  if (val === null || val === undefined) return { type: 'null' };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { type: 'integer', value: String(val) } : { type: 'float', value: val };
  }
  return { type: 'text', value: String(val) };
}

async function main() {
  const localDb = new DatabaseSync(DB_PATH);
  const schemaSql = fs.readFileSync(path.join(ROOT_DIR, 'schema.sql'), 'utf8');
  const stmts = schemaSql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sql) => ({ sql, args: [] }));

  const users = localDb.prepare('SELECT * FROM users').all();
  const words = localDb.prepare('SELECT * FROM words').all();
  const tasks = localDb.prepare('SELECT * FROM tasks').all();
  const submissions = localDb.prepare('SELECT * FROM submissions').all();
  const settings = localDb.prepare('SELECT * FROM settings').all();

  stmts.push({ sql: 'DELETE FROM users', args: [] });
  for (const u of users) {
    stmts.push({
      sql: 'INSERT INTO users (id, name, avatar, role, xp, completed_tasks, attempts, word_progress, badges, streak, last_active_day, daily_xp, daily_day, has_perfect_test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [u.id, u.name, u.avatar, u.role, u.xp, u.completed_tasks, u.attempts, u.word_progress, u.badges, u.streak, u.last_active_day, u.daily_xp, u.daily_day, u.has_perfect_test, u.created_at]
    });
  }

  stmts.push({ sql: 'DELETE FROM words', args: [] });
  for (const w of words) {
    stmts.push({
      sql: 'INSERT INTO words (id, word, translation, category, difficulty) VALUES (?, ?, ?, ?, ?)',
      args: [w.id, w.word, w.translation, w.category, w.difficulty]
    });
  }

  stmts.push({ sql: 'DELETE FROM tasks', args: [] });
  for (const t of tasks) {
    stmts.push({
      sql: 'INSERT INTO tasks (id, type, question, options, answers, hint, category, difficulty, xp, is_extra, min_level, requires_review, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [t.id, t.type, t.question, t.options, t.answers, t.hint, t.category, t.difficulty, t.xp, t.is_extra, t.min_level, t.requires_review, t.sort_order]
    });
  }

  stmts.push({ sql: 'DELETE FROM submissions', args: [] });
  for (const s of submissions) {
    stmts.push({
      sql: 'INSERT INTO submissions (id, task_id, user_id, answer, status, comment, created_at, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      args: [s.id, s.task_id, s.user_id, s.answer, s.status, s.comment, s.created_at, s.reviewed_at]
    });
  }

  for (const st of settings) {
    stmts.push({
      sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      args: [st.key, st.value]
    });
  }

  const pipelineUrl = `${TURSO_URL.replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '')}/v2/pipeline`;
  const requests = stmts.map((s) => ({
    type: 'execute',
    stmt: { sql: s.sql, args: s.args.map(encodeArg) }
  }));
  requests.push({ type: 'close' });

  const res = await fetch(pipelineUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TURSO_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requests })
  });

  if (!res.ok) {
    throw new Error(`Turso HTTP ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const errItem = (data.results || []).find((r) => r.type === 'error');
  if (errItem) {
    throw new Error(errItem.error.message);
  }

  console.log(`Миграция в Turso завершена: ${users.length} пользователей, ${words.length} слов, ${tasks.length} заданий, ${submissions.length} работ.`);
}

main().catch((err) => {
  console.error('Ошибка миграции в Turso:', err.message);
  process.exit(1);
});
