// SQLite store on the phone. Rows hold only ciphertext (see crypto.ts); the database file is also
// excluded from Android backups (allowBackup=false in app.json).
import * as SQLite from "expo-sqlite";
import type { Row, Store } from "./store";

let db: SQLite.SQLiteDatabase | null = null;

function conn() {
  if (!db) {
    db = SQLite.openDatabaseSync("kosh.db");
    db.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY NOT NULL, updatedAt INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 0, blob TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS records_dirty ON records(dirty);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    `);
  }
  return db;
}

export const sqliteStore: Store = {
  async getMeta(key) {
    const r = await conn().getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
    return r ? JSON.parse(r.value) : null;
  },
  async setMeta(key, value) {
    await conn().runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, JSON.stringify(value));
  },
  async delMeta(key) {
    await conn().runAsync("DELETE FROM meta WHERE key = ?", key);
  },
  async get(id) {
    return (await conn().getFirstAsync<Row>("SELECT * FROM records WHERE id = ?", id)) || null;
  },
  async put(r) {
    await conn().runAsync(
      "INSERT OR REPLACE INTO records (id, updatedAt, deleted, dirty, blob) VALUES (?, ?, ?, ?, ?)",
      r.id, r.updatedAt, r.deleted, r.dirty, r.blob,
    );
  },
  async putMany(rows) {
    const c = conn();
    await c.withTransactionAsync(async () => {
      for (const r of rows)
        await c.runAsync("INSERT OR REPLACE INTO records (id, updatedAt, deleted, dirty, blob) VALUES (?, ?, ?, ?, ?)", r.id, r.updatedAt, r.deleted, r.dirty, r.blob);
    });
  },
  async all() {
    return conn().getAllAsync<Row>("SELECT * FROM records");
  },
  async records() {
    return conn().getAllAsync<Row>("SELECT * FROM records WHERE deleted = 0 AND substr(id, 1, 2) <> 'p_'");
  },
  async dirty() {
    return conn().getAllAsync<Row>("SELECT * FROM records WHERE dirty = 1");
  },
  async markClean(id, updatedAt) {
    await conn().runAsync("UPDATE records SET dirty = 0 WHERE id = ? AND updatedAt = ?", id, updatedAt);
  },
  async wipe() {
    conn().execSync("DELETE FROM records; DELETE FROM meta;");
  },
};
