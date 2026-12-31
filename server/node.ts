import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { createApp, PACE } from './app.ts';
import { type Db, SCHEMA, type Statement } from './db.ts';

function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${SCHEMA}`);
  // Columns that older versions didn't have.
  for (const [table, column, type] of [['series', 'language', 'TEXT'], ['issues', 'title', "TEXT NOT NULL DEFAULT ''"], ['issues', 'skipped', 'INTEGER NOT NULL DEFAULT 0']] as const) {
    if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  return {
    prepare: (sql) => db.prepare(sql) as unknown as Statement,
    transaction(work) {
      db.exec('BEGIN');
      try {
        work();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

/** Floppies on a computer: SQLite in the data folder, and the built pages from `dist`. */
export function startNode({ data, dist = resolve('dist'), pace = PACE, ...options }: { data: string; dist?: string } & Omit<Parameters<typeof createApp>[0], 'db'>) {
  let timer: NodeJS.Timeout | undefined;
  /** When the timer goes off. */
  let at = Infinity;
  let running = false, woken = false;
  const wait = (ms: number) => {
    clearTimeout(timer);
    at = Date.now() + ms;
    timer = setTimeout(() => {
      [running, woken] = [true, false];
      void (app.locals.gather as () => Promise<number | null>)().catch((e: unknown) => { console.error(e); return null; }).then((next) => {
        [running, at] = [false, Infinity];
        const soon = woken ? Math.min(next ?? pace, pace) : next;
        if (soon !== null) wait(soon);
      });
    }, ms).unref();
  };
  // Work that is hours away is brought forward.
  const wake = () => {
    if (!pace) return;
    if (running) woken = true;
    else if (at > Date.now() + pace) wait(pace);
  };
  const app = createApp({ db: openDb(join(data, 'longbox.db')), pace, wake, ...options });
  wake();
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => void res.sendFile(join(dist, 'index.html')));
  }
  return app;
}
