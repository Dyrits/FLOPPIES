// Cover art drawn for the captures, so no publisher's artwork ends up in the repository.
const { readFileSync } = require('node:fs');

const FONT = readFileSync(require.resolve('@fontsource/fredoka/files/fredoka-latin-600-normal.woff2')).toString('base64');
// [sky, shape, land, ink]
const PALETTES = [
  ['#1d3557', '#f4a261', '#0b1e36', '#f1faee'], ['#e4572e', '#ffc914', '#6b1f14', '#fff8e8'], ['#0f766e', '#f9e0a8', '#08403c', '#ffffff'],
  ['#f2b705', '#e4572e', '#3a2d00', '#1b1500'], ['#7a4ea8', '#f7a8c4', '#341f52', '#ffffff'], ['#d8e2dc', '#e07a5f', '#3d405b', '#23253a'],
  ['#264653', '#2a9d8f', '#e9c46a', '#ffffff'], ['#b23a48', '#fcb9b2', '#461220', '#fff4f2'], ['#3a86ff', '#ffffff', '#0a2a66', '#ffffff'],
  ['#2b2d42', '#ef233c', '#11121c', '#edf2f4'], ['#f1e3d3', '#17696a', '#c8553d', '#1f2a2a'], ['#14213d', '#fca311', '#000000', '#ffffff'],
];
const hash = (text) => [...text].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 7);
const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.codePointAt(0)};`);

const SCENES = [
  // Sun over water.
  (p, r) => `<circle cx="${70 + r(60)}" cy="${150 + r(30)}" r="${42 + r(22)}" fill="${p[1]}"/><path d="M0 210Q50 ${192 + r(20)} 100 210T200 210V300H0Z" fill="${p[2]}"/>${[232, 252, 272].map((y) => `<path d="M${20 + r(60)} ${y}h${40 + r(60)}" stroke="${p[1]}" stroke-width="3" opacity=".6"/>`).join('')}`,
  // City at night.
  (p, r) => `<circle cx="${40 + r(120)}" cy="${110 + r(30)}" r="${20 + r(14)}" fill="${p[1]}"/>${Array.from({ length: 7 }, (_, i) => { const h = 60 + r(100), x = i * 29 - 2; return `<rect x="${x}" y="${300 - h}" width="31" height="${h}" fill="${p[2]}"/>${[0, 1, 2].map((k) => `<rect x="${x + 7 + r(14)}" y="${312 - h + k * 22 + r(8)}" width="5" height="8" fill="${p[1]}"/>`).join('')}`; }).join('')}`,
  // Peaks.
  (p, r) => `<circle cx="${50 + r(100)}" cy="${120 + r(30)}" r="${24 + r(16)}" fill="${p[1]}"/><path d="M-20 300L${50 + r(40)} ${150 + r(30)}L150 300Z" fill="${p[2]}" opacity=".75"/><path d="M60 300L${135 + r(40)} ${170 + r(40)}L230 300Z" fill="${p[2]}"/>`,
  // Ringed planet.
  (p, r) => { const cx = 90 + r(30), cy = 185 + r(20), a = -25 + r(50); return `${Array.from({ length: 22 }, () => `<circle cx="${r(200)}" cy="${80 + r(220)}" r="1.6" fill="${p[3]}" opacity=".7"/>`).join('')}<circle cx="${cx}" cy="${cy}" r="${46 + r(16)}" fill="${p[1]}"/><ellipse cx="${cx}" cy="${cy}" rx="92" ry="20" fill="none" stroke="${p[3]}" stroke-width="5" transform="rotate(${a} ${cx} ${cy})"/>`; },
  // A figure before a burst of light.
  (p, r) => { const turn = r(30); return `${Array.from({ length: 12 }, (_, i) => `<path d="M100 200L${100 + 260 * Math.cos((i * 30 + turn) * Math.PI / 180)} ${200 + 260 * Math.sin((i * 30 + turn) * Math.PI / 180)}L${100 + 260 * Math.cos((i * 30 + turn + 13) * Math.PI / 180)} ${200 + 260 * Math.sin((i * 30 + turn + 13) * Math.PI / 180)}Z" fill="${p[1]}" opacity=".55"/>`).join('')}<circle cx="100" cy="176" r="22" fill="${p[2]}"/><path d="M52 300Q60 ${204 + r(10)} 100 204T148 300Z" fill="${p[2]}"/>`; },
  // Moon and tower.
  (p, r) => `<circle cx="${110 + r(30)}" cy="${150 + r(30)}" r="${50 + r(18)}" fill="${p[1]}"/><path d="M${48 + r(20)} 300V${150 + r(30)}l14-26 14 26V300Z" fill="${p[2]}"/><path d="M0 300V${255 + r(20)}Q100 ${225 + r(30)} 200 ${262 + r(20)}V300Z" fill="${p[2]}"/>`,
];

/** One cover. Issues of a series share its scene and colours, and each is laid out a little differently. */
function cover(title, number = '') {
  const of = hash(title), palette = PALETTES[of % PALETTES.length];
  let seed = hash(`${title}#${number}`) || 1;
  const r = (n) => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed % (n + 1); };
  // Words, two or three to a masthead.
  const lines = title.split(/\s+/).reduce((all, word) => {
    const last = all.at(-1);
    if (last && (last + word).length < 12) all[all.length - 1] = `${last} ${word}`; else all.push(word);
    return all;
  }, []).slice(0, 3);
  const size = Math.min(30, Math.floor(290 / Math.max(...lines.map((l) => l.length), 8)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 200 300"><style>@font-face{font-family:F;src:url(data:font/woff2;base64,${FONT})}text{font-family:F,sans-serif}</style>
<rect width="200" height="300" fill="${palette[0]}"/>${SCENES[(of >>> 4) % SCENES.length](palette, r)}
${lines.map((line, i) => `<text x="100" y="${36 + i * (size + 2)}" font-size="${size}" text-anchor="middle" fill="${palette[3]}">${escape(line.toUpperCase())}</text>`).join('')}
${number ? `<rect x="10" y="268" width="${28 + String(number).length * 10}" height="22" rx="5" fill="${palette[3]}"/><text x="${24 + String(number).length * 5}" y="284" font-size="15" text-anchor="middle" fill="${palette[0]}">#${number}</text>` : ''}</svg>`;
}

module.exports = { cover };
