// Faceit skill levels: the 20-level Elo scale and its colours.
export const LEVEL_MAX_ELO: readonly number[] = [500, 750, 900, 1050, 1200, 1350, 1530, 1750, 2000, 2250, 2500, 2750, 3000, 3250, 3500, 3750, 4000, 4250, 4500];

const COLORS: readonly string[] = [
  '#EEEEEE', '#1CE400', '#1CE400', '#FFC800', '#FFC800', '#FFC800', '#FFC800', '#FF6309', '#FF6309', '#FE1F00',
  '#FE0123', '#FD0346', '#FE0379', '#FF019B', '#CC29C8', '#4693EC', '#1FB2F7', '#00CBFF', '#4CDBFF', '#FFFFFF',
];

export function levelFor(elo: number): number {
  const i = LEVEL_MAX_ELO.findIndex((max) => elo <= max);
  return i === -1 ? 20 : i + 1;
}

export function levelColor(level: number): string {
  return COLORS[Math.min(20, Math.max(1, Math.round(level))) - 1];
}

export function levelProgress(elo: number): { level: number; min: number; max: number | null; toNext: number | null } {
  const level = levelFor(elo);
  const min = level === 1 ? 100 : LEVEL_MAX_ELO[level - 2] + 1;
  if (level === 20) return { level, min, max: null, toNext: null };
  const max = LEVEL_MAX_ELO[level - 1];
  return { level, min, max, toNext: max + 1 - elo };
}
