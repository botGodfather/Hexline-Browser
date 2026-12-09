// Who you are on Faceit, for the MultiTool popup's Faceit row: saved to storage.local.faceitSelf from faceit.com pages
// (your session, your player's Elo, today's change from your Elo history). Pure helpers; content.ts does the loading.
import { eloChange, startOfDay, type EloRow } from './profile-data';
import { eloOf } from './shared';
import type { FaceitPlayer } from './types';

export const SELF_KEY = 'faceitSelf';
/** When loading it was last tried (epoch ms), so a failure (signed out, Faceit busy) waits too. */
export const SELF_TRIED_KEY = 'faceitSelfTriedAt';

export interface FaceitSelf {
  id: string;
  nickname: string;
  elo: number | null;
  /** Elo won (+) or lost (−) since local midnight of `at`; null when unknown. */
  todayDelta: number | null;
  /** When it was saved (epoch ms). */
  at: number;
}

/** Look again at most this often while you browse faceit.com. */
export const SELF_REFRESH_MS = 10 * 60_000;

/** The signed-in user from faceit.com's `users/v1/sessions/me`: id (or guid) and nickname; null when signed out. */
export function parseMe(raw: unknown): { id: string; nickname: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = ((raw as { payload?: unknown }).payload ?? raw) as Record<string, unknown> | null;
  if (!p || typeof p !== 'object') return null;
  const id = typeof p.id === 'string' ? p.id : typeof p.guid === 'string' ? p.guid : '';
  const nickname = typeof p.nickname === 'string' ? p.nickname : '';
  return id ? { id, nickname } : null;
}

/** Stands for a `sessions/me` request that failed (network, Faceit busy, not JSON): nothing is known then. */
export const ME_FAILED: unique symbol = Symbol('me failed');

/** Stands for a `sessions/me` request refused with 401 or 403: nobody is signed in. */
export const ME_DENIED: unique symbol = Symbol('me denied');

/** What a `sessions/me` answer means: the signed-in user; 'signed-out' when the request worked but names nobody, or was
 *  refused (401/403) (the saved account must go, so the popup doesn't show an old one); 'unknown' when the request
 *  failed otherwise (keep what is saved). */
export function meOutcome(raw: unknown): { id: string; nickname: string } | 'signed-out' | 'unknown' {
  if (raw === ME_FAILED) return 'unknown';
  if (raw === ME_DENIED) return 'signed-out';
  return parseMe(raw) ?? 'signed-out';
}

/** What to save: the player's Elo and nickname, today's change from the history; null without the player. */
export function selfRecord(me: { id: string; nickname: string }, player: FaceitPlayer | null, rows: EloRow[] | null,
  now: number): FaceitSelf | null {
  if (!player) return null;
  const elo = eloOf(player.games?.cs2?.faceit_elo);
  const todayDelta = rows ? eloChange(rows, elo, startOfDay(now), now) : null;
  return { id: me.id, nickname: player.nickname || me.nickname, elo: elo === null ? null : Math.round(elo), todayDelta, at: now };
}

const fresh = (t: number | undefined, now: number): boolean => t !== undefined && t <= now && now - t <= SELF_REFRESH_MS;

/** Worth loading again: not tried in the last few minutes, and nothing saved, saved too long ago, or saved "in the
 *  future" (the clock moved back). */
export function selfDue(saved: FaceitSelf | undefined, now: number, triedAt?: number): boolean {
  return !fresh(triedAt, now) && !fresh(saved?.at, now);
}
