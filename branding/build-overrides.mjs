// Writes the Hexline replacements for Firefox's fox artwork into overrides/ (run: node branding/build-overrides.mjs .).
// Outputs are committed, so builds do not need Node.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
const repo = process.argv[2];
const MPL = `<!-- This Source Code Form is subject to the terms of the Mozilla Public
   - License, v. 2.0. If a copy of the MPL was not distributed with this
   - file, You can obtain one at http://mozilla.org/MPL/2.0/. -->\n`;
const out = (rel, svg) => { const p = join(repo, 'overrides', rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, MPL + svg.trim() + '\n'); };
const f = n => +n.toFixed(2);
// Pointy-top hexagon points.
const hex = (cx, cy, r) => [-90, -30, 30, 90, 150, 210].map(a => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)]);
// Hexagon path with slightly rounded corners (quadratic corners).
function hexPath(cx, cy, r, round = 0.18) {
  const p = hex(cx, cy, r); let d = '';
  for (let i = 0; i < 6; i++) {
    const a = p[(i + 5) % 6], b = p[i], c = p[(i + 1) % 6];
    const s = [b[0] + (a[0] - b[0]) * round, b[1] + (a[1] - b[1]) * round];
    const e = [b[0] + (c[0] - b[0]) * round, b[1] + (c[1] - b[1]) * round];
    d += (i ? 'L' : 'M') + f(s[0]) + ' ' + f(s[1]) + 'Q' + f(b[0]) + ' ' + f(b[1]) + ' ' + f(e[0]) + ' ' + f(e[1]);
  }
  return d + 'Z';
}
// The compass needle of the logo (a rhombus from top-right to bottom-left), size relative to hex radius.
function needle(cx, cy, r) {
  const k = r / 192; // logo: hex radius 192 around 256,256
  const P = (x, y) => f(cx + (x - 256) * k) + ' ' + f(cy + (y - 256) * k);
  return `M${P(330, 182)}L${P(279, 279)}L${P(182, 330)}L${P(233, 233)}Z`;
}
const needleHalves = (cx, cy, r) => {
  const k = r / 192, P = (x, y) => f(cx + (x - 256) * k) + ',' + f(cy + (y - 256) * k);
  return `<polygon points="${P(330, 182)} ${P(279, 279)} ${P(233, 233)}" fill="#fff"/>
  <polygon points="${P(182, 330)} ${P(233, 233)} ${P(279, 279)}" fill="#fff" fill-opacity="0.55"/>
  <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(14 * k)}" fill="#6237e9" stroke="#fff" stroke-width="${f(7 * k)}"/>`;
};
const grad = (id, x1, y1, x2, y2) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"><stop offset="0" stop-color="#ab8eff"/><stop offset="1" stop-color="#6237e9"/></linearGradient>`;
// Full-colour Hexline mark centred at cx,cy with radius r.
const mark = (id, cx, cy, r) => `<path d="${hexPath(cx, cy, r)}" fill="url(#${id})"/>
  <path d="${hexPath(cx, cy, r * 0.78)}" fill="none" stroke="#fff" stroke-opacity="0.32" stroke-width="${f(r * 0.06)}"/>
  ${needleHalves(cx, cy, r * 0.95)}`;

// Monochrome mark (context-fill): hexagon with the needle cut out.
const mono = (cx, cy, r) => `<path fill-rule="evenodd" d="${hexPath(cx, cy, r)}${needle(cx, cy, r * 0.95)}"/>`;

out('browser/themes/shared/sidebar/firefox.svg', `<svg width="26" height="26" viewBox="0 0 26 26" fill="context-fill" xmlns="http://www.w3.org/2000/svg">
  ${mono(13, 13, 12.4)}
</svg>`);

out('browser/themes/shared/fxa/avatar-fox.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="context-fill" fill-opacity="context-fill-opacity">
  ${mono(8, 8, 7.6)}
</svg>`);

out('browser/themes/shared/fxa/avatar-fox-circle.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="context-fill" fill-opacity="context-fill-opacity">
  <path fill-rule="evenodd" d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0zm0 1.25a6.75 6.75 0 1 0 0 13.5 6.75 6.75 0 0 0 0-13.5z"/>
  ${mono(8, 8, 4.9)}
</svg>`);

// A window frame with the Hexline mark in its corner (Settings > Home: "New windows and tabs").
out('browser/themes/shared/icons/window-firefox.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="14" fill="context-fill" fill-opacity="context-fill-opacity" viewBox="0 0 16 14">
  <path d="M2.75 0h10.5A2.75 2.75 0 0 1 16 2.75v4.1a4.9 4.9 0 0 0-1.25-.85V4H1.25v7.25c0 .83.67 1.5 1.5 1.5H8.6c.2.46.48.88.82 1.25H2.75A2.75 2.75 0 0 1 0 11.25v-8.5A2.75 2.75 0 0 1 2.75 0zm-1.5 2.75h13.5c0-.83-.67-1.5-1.5-1.5H2.75c-.83 0-1.5.67-1.5 1.5z"/>
  ${mono(12.6, 10.6, 3.4)}
</svg>`);

// Colour illustrations.
out('browser/themes/shared/sidebar/foxy.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="64" fill="none" viewBox="0 0 52 64">
  <defs>${grad('g', 6, 12, 46, 52)}</defs>
  ${mark('g', 26, 32, 23)}
</svg>`);

out('browser/themes/shared/preferences/fox-ai.svg', `<svg width="62" height="63" viewBox="0 0 62 63" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>${grad('g', 8, 10, 54, 56)}</defs>
  ${mark('g', 31, 33, 25)}
  <path d="M52 4l1.6 4.2L58 10l-4.4 1.8L52 16l-1.6-4.2L46 10l4.4-1.8z" fill="#ab8eff"/>
  <path d="M8 46l1 2.6 2.6 1-2.6 1L8 53l-1-2.4-2.6-1 2.6-1z" fill="#ab8eff" fill-opacity="0.7"/>
</svg>`);

// Puzzle piece (extension) outline path, unit 40 box, positioned with transform.
const puzzle = `M4 10h8a5 5 0 0 1 10 0h8v8a5 5 0 0 1 0 10v8h-8a5 5 0 0 0-10 0H4v-8a5 5 0 0 0 0-10z`;
const panel = (w, h, cx, cy, r, px, py, ps, spread = 2.3) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">
  <defs>${grad('g', cx - r, cy - r, cx + r, cy + r)}</defs>
  <path d="${hexPath(cx - r * spread, cy + r * 0.55, r * 0.32)}" stroke="#ab8eff" stroke-opacity="0.45" stroke-width="2"/>
  <path d="${hexPath(cx + r * (spread - 0.05), cy - r * 0.7, r * 0.22)}" fill="#ab8eff" fill-opacity="0.35"/>
  <path d="${hexPath(cx - r * (spread - 0.7), cy - r * 0.95, r * 0.16)}" fill="#6d4aff" fill-opacity="0.5"/>
  ${mark('g', cx, cy, r)}
  <g transform="translate(${px} ${py}) scale(${ps})"><path d="${puzzle}" fill="#1e1838" stroke="#ab8eff" stroke-width="${f(2.4 / ps)}" stroke-linejoin="round"/></g>
</svg>`;
out('browser/themes/shared/addons/extensions-panel-empty-onboarding.svg', panel(329, 162, 164.5, 80, 52, 192, 80, 1.6));
out('browser/themes/shared/addons/extensions-panel-empty.svg', panel(177, 132, 88.5, 64, 42, 112, 66, 1.3, 1.6));

// Private browsing page: faint hexagon outlines in the bottom-right corner instead of a fox tail.
let hexes = '';
for (const [x, y, r, o] of [[1250, 700, 260, 0.22], [1050, 790, 150, 0.16], [1330, 430, 110, 0.12], [930, 640, 70, 0.1]]) {
  hexes += `<path d="${hexPath(x, y, r, 0.12)}" stroke="#ab8eff" stroke-opacity="${o}" stroke-width="10"/>\n  `;
}
out('browser/themes/shared/privatebrowsing/fox-tail.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="1398" height="840" fill="none" preserveAspectRatio="xMaxYMax slice" viewBox="0 0 1398 840">
  ${hexes.trim()}
</svg>`);
console.log('ok');
