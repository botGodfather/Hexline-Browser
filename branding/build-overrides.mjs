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
  <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(14 * k)}" fill="#1f1452" stroke="#fff" stroke-width="${f(7 * k)}"/>`;
};
// The logo's gradient for a mark whose hexagon box is x1,y1..x2,y2 (logo: hex radius 192 at 256,256, gradient 120,90 -> 400,430).
const grad = (id, x1, y1, x2, y2) => {
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, kx = (x2 - x1) / 384, ky = (y2 - y1) / 384;
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(cx - 136 * kx)}" y1="${f(cy - 166 * ky)}" x2="${f(cx + 144 * kx)}" y2="${f(cy + 174 * ky)}"><stop offset="0" stop-color="#7b58ff"/><stop offset="0.5" stop-color="#4b2bd6"/><stop offset="1" stop-color="#1f1452"/></linearGradient>`;
};
// Full-colour Hexline mark centred at cx,cy with radius r.
const mark = (id, cx, cy, r) => `<path d="${hexPath(cx, cy, r)}" fill="url(#${id})"/>
  <path d="${hexPath(cx, cy, r * 0.78)}" fill="none" stroke="#fff" stroke-opacity="0.3" stroke-width="${f(r * 0.06)}"/>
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

// ---- Firefox's mascot ("Kit") and Firefox logos everywhere else: the Hexline mark at the same size, with a small
// badge that keeps each picture's meaning (check, alert, lock, heart). [file, width, height, viewBox, badge, mono]
const SPOT = [
  ['toolkit/themes/shared/illustrations/shield-check.svg', 100, 106, '0 0 100 106', 'check'],
  ['toolkit/themes/shared/illustrations/shield-alert.svg', 100, 106, '0 0 100 106', 'alert'],
  ['toolkit/themes/shared/illustrations/kit-happy.svg', 50, 40, '0 0 50 40', 'check'],
  ['toolkit/themes/shared/illustrations/kit-concerned.svg', 50, 40, '0 0 50 40', 'alert'],
  ['toolkit/themes/shared/illustrations/kit-confetti.svg', 80, 60, '0 0 80 60', 'spark'],
  ['toolkit/themes/shared/illustrations/kit-holding-lock.svg', 80, 100, '0 0 80 100', 'lock'],
  ['toolkit/themes/shared/illustrations/kit-in-circle.svg', 120, 120, '0 0 120 120', null],
  ['toolkit/themes/shared/illustrations/kit-sympathetic.svg', 250, 250, '0 0 250 250', 'alert'],
  ['toolkit/themes/shared/extensions/kit-addons.svg', 225, 154, '0 0 225 154', 'puzzle'],
  ['toolkit/themes/shared/extensions/kit-themes.svg', 201, 152, '0 0 201 152', 'spark'],
  ['toolkit/components/satchel/megalist/content/icons/cpm-fox-illustration.svg', 204, 182, '0 0 204 182', 'lock'],
  ['browser/base/content/kit-signed-out.svg', 30, 30, '0 0 30 30', null],
  ['browser/base/content/logos/firefox-enterprise.svg', 512, 512, '0 0 512 512', null],
  ['browser/base/content/logos/share-firefox.svg', 16, 16, '0 0 16 16', null, true],
  ['browser/themes/shared/preferences/mozilla-16.svg', 16, 16, '0 0 16 16', null, true],
  ['browser/themes/shared/preferences/mozilla-logo.svg', 20, 20, '0 0 20 20', null, true],
  ['browser/components/asrouter/content/assets/smiling-fox-icon.svg', 22, 22, '0 0 22 22', null],
  ['browser/components/asrouter/content/assets/fox-with-box-on-cloud.svg', null, 96, '0 0 216 185', 'check'],
  ['browser/components/asrouter/content/assets/fox-with-checkmark.svg', 106, 97, '0 0 106 97', 'check'],
  ['browser/components/asrouter/content/assets/fox-with-devices.svg', null, 96, '0 0 216 164', 'sync'],
  ['browser/components/asrouter/content/assets/fox-with-locked-box.svg', null, 96, '0 0 206 216', 'lock'],
  ['browser/components/asrouter/content/assets/fox-with-mobile.svg', null, 96, '0 0 158 98', 'sync'],
  ['browser/components/asrouter/content/assets/fox-with-profiles.svg', 352, 215, '0 0 352 215', null],
  ['browser/components/asrouter/content/assets/kit-checkmark.svg', 98, 111, '0 0 98 111', 'check'],
  ['browser/components/asrouter/content/assets/kit-checkmark-flipped.svg', 98, 111, '33 0 98 111', 'check'],
  ['browser/components/asrouter/content/assets/kit-peek.svg', 99, 108, '0 0 99 108', null],
  ['browser/components/asrouter/content/assets/kit-peek-bottom.svg', 296, 121, '0 0 296 121', null],
  ['browser/components/controlcenter/content/assets/fox-concern.svg', 71.98, 76, '0 0 71.982414 76', 'alert'],
  ['browser/components/profiles/content/assets/kit-profiles-dark.svg', 224, 137, '0 0 224 137', null],
  ['browser/components/profiles/content/assets/kit-profiles-light.svg', 224, 137, '0 0 224 137', null],
  ['browser/components/aboutwelcome/assets/br-amo-fox-paint.svg', 351, 322, '0 0 351 322', 'puzzle'],
  ['browser/components/aboutwelcome/assets/br-backup-fox-in-box.svg', 438, 286, '0 0 438 286', 'check'],
  ['browser/components/aboutwelcome/assets/br-backup-fox-outside-box.svg', 438, 437, '0 0 438 437', 'check'],
  ['browser/components/aboutwelcome/assets/br-fxa-fox-mirror.svg', 411, 322, '0 0 411 322', 'sync'],
  ['browser/components/aboutwelcome/assets/br-gratitude-fox-rock.svg', 324, 307, '0 0 324 307', 'heart'],
  ['browser/components/aboutwelcome/assets/br-import-fox-house.svg', 242, 279, '0 0 242 279', 'sync'],
  ['browser/components/aboutwelcome/assets/br-kit-with-heart.svg', 76, 81, '0 0 76 81', 'heart'],
  ['browser/components/aboutwelcome/assets/br-migration-fox-juggle.svg', 302, 493, '0 0 302 493', 'sync'],
  ['browser/components/aboutwelcome/assets/br-set-default-fox-heart.svg', 262, 279, '0 0 262 279', 'heart'],
  ['browser/components/aboutwelcome/assets/fox-doodle-backup-restore.svg', 318, 213, '0 0 318 213', 'check'],
  ['browser/components/aboutwelcome/assets/kit-sit-look-up.svg', 406, 323, '0 0 406 323', null],
  ['browser/components/aboutwelcome/assets/mr-kit-smart-window.svg', 485, 424, '0 0 485 424', 'spark'],
  ['browser/components/aiwindow/ui/content/assets/agent-watch-kit.svg', 140, 98, '0 0 140 98', 'spark'],
  ['browser/components/aiwindow/ui/content/assets/aitab-error-kit.svg', 300, 300, '0 0 300 300', 'alert'],
  ['browser/components/aiwindow/ui/content/assets/kit-meditating.svg', 56, 56, '29 1 56 56', 'spark'],
  ['browser/components/aiwindow/ui/content/assets/kit.svg', 1920, 1080, '0 0 1920 1080', null],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-dark-narrow.svg', 99, 154, '0 0 99 154', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-dark-responsive.svg', 300, 113, '0 0 300 113', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-dark.svg', 134, 118, '0 0 134 118', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-light-narrow.svg', 99, 154, '0 0 99 154', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-light-responsive.svg', 300, 113, '0 0 300 113', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-heart-light.svg', 134, 118, '0 0 134 118', 'heart'],
  ['browser/extensions/newtab/data/content/assets/firefox-mascot-prop-paintbucket-rgb.svg', 540, 400, '0 0 540 400', 'spark'],
  ['browser/extensions/newtab/data/content/assets/highlights/firefox-mascot-prop-paintbucket-rgb.svg', 540, 400, '0 0 540 400', 'spark'],
  ['browser/extensions/newtab/data/content/assets/firefox-motion-head-pop-up-no-bg.svg', 1920, 1080, '0 0 1920 1080', null],
  ['browser/extensions/newtab/data/content/assets/firefox.svg', null, null, '0 0 1856 1847.5', null],
  ['browser/extensions/newtab/data/content/assets/kit-circle-animated.svg', 116, 130, '0 0 116 130', null],
  ['browser/extensions/newtab/data/content/assets/kit-in-circle.svg', 120, 120, '0 0 120 120', null],
  ['browser/extensions/newtab/data/content/assets/kit-stocks-watchlist.svg', 154, 94, '0 0 154 94', 'spark'],
  ['browser/extensions/newtab/data/content/assets/puzzle-fox.svg', 196, 132, '0 0 196 132', 'puzzle'],
  ['browser/extensions/newtab/data/content/assets/widget-privacy-kit.svg', 47, 50, '0 0 47 50', 'lock'],
  ['browser/themes/shared/privatebrowsing/kit-pbw.svg', 61, 103, '0 0 61 103', 'lock'],
  ['browser/themes/shared/sidebar/kit-history-import.svg', 65, 76, '0 0 65 76', 'sync'],
  ['browser/themes/shared/sidebar/kit-page-history.svg', null, null, '0 0 262 218', null],
  ['browser/themes/shared/sidebar/kit-pinned-tabs-promo.svg', 35, 39, '0 0 35 39', null],
  ['browser/themes/shared/sidebar/kit-qr-tabs-devices-empty.svg', null, null, '0 0 272 115', 'sync'],
  ['browser/themes/shared/sidebar/kit-tabs-devices-error.svg', null, null, '0 0 262 109', 'alert'],
  ['browser/themes/shared/sidebar/kit-tabs-devices.svg', null, null, '0 0 262 109', 'sync'],
];
// Bitmaps (PNG/GIF) of the mascot: the same art, rendered. [file, width, height, badge]
const SPOT_BITMAPS = [
  ['browser/components/aboutwelcome/assets/fox-doodle-tail.png', 308, 144, null],
  ['browser/components/aboutwelcome/assets/fox-doodle-waving-static.png', 157, 125, null],
  ['browser/components/aboutwelcome/assets/fox-doodle-waving.gif', 220, 173, null],
  ['browser/components/shell/assets/kit.gif', 576, 324, null],
  ['browser/extensions/newtab/data/content/assets/kit.png', 529, 529, null],
  ['browser/extensions/newtab/data/content/assets/spaces-preview-kit-activity.png', 581, 373, null],
  ['browser/extensions/newtab/data/content/assets/spaces-preview-kit-stories.png', 554, 384, null],
  ['browser/extensions/newtab/data/content/assets/spaces-preview-kit-widgets.png', 474, 396, null],
];

// Badge glyphs, drawn white on a coloured disc in a 24 box.
const BADGES = {
  check: ['#4fd18b', 'M7 12.5l3.2 3.2L17 9'],
  alert: ['#f2b546', 'M12 7v6M12 16.5v.5'],
  lock: ['#6d4aff', 'M8.5 11.5h7v5.5h-7zM9.8 11.5V9.8a2.2 2.2 0 0 1 4.4 0v1.7'],
  heart: ['#ff5c70', 'M12 17s-5-3.1-5-6.5A2.6 2.6 0 0 1 12 9a2.6 2.6 0 0 1 5 1.5C17 13.9 12 17 12 17z'],
  spark: ['#ab8eff', 'M12 6.5l1.3 3.9 3.9 1.3-3.9 1.3L12 16.9l-1.3-3.9-3.9-1.3 3.9-1.3z'],
  sync: ['#5b9cf0', 'M16.5 11a4.5 4.5 0 0 0-8.2-2.2M7.5 13a4.5 4.5 0 0 0 8.2 2.2M16.5 6.8V9h-2.2M7.5 17.2V15h2.2'],
  puzzle: ['#6d4aff', 'M10.5 7.5a1.5 1.5 0 0 1 3 0V9h3v3h-1.5a1.5 1.5 0 0 0 0 3H16.5v2.5h-9V15h1.5a1.5 1.5 0 0 0 0-3H7.5V9h3z'],
};

function spotSvg(id, vb, badge, mono) {
  const [x0, y0, w, h] = vb.split(/\s+/).map(Number);
  const cx = x0 + w / 2, cy = y0 + h / 2;
  const r = Math.min(w, h) * 0.36;
  if (mono) return mono_(cx, cy, r * 1.3);
  let deco = '';
  if (w / h > 1.6) {
    // Wide pictures: two faint hexagons either side, like the extensions-panel art.
    deco = `<path d="${hexPath(cx - r * 2.2, cy + r * 0.4, r * 0.34)}" stroke="#ab8eff" stroke-opacity="0.4" stroke-width="${f(r * 0.05)}"/>
  <path d="${hexPath(cx + r * 2.1, cy - r * 0.55, r * 0.24)}" fill="#ab8eff" fill-opacity="0.3"/>`;
  }
  let b = '';
  if (badge) {
    const [c, d] = BADGES[badge];
    const br = r * 0.42, bx = cx + r * 0.72, by = cy + r * 0.66;
    const k = (br * 2) / 24;
    b = `<circle cx="${f(bx)}" cy="${f(by)}" r="${f(br)}" fill="${c}" stroke="#0f0f12" stroke-width="${f(br * 0.16)}"/>
  <g transform="translate(${f(bx - br)} ${f(by - br)}) scale(${f(k)})"><path d="${d}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }
  return `<defs>${grad(id, cx - r, cy - r, cx + r, cy + r)}</defs>
  ${deco}
  ${mark(id, cx, cy, r)}
  ${b}`;
}
function mono_(cx, cy, r) {
  return mono(cx, cy, r);
}

for (const [file, w, h, vb, badge, isMono] of SPOT) {
  const size = (w ? ` width="${w}"` : '') + (h ? ` height="${h}"` : '');
  const fill = isMono ? ' fill="context-fill" fill-opacity="context-fill-opacity"' : ' fill="none"';
  out(file, `<svg xmlns="http://www.w3.org/2000/svg"${size} viewBox="${vb}"${fill}>
  ${spotSvg('g', vb, badge, isMono)}
</svg>`);
}

const sharp = (await import('sharp')).default;
for (const [file, w, h, badge] of SPOT_BITMAPS) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">${spotSvg('g', `0 0 ${w} ${h}`, badge)}</svg>`;
  let img = sharp(Buffer.from(svg), { density: 144 }).resize(w, h);
  const buf = file.endsWith('.gif') ? await img.gif().toBuffer() : await img.png().toBuffer();
  const p = join(repo, 'overrides', file);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
}
console.log('spot art ok');


// Windows "make default" guidance toast (asrouter windows-guidance.*): Windows' Default apps page in Hexline colours,
// with the Hexline mark, "Hexline Browser" and a violet "Set default" button instead of Firefox's fox and logo.
function guidanceSvg(w, h) {
  const F = "font-family=\"Segoe UI, Geist, sans-serif\"";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 311 159" fill="none">
  <defs>${grad('gm', 104, 34, 118, 48)}
    <radialGradient id="glow" cx="0.5" cy="0" r="0.9"><stop offset="0" stop-color="#6d4aff" stop-opacity="0.28"/><stop offset="1" stop-color="#6d4aff" stop-opacity="0"/></radialGradient></defs>
  <rect width="311" height="159" fill="#0f0f12"/>
  <rect width="311" height="159" fill="url(#glow)"/>
  <rect x="30.5" y="22.5" width="250" height="150" rx="8" fill="#16161a" stroke="#26262c"/>
  <circle cx="46" cy="38" r="5" fill="#26262c"/>
  <rect x="55" y="35.5" width="22" height="5" rx="2.5" fill="#26262c"/>
  <rect x="40" y="54" width="34" height="5" rx="2.5" fill="#26262c"/>
  <rect x="40" y="65" width="28" height="5" rx="2.5" fill="#1e1e23"/>
  <rect x="40" y="76" width="32" height="5" rx="2.5" fill="#1e1e23"/>
  <rect x="40" y="87" width="26" height="5" rx="2.5" fill="#1e1e23"/>
  <rect x="84" y="35.5" width="12" height="5" rx="2.5" fill="#3a3a42"/>
  <path d="M100 35l3 3-3 3" stroke="#6b6b76" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
  ${mark('gm', 111, 38, 7)}
  <text x="122" y="42" ${F} font-size="10" font-weight="600" fill="#f2f2f4">Hexline Browser</text>
  <rect x="84.5" y="56.5" width="186" height="30" rx="6" fill="#1e1e23" stroke="#2a2a31"/>
  <rect x="94" y="66" width="70" height="5" rx="2.5" fill="#3a3a42"/>
  <rect x="94" y="75" width="48" height="4" rx="2" fill="#26262c"/>
  <path d="M186 71.5l3.5 3.5 7-7.5" stroke="#a994ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="204" y="63" width="58" height="16" rx="5" fill="#6d4aff"/>
  <text x="233" y="74" ${F} font-size="7.5" font-weight="600" fill="#ffffff" text-anchor="middle">Set default</text>
  <rect x="84.5" y="96.5" width="186" height="30" rx="6" fill="#141418" stroke="#1e1e23"/>
  <path d="M94 111.5h8M98 107.5v8" stroke="#4a4a52" stroke-width="1.3" stroke-linecap="round"/>
  <rect x="108" y="109" width="60" height="5" rx="2.5" fill="#26262c"/>
  <path d="M252 84l0 20 5-5 4 9 3.5-1.6-4-8.8 7-.3z" fill="#f2f2f4" stroke="#0f0f12" stroke-width="1.2" stroke-linejoin="round"/>
</svg>`;
}
{
  out('browser/components/asrouter/content/assets/windows-guidance-static.svg', guidanceSvg(311, 159).replace(/^<svg/, '<svg'));
  const buf = await sharp(Buffer.from(guidanceSvg(556, 290)), { density: 216 }).resize(556, 290).gif().toBuffer();
  const p = join(repo, 'overrides', 'browser/components/asrouter/content/assets/windows-guidance.gif');
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
  console.log('guidance art ok');
}

// Second sweep (2026-12-06): every remaining fox / Firefox picture found by rendering everything the build ships.
// [file, width, height, viewBox, badge, mono]
const SPOT_MORE = [
  ['browser/extensions/newtab/data/content/assets/highlights/omc-newtab-follow.svg', 320, 196, '0 0 320 196', 'heart'],
  ['browser/extensions/newtab/data/content/assets/highlights/omc-newtab-wallpapers.svg', 320, 196, '0 0 320 196', null],
  ['browser/extensions/newtab/data/content/assets/widgets-cta.svg', 243, 210, '0 0 243 210', null],
  ['browser/extensions/newtab/data/content/assets/firefox.svg', null, null, '0 0 1856 1847.5', null],
  ['browser/components/aboutwelcome/assets/mr-rtamo-background-image.svg', 400, 550, '0 0 400 550', 'puzzle'],
  ['browser/components/aboutwelcome/assets/person-typing.svg', 191, 186, '0 0 191 186', null],
  ['browser/components/aboutwelcome/assets/splash-logo.svg', null, null, '-338.5 0 1109 432', null],
  ['browser/components/aiwindow/ui/content/assets/agent-watch-empty.svg', null, null, '0 0 200 100', null],
  ['browser/components/aiwindow/ui/content/assets/set-default-onboarding.svg', 435, 435, '0 0 435 435', 'check'],
  ['browser/components/aiwindow/ui/content/assets/smart-window-promo-default.svg', null, null, '0 0 1473.38 1436.62', 'spark'],
  ['browser/components/asrouter/content/assets/desktop-to-mobile-banner.svg', 329, 114, '0 0 329 114', 'sync'],
  ['browser/components/asrouter/content/assets/hnt-center-animated-no-loop.svg', 372, 337, '0 0 372 337', null],
  ['browser/components/privatebrowsing/content/assets/focus-logo.svg', 40, 42, '0 0 40 42', null],
  ['browser/components/firefoxview/content/history-empty.svg', null, null, '0 0 1174.8 1189.87', null],
  ['browser/components/firefoxview/content/synced-tabs-empty.svg', null, null, '0 0 1579 891', 'sync'],
  ['browser/components/firefoxview/content/synced-tabs-error.svg', null, null, '0 0 1595 887', 'alert'],
  ['browser/components/ipprotection/assets/vpn-settings-get-started.svg', 104, 111, '0 0 104 111', 'lock'],
  ['browser/themes/shared/illustrations/tab-groups.svg', 213, 145, '0 0 213 145', null],
  ['browser/themes/shared/identity-block/trustpanel-graphic-disabled.svg', 90, 90, '0 0 90 90', 'alert'],
  ['browser/themes/shared/identity-block/trustpanel-graphic-enabled.svg', 100, 100, '0 0 100 100', 'check'],
  ['browser/themes/shared/identity-block/trustpanel-graphic-warning.svg', 100, 100, '0 0 100 100', 'alert'],
  ['devtools/client/themes/images/aboutdebugging-fenix-nightly.svg', null, null, '26 26 56 56', null],
  ['devtools/client/themes/images/aboutdebugging-fenix.svg', null, null, '26 26 56 56', null],
  ['devtools/client/themes/images/aboutdebugging-firefox-aurora.svg', null, null, '0 0 512 512', null],
  ['devtools/client/themes/images/aboutdebugging-firefox-beta.svg', 512, 512, '0 0 512 512', null],
  ['devtools/client/themes/images/aboutdebugging-firefox-nightly.svg', null, null, '0 0 512 512', null],
  ['browser/base/content/logos/firefox.svg', null, null, '0 0 512 512', null],
  ['devtools/client/themes/images/aboutdebugging-firefox-logo.svg', null, null, '0 0 512 512', null, true],
  ['devtools/client/themes/images/browsers/firefox.svg', 28, 28, '0 0 512 512', null, true],
  ['devtools/client/themes/images/fox-smiling.svg', 72, 72, '0 0 72 72', null],
  ['toolkit/mozapps/defaultagent/assets/default-browser-notification-privacy-image.svg', 552, 340, '0 0 276 170', 'lock'],
  ['toolkit/themes/shared/illustrations/no-connection.svg', 220, 156, '0 0 220 156', 'alert'],
  ['toolkit/themes/shared/illustrations/security-error.svg', 162, 159, '28 15 162 159', 'alert'],
];
for (const [file, w, h, vb, badge, isMono] of SPOT_MORE) {
  const size = (w ? ` width="${w}"` : '') + (h ? ` height="${h}"` : '');
  const fill = isMono ? ' fill="context-fill" fill-opacity="context-fill-opacity"' : ' fill="none"';
  out(file, `<svg xmlns="http://www.w3.org/2000/svg"${size} viewBox="${vb}"${fill}>
  ${spotSvg('g', vb, badge, isMono)}
</svg>`);
}
const SPOT_BITMAPS_MORE = [
  // "Get Firefox on your phone" QR codes with the fox on top: just the mark (the code pointed at Mozilla).
  ['browser/extensions/newtab/data/content/assets/download-qr-code-var-a.png', 240, 382, null],
  ['browser/extensions/newtab/data/content/assets/download-qr-code-var-b.png', 240, 382, null],
  ['browser/extensions/newtab/data/content/assets/download-qr-code-var-c.png', 240, 382, null],
  ['browser/extensions/newtab/data/content/assets/highlights/widget-non-worldcup.png', 768, 462, null],
  ['browser/components/topsites/content/tippytop/images/addons-mozilla@2x.png', 64, 64, 'puzzle'],
  ['browser/components/topsites/content/tippytop/favicons/addons-mozilla.png', 32, 32, 'puzzle'],
];
for (const [file, w, h, badge] of SPOT_BITMAPS_MORE) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">${spotSvg('g', `0 0 ${w} ${h}`, badge)}</svg>`;
  const buf = await sharp(Buffer.from(svg), { density: 144 }).resize(w, h).png().toBuffer();
  const p = join(repo, 'overrides', file);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
}
console.log('second sweep ok');
