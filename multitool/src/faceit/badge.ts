// Our own level badge: a hexagon outline gauge, filled in proportion to level/20, with the number in the middle.
import { levelColor } from './levels';

export function badgeSvg(level: number, size = 20): string {
  const lvl = Math.min(20, Math.max(1, Math.round(level)));
  const color = levelColor(lvl);
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    pts.push(`${(12 + 10 * Math.cos(a)).toFixed(2)},${(12 + 10 * Math.sin(a)).toFixed(2)}`);
  }
  const d = `M${pts.join('L')}Z`;
  const dash = (lvl / 20).toFixed(4);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="Level ${lvl}">` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="0.3" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="${dash} 1"/>` +
    `<text x="12" y="12" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-weight="700" font-size="${lvl >= 10 ? 9 : 11}" fill="${color}">${lvl}</text>` +
    `</svg>`
  );
}
