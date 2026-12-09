// Faceit skill levels: the 20-level Elo scale and its colours (Hexline design: number/stroke colour + hexagon fill).
export const LEVEL_MAX_ELO: readonly number[] = [500, 750, 900, 1050, 1200, 1350, 1530, 1750, 2000, 2250, 2500, 2750, 3000, 3250, 3500, 3750, 4000, 4250, 4500];

/** Stroke and number colour per level (1–20). */
const COLORS: readonly string[] = [
  '#8a8a95', '#4fd18b', '#34c26f', '#f2d046', '#f2c23a', '#f2b22e', '#f2a122', '#ff8a3d', '#ff6f2e', '#ff4d4d',
  '#ff4d6b', '#ff4d86', '#ff4da1', '#ff4dbd', '#b46bff', '#4f8dff', '#4fa8ff', '#4fc3ff', '#4fdcf0', '#f2f2f4',
];

/** Hexagon fill per level (1–20); level 20 is solid. */
const FILLS: readonly string[] = [
  '#242427', '#183225', '#122f20', '#383218', '#382f15', '#382c13', '#382810', '#3b2416', '#3b1e13', '#3b1719',
  '#3b171f', '#3b1724', '#3b172a', '#3b172f', '#2c1d3d', '#18243d', '#182a3d', '#182f3d', '#18343a', '#f2f2f4',
];

/** Level 1–20 for an Elo; null when the Elo is missing or not a finite number (never a fake level). */
export function levelFor(elo: number | null | undefined): number | null {
  if (typeof elo !== 'number' || !Number.isFinite(elo)) return null;
  const i = LEVEL_MAX_ELO.findIndex((max) => elo <= max);
  return i === -1 ? 20 : i + 1;
}

/** A level clamped to 1–20 (non-finite → 1), as a table index. */
const idx = (level: number): number => (Number.isFinite(level) ? Math.min(20, Math.max(1, Math.round(level))) : 1) - 1;

export function levelColor(level: number): string {
  return COLORS[idx(level)];
}

export function levelFill(level: number): string {
  return FILLS[idx(level)];
}

/** The number's colour: the level colour, except dark on the white level 20. */
export function levelTextColor(level: number): string {
  return idx(level) === 19 ? '#0a0a0c' : levelColor(level);
}

export interface LevelProgress { level: number; min: number; max: number | null; nextMin: number | null; toNext: number | null }

/** The level, its Elo range (min, max, the next level's first Elo) and the Elo still needed; null for an unknown Elo. */
export function levelProgress(elo: number): LevelProgress | null {
  const level = levelFor(elo);
  if (level === null) return null;
  const min = level === 1 ? 100 : LEVEL_MAX_ELO[level - 2] + 1;
  if (level === 20) return { level, min, max: null, nextMin: null, toNext: null };
  const max = LEVEL_MAX_ELO[level - 1];
  return { level, min, max, nextMin: max + 1, toNext: max + 1 - elo };
}
