// Generates every Hexline Browser branding image in branding/hexline from branding/source/logo.svg.
// Run: cd branding && npm install && node build-assets.mjs   (outputs are committed, so builds don't need Node)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'hexline');
const logo = readFileSync(join(here, 'source', 'logo.svg'), 'utf8');
// Private windows: an inverted version of the mark, so it never reads as the normal logo even at 16 px.
// Near-black hexagon with a violet rim, violet needle tip, violet-ringed centre dot.
const HEX = '256.0,64.0 422.3,160.0 422.3,352.0 256.0,448.0 89.7,352.0 89.7,160.0';
const PB_DARK = '#141119';
const privateLogo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="pr" gradientUnits="userSpaceOnUse" x1="120" y1="90" x2="400" y2="430">
      <stop offset="0" stop-color="#a994ff"/>
      <stop offset="0.5" stop-color="#7b58ff"/>
      <stop offset="1" stop-color="#4b2bd6"/>
    </linearGradient>
  </defs>
  <polygon points="${HEX}" fill="url(#pr)" stroke="url(#pr)" stroke-width="76" stroke-linejoin="round"/>
  <polygon points="${HEX}" fill="${PB_DARK}" stroke="${PB_DARK}" stroke-width="4" stroke-linejoin="round"/>
  <polygon points="330,182 279,279 233,233" fill="#a994ff" stroke="#a994ff" stroke-width="8" stroke-linejoin="round"/>
  <polygon points="182,330 233,233 279,279" fill="#ffffff" fill-opacity="0.5" stroke="#ffffff" stroke-opacity="0.5" stroke-width="8" stroke-linejoin="round"/>
  <circle cx="256" cy="256" r="14" fill="${PB_DARK}" stroke="#a994ff" stroke-width="7"/>
</svg>`;
const BG = '#0f0f12';
const TEXT = '#f2f2f4';

const write = (rel, buf) => { const p = join(out, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, buf); };
const png = (svg, size) => sharp(Buffer.from(svg), { density: Math.max(72, (72 * size) / 512 * 4) }).resize(size, size).png().toBuffer();

// The logo centred on a Hexline-dark canvas, logo at `scale` of the shorter side.
async function onCanvas(svg, width, height, scale = 0.6, extra = []) {
  const side = Math.round(Math.min(width, height) * scale);
  const mark = await png(svg, side);
  return sharp({ create: { width, height, channels: 4, background: BG } })
    .composite([{ input: mark, top: Math.round((height - side) / 2), left: Math.round((width - side) / 2) }, ...extra])
    .png().toBuffer();
}

// Uncompressed 24-bit BMP (NSIS needs .bmp; sharp can't write it).
async function bmp(pngBuf) {
  const { data, info } = await sharp(pngBuf).flatten({ background: BG }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + rowSize * height;
  const b = Buffer.alloc(size);
  b.write('BM', 0); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14); b.writeInt32LE(width, 18); b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(rowSize * height, 34);
  b.writeInt32LE(2835, 38); b.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const row = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      b[row + x * 3] = data[s + 2]; b[row + x * 3 + 1] = data[s + 1]; b[row + x * 3 + 2] = data[s];
    }
  }
  return b;
}

const ico = async (svg, sizes) => pngToIco(await Promise.all(sizes.map((s) => png(svg, s))));

// macOS .icns from PNG entries (ic11..ic14 are the @2x variants of 16..512).
async function icns(svg) {
  const parts = [];
  for (const [type, size] of [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]) {
    const data = await png(svg, size);
    const head = Buffer.alloc(8); head.write(type, 0, 'ascii'); head.writeUInt32BE(8 + data.length, 4);
    parts.push(head, data);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8); head.write('icns', 0, 'ascii'); head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

function wordmark(height = 40) {
  const w = Math.round(height * 7.2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${height}" viewBox="0 0 ${w} ${height}">` +
    `<text x="0" y="${Math.round(height * 0.78)}" font-family="Geist, 'Segoe UI', system-ui, sans-serif" font-size="${Math.round(height * 0.82)}" font-weight="600" fill="context-fill ${TEXT}">Hexline Browser</text></svg>\n`;
}

for (const s of [16, 22, 24, 32, 48, 64, 128, 256]) write(`default${s}.png`, await png(logo, s));
write('firefox.ico', await ico(logo, [16, 32, 48, 256]));
write('firefox64.ico', await ico(logo, [16, 32, 48, 256]));
write('document.ico', await ico(logo, [16, 32, 48, 256]));
write('pbmode.ico', await ico(privateLogo, [16, 32, 48, 256]));
write('firefox.icns', await icns(logo));
write('document.icns', await icns(logo));
write('disk.icns', await icns(logo));
write('VisualElements_150.png', await png(logo, 300));
write('VisualElements_70.png', await png(logo, 142));
write('PrivateBrowsing_150.png', await png(privateLogo, 300));
write('PrivateBrowsing_70.png', await png(privateLogo, 142));

write('content/about-logo.svg', logo);
write('content/about-logo.png', await png(logo, 192));
write('content/about-logo@2x.png', await png(logo, 384));
write('content/about-logo-private.png', await png(privateLogo, 192));
write('content/about-logo-private@2x.png', await png(privateLogo, 384));
write('content/about-wordmark.svg', wordmark());
write('content/firefox-wordmark.svg', wordmark());
write('content/about.png', await onCanvas(logo, 300, 236, 0.55));

// NSIS installer: header (150x57) and the welcome/finish side image (164x314).
write('wizHeader.bmp', await bmp(await onCanvas(logo, 150, 57, 0.8)));
write('wizHeaderRTL.bmp', await bmp(await onCanvas(logo, 150, 57, 0.8)));
write('wizWatermark.bmp', await bmp(await onCanvas(logo, 164, 314, 0.7)));

// MSIX tiles (not shipped yet; kept on-brand so nothing in the tree shows another product's mark).
for (const [name, w, h] of [
  ['Document44x44.png', 44, 44], ['LargeTile.scale-200.png', 620, 620], ['MedTile.scale-200.png', 300, 300],
  ['SmallTile.scale-200.png', 142, 142], ['Square150x150Logo.scale-200.png', 300, 300],
  ['Square44x44Logo.altform-lightunplated_targetsize-256.png', 256, 256], ['Square44x44Logo.altform-unplated_targetsize-256.png', 256, 256],
  ['Square44x44Logo.scale-200.png', 88, 88], ['Square44x44Logo.targetsize-256.png', 256, 256], ['StoreLogo.scale-200.png', 100, 100],
]) write(`msix/Assets/${name}`, await png(logo, Math.min(w, h)));
write('msix/Assets/Wide310x150Logo.scale-200.png', await onCanvas(logo, 620, 300, 0.7));

console.log('Branding images written to', out);
