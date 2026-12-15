import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

let database: DatabaseSync | undefined;
export function alertDb() {
  if (database) return database;
  const file = resolve(process.env.ALERT_DB_PATH || ".data/beeline.sqlite");
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS watches (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device TEXT NOT NULL, wallet TEXT NOT NULL,
      mint TEXT NOT NULL, symbol TEXT NOT NULL, mode TEXT NOT NULL, value TEXT NOT NULL,
      baseline TEXT NOT NULL, target TEXT NOT NULL, upper TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0,
      checked_at INTEGER, UNIQUE(device,wallet,mint)
    );
    CREATE TABLE IF NOT EXISTS loan_watches (
      id INTEGER PRIMARY KEY AUTOINCREMENT, device TEXT NOT NULL, wallet TEXT NOT NULL, position INTEGER NOT NULL,
      threshold INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 0, checked_at INTEGER, UNIQUE(device,wallet,position)
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, device TEXT NOT NULL, wallet TEXT NOT NULL, mint TEXT NOT NULL,
      symbol TEXT NOT NULL, message TEXT NOT NULL, observed_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alert_events_wallet ON events(device,wallet,id);
    CREATE TABLE IF NOT EXISTS delivery (
      event_id INTEGER PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS channels (
      device TEXT PRIMARY KEY, push TEXT, email TEXT, pending_email TEXT, verification TEXT,
      verify_until INTEGER
    );
    CREATE TABLE IF NOT EXISTS leases (name TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  `);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!db.prepare("PRAGMA table_info(watches)").all().some(column => column.name === "upper")) {
      db.exec("ALTER TABLE watches ADD COLUMN upper TEXT NOT NULL DEFAULT ''");
    }
    const additions = [
      ["watches", "sell_low", 100], ["watches", "sell_high", 25], ["events", "sell_percent", 0],
    ] as const;
    for (const [table, column, fallback] of additions) {
      if (!db.prepare("PRAGMA table_info(" + table + ")").all().some(field => field.name === column)) {
        db.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " INTEGER NOT NULL DEFAULT " + fallback);
      }
    }
    if (!db.prepare("PRAGMA table_info(events)").all().some(field => field.name === "observed_price")) {
      db.exec("ALTER TABLE events ADD COLUMN observed_price TEXT");
    }
    const destinations = [["watches", "receive_low"], ["watches", "receive_high"], ["events", "receive_mint"]] as const;
    for (const [table, column] of destinations) {
      if (!db.prepare("PRAGMA table_info(" + table + ")").all().some(field => field.name === column)) {
        db.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " TEXT NOT NULL DEFAULT ''");
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  database = db;
  return db;
}
export function rows<T>(sql: string, ...args: SQLInputValue[]) {
  return alertDb().prepare(sql).all(...args) as unknown as T[];
}
export function row<T>(sql: string, ...args: SQLInputValue[]) {
  return alertDb().prepare(sql).get(...args) as unknown as T | undefined;
}
export function run(sql: string, ...args: SQLInputValue[]) {
  return alertDb().prepare(sql).run(...args);
}
export function transaction<T>(fn: () => T) {
  const db = alertDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
