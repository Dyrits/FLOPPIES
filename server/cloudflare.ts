import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import { handleAsNodeRequest } from 'cloudflare:node';
import type { DurableObjectNamespace, DurableObjectState, Fetcher, Request, Response as CloudflareResponse, SqlStorage } from '@cloudflare/workers-types';
import { createApp, PACE } from './app.ts';
import { COLUMNS, type Db, prepareDb, type Row, type Value } from './db.ts';

interface Env {
  LONGBOX: DurableObjectNamespace; ASSETS: Fetcher;
  LONGBOX_PASSWORD?: string; METRON_TOKEN?: string; METRON_USERNAME?: string; METRON_PASSWORD?: string; GCD_USERNAME?: string; GCD_PASSWORD?: string;
  /** Only the tests set these, to stand in for the real services. */
  METRON_URL?: string; GCD_URL?: string; PACE?: string;
}

/** A Durable Object's SQLite answers at once, like the one in Node. Only the calls and the binary values differ. */
function openDb({ sql, transactionSync }: { sql: SqlStorage; transactionSync: (work: () => void) => void }): Db {
  const run = (query: string, values: Value[]) =>
    sql.exec<Record<string, string | number | null | ArrayBuffer>>(query, ...values.map((v) => (v instanceof Uint8Array ? v.slice().buffer : v))).toArray()
      .map((row): Row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof ArrayBuffer ? new Uint8Array(v) : v])));
  prepareDb((query) => void sql.exec(query), (table) => sql.exec(COLUMNS, table).toArray().map((c) => String(c.name)));
  return {
    transaction: transactionSync,
    prepare: (query) => ({
      get: (...values) => run(query, values)[0],
      all: (...values) => run(query, values),
      run(...values) {
        run(query, values);
        return run('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid', [])[0] as { changes: number; lastInsertRowid: number };
      },
    }),
  };
}

// Express expects a Node server. This one has no real port: the number only connects it to handleAsNodeRequest.
const PORT = 4747;
let app: RequestListener;
createServer((req, res) => app(req, res)).listen(PORT);

/**
 * The whole app and its database, in a single place. One at a time is what a personal log needs: requests to the comics
 * database stay spaced out, and nothing is ever read from an outdated copy.
 */
// The class, the cookie and the object keep the name the app had first: Cloudflare finds your log by it.
export class Longbox {
  #storage: DurableObjectState['storage'];
  #gather: () => Promise<number | null>;
  constructor({ storage }: DurableObjectState, env: Env) {
    this.#storage = storage;
    const pace = Number(env.PACE ?? PACE);
    const made = createApp({
      pace,
      // An alarm goes off even when nobody has the app open.
      wake: () => void (pace && this.#alarmBy(Date.now() + pace)),
      db: openDb({ sql: storage.sql, transactionSync: (work) => storage.transactionSync(work) }),
      metron: { token: env.METRON_TOKEN, username: env.METRON_USERNAME, password: env.METRON_PASSWORD, ...(env.METRON_URL && { base: env.METRON_URL }) },
      gcd: { username: env.GCD_USERNAME, password: env.GCD_PASSWORD, ...(env.GCD_URL && { base: env.GCD_URL }) },
    });
    app = made;
    this.#gather = made.gather;
  }
  /** Sets the alarm, unless it already goes off sooner. */
  async #alarmBy(time: number) {
    const set = await this.#storage.getAlarm();
    if (set === null || set > time) await this.#storage.setAlarm(time);
  }
  async alarm() {
    const next = await this.#gather();
    if (next !== null) await this.#alarmBy(Date.now() + next);
  }
  fetch(request: Request) {
    return handleAsNodeRequest(PORT, request);
  }
}

const page = (message: string, form: boolean, status: number) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Floppies</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='3 1.5 19 21'%3E%3Cpath d='M4 4.2Q4 3 5.2 3H17q1.2 0 1.2 1.2v8.3c0 4.2-3 8.5-7.5 8.5H5.2Q4 21 4 19.8z' fill='%23e4572e'/%3E%3Cpath d='M20.5 12.5c0 4.700-4.3 8.5-9.8 8.5 2.700-1.5 2.3-4.600 1.900-7 2.400.9 5.900.7 7.900-1.5z' fill='%23f2b705'/%3E%3Cpath d='M6.700 7v2.600M6.700 14v2.600' stroke='%23fff' stroke-width='1.3' stroke-linecap='round'/%3E%3C/svg%3E">
<style>:root{color-scheme:light dark}body{font:17px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0 24px;background:light-dark(#f8f8f3,#151513);color:light-dark(#111,#f3f3ee)}
main{width:min(340px,100%)}h1{margin:8px 0 0}form{display:grid;gap:12px}input,button{font:inherit;padding:12px 18px;border-radius:99px;border:1px solid #8886}button{border:0;background:light-dark(#111,#f3f3ee);color:light-dark(#fff,#111);font-weight:600;cursor:pointer}</style>
<main><svg viewBox="3 1.5 19 21" width="56" aria-hidden="true"><path d="M4 4.2Q4 3 5.2 3H17q1.2 0 1.2 1.2v8.3c0 4.2-3 8.5-7.5 8.5H5.2Q4 21 4 19.8z" fill="#e4572e"/><path d="M20.5 12.5c0 4.700-4.3 8.5-9.8 8.5 2.700-1.5 2.3-4.600 1.900-7 2.400.9 5.900.7 7.900-1.5z" fill="#f2b705"/><path d="M6.700 7v2.600M6.700 14v2.600" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/></svg><h1>Floppies</h1><p>${message}</p>${form ? '<form method="post" action="/login"><input type="text" name="username" value="longbox" autocomplete="username" hidden><input type="password" name="password" aria-label="Password" autocomplete="current-password" required autofocus><button>Open</button></form>' : ''}</main></html>`,
{ status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'" } });

const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** Anyone can find the address, so nothing is served without the password, not even the empty pages. */
export default {
  async fetch(request: Request, env: Env): Promise<Response | CloudflareResponse> {
    const url = new URL(request.url);
    const password = env.LONGBOX_PASSWORD ?? '';
    if (password.length < 12) return page('Floppies is waiting for a password. Set LONGBOX_PASSWORD to at least 12 characters, as the README explains.', false, 503);

    // Changing the password changes the key, which signs every device out.
    const key = createHmac('sha256', password).update('longbox').digest('hex');
    if (url.pathname === '/login' && request.method === 'POST') {
      const given = (await request.formData().catch(() => null))?.get('password');
      if (typeof given !== 'string' || !same(given, password)) return page('That password is not right.', true, 401);
      return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': `longbox=${key}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` } });
    }
    const cookie = /(?:^|;\s*)longbox=([^;]+)/.exec(request.headers.get('Cookie') ?? '')?.[1] ?? '';
    const data = /^\/(api|covers)(\/|$)/.test(url.pathname);
    if (!same(cookie, key)) return data ? Response.json({ error: 'You are signed out. Reload the page to sign in.' }, { status: 401 }) : page('Enter your password.', true, 401);
    if (url.pathname === '/login') return new Response(null, { status: 303, headers: { Location: '/' } });
    return data ? env.LONGBOX.get(env.LONGBOX.idFromName('longbox')).fetch(request) : env.ASSETS.fetch(request);
  },
};
