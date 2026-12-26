// The only file that knows which database is used. To move to another one,
// write a new version of this file with the same four functions.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

  const run = (sql, ...values) => {
    const r = db.prepare(sql).run(...values);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  };
  return {
    all: async (sql, ...values) => db.prepare(sql).all(...values),
    get: async (sql, ...values) => db.prepare(sql).get(...values),
    run: async (sql, ...values) => run(sql, ...values),
    // Runs a list of [sql, ...values]. Either all of them are saved or none.
    batch: async (list) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = list.map((item) => run(...item));
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
