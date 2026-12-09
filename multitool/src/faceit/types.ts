// FACEIT Data API v4 shapes, only the fields MultiTool uses. Stat values arrive as strings.
export interface FaceitPlayer {
  player_id: string;
  nickname: string;
  avatar?: string;
  games?: { cs2?: { faceit_elo?: number; skill_level?: number; game_player_id?: string } };
}

export interface FaceitSegment {
  label: string;
  mode?: string;
  stats: Record<string, string>;
}

export interface FaceitLifetime {
  lifetime: Record<string, string>;
  segments?: FaceitSegment[];
}

export interface FaceitGameStats {
  items: { stats: Record<string, string> }[];
}

export interface FaceitHistory {
  items: { match_id: string; started_at?: number; finished_at?: number; results?: { winner?: string }; teams?: unknown }[];
}

export interface FaceitRosterPlayer { player_id: string; nickname: string; game_skill_level?: number }

export interface FaceitMatch {
  match_id: string;
  status?: string;
  teams: { faction1: { roster: FaceitRosterPlayer[] }; faction2: { roster: FaceitRosterPlayer[] } };
  voting?: { map?: { pick?: string[] } };
}

/** One recent match, with numbers converted from Faceit's strings.
 *  A stat Faceit left out is null (not 0), so callers must skip nulls when averaging. */
export interface RecentMatch {
  matchId: string;
  win: boolean;
  kills: number | null;
  deaths: number | null;
  kd: number | null;
  adr: number | null;
  headshotPct: number | null;
  map: string;
  createdAt: number;
  /** "K/R Ratio". */
  kr: number | null;
  /** Faceit's "Score" as sent ("13 / 9"), null when missing. */
  score: string | null;
  rounds: number | null;
  /** 1v1 + 1v2 clutches faced and won; null when Faceit sent none of the fields. */
  clutchCount: number | null;
  clutchWins: number | null;
  entryCount: number | null;
  entryWins: number | null;
  utilityDamage: number | null;
}

/** One map's lifetime numbers for one player. */
export interface MapStat {
  map: string;
  matches: number;
  wins: number;
}
