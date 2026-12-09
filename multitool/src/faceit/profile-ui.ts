// Profile card and history Elo chips, built with DOM APIs only.
import { levelColor, levelFor } from './levels';
import { deltaText, levelBar, nextLevelText, type ProfileStats } from './profile-data';
import { fixed, pct } from './shared';
import { UNAVAILABLE, badge, h, stat } from './ui';

export interface ProfileView {
  /** Null until the player has loaded, or when they have no CS2 Elo. */
  elo: number | null;
  /** The player lookup finished (found or not). */
  playerLoaded: boolean;
  stats: ProfileStats | null;
  statsLoaded: boolean;
  failed: boolean;
}

/** Badge, Elo, Elo to the next level, a progress bar through the level, and last-30 stats. */
export function profileCard(v: ProfileView): HTMLElement {
  const card = h('div', 'profile');
  if (!v.playerLoaded) {
    card.append(h('div', 'muted', v.failed ? UNAVAILABLE : 'Loading…'));
    return card;
  }
  const top = h('div', 'profile-top');
  const b = badge(v.elo, 36);
  if (b) top.append(b);
  const head = h('div', 'profile-head');
  head.append(stat('Elo', v.elo === null ? '—' : String(Math.round(v.elo))));
  const next = nextLevelText(v.elo);
  head.append(h('div', 'muted', next ?? 'No CS2 Elo yet'));
  top.append(head);
  card.append(top);

  const range = levelBar(v.elo);
  const level = levelFor(v.elo);
  if (range && level !== null) {
    const bar = h('div', 'bar');
    bar.title = range.nextMin === null ? `Level 20 from ${range.min} Elo` : `Level ${level}: ${range.min}–${range.max} Elo`;
    const fill = h('div', 'bar-fill');
    fill.style.width = `${range.pct}%`;
    fill.style.background = levelColor(level);
    bar.append(fill);
    const ends = h('div', 'bar-ends');
    ends.append(h('span', 'muted', String(range.min)), h('span', 'muted', range.nextMin === null ? 'Top level' : String(range.nextMin)));
    card.append(bar, ends);
  }

  const row = h('div', 'profile-stats');
  if (!v.statsLoaded) row.append(h('span', 'muted', 'Loading…'));
  else if (!v.stats) row.append(h('span', 'muted', UNAVAILABLE));
  else if (v.stats.matches === 0) row.append(h('span', 'muted', 'No recent CS2 matches'));
  else {
    row.append(h('span', 'label', `Last ${v.stats.matches}`));
    row.append(stat('K/D', fixed(v.stats.kd, 2)), stat('ADR', fixed(v.stats.adr, 1)), stat('HS', pct(v.stats.hs)),
      stat('Win', pct(v.stats.winRate)));
  }
  card.append(row);
  return card;
}

/** "+23" in green / "−19" in red, for one match row. */
export function deltaChip(matchId: string, delta: number): HTMLElement {
  const chip = h('span', `delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}`, deltaText(delta));
  chip.dataset.hxMatch = matchId;
  chip.title = 'Elo won or lost in this match';
  return chip;
}
