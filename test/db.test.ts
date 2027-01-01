import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { startNode } from '../server/node.ts';

test('a database from an older version gets the columns it lacks, and keeps what it holds', () => {
  const data = mkdtempSync(join(tmpdir(), 'floppies-old-'));
  try {
    const old = new DatabaseSync(join(data, 'longbox.db'));
    old.exec(`CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT NOT NULL, year INTEGER, year_end INTEGER, publisher TEXT, type TEXT, description TEXT,
        in_library INTEGER NOT NULL DEFAULT 0, hold TEXT, synced_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE issues (id INTEGER PRIMARY KEY, series_id INTEGER NOT NULL REFERENCES series(id), number TEXT NOT NULL, sort INTEGER NOT NULL, cover_date TEXT, store_date TEXT, image TEXT);
      INSERT INTO series (id, name, synced_at, updated_at) VALUES (1, 'Harbour Lights', 0, 0);
      INSERT INTO issues (id, series_id, number, sort) VALUES (1001, 1, '1', 0);`);
    old.close();
    startNode({ data, dist: join(data, 'none'), pace: 0 });
    const now = new DatabaseSync(join(data, 'longbox.db'));
    assert.deepEqual({ ...now.prepare('SELECT s.language, i.title, i.skipped, i.number FROM series s JOIN issues i ON i.series_id = s.id').get() }, { language: null, title: '', skipped: 0, number: '1' });
    now.close();
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});
