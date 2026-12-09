// Map vote state from Faceit's internal match payload (`voting.map`), read defensively: which maps are picked or
// dropped, which team chose each, whose turn it is and what that turn does. Field names beyond entities/pick are
// inferred; anything unknown stays empty or null. Pure: no DOM.
import { normaliseMap } from './shared';

export type Side = 0 | 1;
export interface VoteState {
  /** Normalised keys of picked / dropped maps. */
  picked: string[];
  dropped: string[];
  /** Which team (0 = faction1, 1 = faction2) dropped or picked a map, by map key, where the payload says. */
  by: Record<string, Side>;
  /** Whose turn it is in the vote, null when the payload doesn't say. */
  turn: Side | null;
  /** What the current turn does, when the payload says; null means a ban (Faceit 5v5 drops until one map is left). */
  action: 'pick' | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A vote entity's (or plain string's) normalised map key, "" when it has none. */
export const entityKey = (x: unknown): string => {
  const o = obj(x);
  return normaliseMap(o ? str(o.guid) || str(o.class_name) || str(o.game_map_id) || str(o.name) : str(x));
};

/** "faction1"/"faction2" or a team's own id (also as { faction | side | id }) → 0/1; anything else null. Bare 1/2 only
 *  when `numeric` (who chose a map), never for the turn, where a number may be a step counter. */
function sideOf(v: unknown, ids: string[], numeric: boolean): Side | null {
  const o = obj(v);
  const raw = o ? o.faction ?? o.side ?? o.id : v;
  if (typeof raw === 'number' && !numeric) return null;
  const s = str(raw).toLowerCase();
  if (!s) return null;
  if (s === 'faction1' || (numeric && s === '1')) return 0;
  if (s === 'faction2' || (numeric && s === '2')) return 1;
  const i = ids.indexOf(s);
  return i === -1 ? null : (i as Side);
}

const DROP = /^(drop|dropped|ban|banned)$/i;
const PICK = /^(pick|picked|selected)$/i;
const chooser = (o: Obj | null): unknown => o?.selected_by ?? o?.selectedBy ?? o?.dropped_by ?? o?.picked_by ?? o?.faction;

/** The vote state from the `voting.map` object; `ids` are the two teams' own ids (lower case, "" when missing). */
export function voteState(vote: Obj | null, ids: string[]): VoteState {
  const picked = new Set<string>();
  const dropped = new Set<string>();
  const by: Record<string, Side> = {};
  const note = (x: unknown, into: Set<string> | null): void => {
    const key = entityKey(x);
    if (!key) return;
    const o = obj(x);
    const status = str(o?.status);
    const set = into ?? (DROP.test(status) ? dropped : PICK.test(status) ? picked : null);
    if (!set) return;
    set.add(key);
    const side = sideOf(chooser(o), ids, true);
    if (side !== null) by[key] = side;
  };
  for (const e of arr(vote?.entities)) note(e, null);
  for (const e of arr(vote?.pick)) note(e, picked);
  for (const f of ['dropped', 'drop', 'banned']) for (const e of arr(vote?.[f])) note(e, dropped);
  const turnRaw = vote?.current_turn ?? vote?.currentTurn ?? vote?.turn ?? vote?.current_voter;
  const act = str(vote?.current_action ?? vote?.action).toLowerCase();
  return {
    picked: [...picked], dropped: [...dropped], by, turn: sideOf(turnRaw, ids, false),
    action: act === 'pick' ? 'pick' : null,
  };
}
