import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finder } from '../web/src/find.ts';

const story = (title: string, issues: string[], more: object = {}) => ({ lane: 'm', also: [], section: 0, title, by: '', about: '', how: '', year: null, issues, ...more });
const search = finder([
  story('Avengers, Infinity', ['Avengers (2013) by Jonathan Hickman #14–23 (2013)', 'Infinity (2013) by Jonathan Hickman #1–6 (2013)'], { about: 'The Avengers leave for space, and Thanos comes to Earth.' }),
  story('Ultimate Spider-Man, Power and Responsibility', ['Ultimate Spider-Man (2000) by Brian Michael Bendis #1–7 (2000–01)'], { lane: 'u', by: 'Brian Michael Bendis, Mark Bagley', section: 1 }),
  story('Thanos Wins', ['Thanos (2016) by Donny Cates #13–18 (2017–18)'], { also: ['u'] }),
  story('Harleen', ['Harleen (2019) by Stjepan Šejić #1–3 (2019)']),
], { lanes: [{ key: 'm', name: 'Earth-616' }, { key: 'u', name: 'Earth-1610 Ultimate' }], sections: [{ title: 'Heroes Reborn' }, { title: 'The Ultimate Universe' }] });

test('a story is found by any of its words, the start of one, or without its hyphen', () => {
  for (const q of ['spider-man', 'spiderman', 'Spider Man', 'bend', 'bagley', 'the ultimate universe', 'earth-1610 spider']) assert.equal(search(q)[1], 2, q);
  assert.deepEqual(search('sejic'), [0, 0, 0, 2]);
  assert.deepEqual(search('1610'), [0, 2, 2, 0]);
  assert.deepEqual(search('batman'), [0, 0, 0, 0]);
});

test('years, and issues with or without a number sign', () => {
  assert.deepEqual(search('2001'), [0, 2, 0, 0]);
  assert.deepEqual(search('#15'), [2, 0, 2, 0]);
  assert.deepEqual(search('avengers 23'), [2, 0, 0, 0]);
  assert.deepEqual(search('avengers 24'), [0, 0, 0, 0]);
  assert.deepEqual(search('hickman 2013'), [2, 0, 0, 0]);
});

test('a word only in the description counts for less', () => assert.deepEqual(search('thanos'), [1, 0, 2, 0]));
