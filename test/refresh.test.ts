import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOUDFLARE, startApp } from './fake.ts';

const until = async (check: () => Promise<boolean>) => {
  for (let n = 0; n < 200; n++) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};
const age = (box: Awaited<ReturnType<typeof startApp>>, days: number) => box.db!.prepare('UPDATE series SET synced_at = ?').run(Date.now() - days * 86_400_000);

// These age the stored copies by hand, which only works on the database in this process.
const here = { skip: CLOUDFLARE && 'needs the database' };

test('a followed series gets its new issues on its own, unless you dropped it', here, async () => {
  const box = await startApp(0, false, undefined, 20);
  try {
    const total = async (id: number) => (await box.call('GET', `/api/series/${id}`)).body.issues.length;
    await box.call('GET', '/api/series/2');
    await box.call('GET', '/api/series/5');
    await box.call('POST', '/api/reads', { items: [{ ref: 2001 }, { ref: 5001 }] });
    await box.call('PATCH', '/api/series/5', { hold: 'dropped' });
    box.fake.state.more = { 2: 1, 5: 1 };
    age(box, 2);
    assert.ok(await until(async () => { await box.call('GET', '/api/series'); return (await total(2)) === 7; }));
    assert.equal(await total(5), 36);
    assert.equal((await box.call('GET', '/api/series/2')).body.issues[0].reads, 1, 'what you read stays read');
  } finally { box.close(); }
});

test('an issue new this week is there when you open its series', here, async () => {
  const box = await startApp();
  try {
    await box.call('GET', '/api/series/2');
    await box.call('POST', '/api/reads', { items: [{ ref: 2001 }] });
    // As if the copy was made two hours ago, before the sixth issue was listed.
    box.db!.prepare('DELETE FROM issues WHERE id = 2006').run();
    age(box, 2 / 24);
    assert.equal((await box.call('GET', '/api/series/2')).body.issues.length, 5);
    await box.call('GET', '/api/new?week=2026-W51');
    assert.equal((await box.call('GET', '/api/series/2')).body.issues.length, 6);
  } finally { box.close(); }
});
