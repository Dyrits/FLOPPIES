import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { METRON } from '../server/metron.ts';
import { startNode } from '../server/node.ts';
import { CLOUDFLARE, startApp } from './fake.ts';

test('what is kept in memory is what a restart would read from the database', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const box = await startApp(0, true, data);
  const issue = (series: number, n: number) => ({ ref: String(METRON + series * 1000 + n) });
  const views = ['/api/series', '/api/timeline/marvel', '/api/timeline/dc', '/api/timeline/story/marvel-siege10', '/api/stats', `/api/series/${METRON + 130}`, `/api/series/${METRON + 101}`, '/api/export'];
  const compare = async (step: string) => {
    const other = startNode({ data, pace: 0, metron: { username: 'reader', password: 'secret', base: `${box.fake.base}/metron/api` }, gcd: { base: `${box.fake.base}/api/v2` } }).listen(0, '127.0.0.1');
    await new Promise((r) => other.once('listening', r));
    for (const v of views) {
      const fresh = await fetch(`http://127.0.0.1:${(other.address() as AddressInfo).port}${v}`);
      assert.deepEqual((await box.call('GET', v)).body, await fresh.json(), `${step}: ${v}`);
    }
    other.close();
    other.closeAllConnections();
  };
  const did = async (method: string, path: string, body?: unknown) => { const r = await box.call(method, path, body); assert.equal(r.status, 200, path); return r.body; };
  for (const id of [101, 130]) await did('GET', `/api/series/${METRON + id}`);
  await compare('two series');
  const first = await did('POST', '/api/reads', { items: [issue(130, 1), issue(130, 1), issue(101, 5)] });
  await compare('read, one of them twice');
  await did('PATCH', `/api/issues/${issue(130, 3).ref}`, { skipped: true });
  await did('GET', `/api/issues/${issue(130, 1).ref}`);
  await compare('skipped, and people known');
  const gone = await did('POST', '/api/reads/remove', { items: [issue(130, 1)] });
  await compare('unmarked');
  await did('POST', '/api/reads/undo', gone.undo);
  await compare('put back');
  await did('POST', '/api/reads/undo', first.undo);
  await did('PATCH', '/api/timeline/story/marvel-siege10', { reading: true });
  await did('PATCH', '/api/timeline/story/marvel-alias', { passed: true });
  await compare('a story started, another skipped');
  await did('PATCH', '/api/timeline/story/marvel-alias', { passed: false });
  await did('POST', `/api/series/${METRON + 130}/refresh`);
  assert.equal((await box.call('POST', '/api/reads', { items: [issue(130, 2), { ref: '99999' }] })).status, 404);
  await compare('refreshed, and a refused batch');
  box.close();
});
