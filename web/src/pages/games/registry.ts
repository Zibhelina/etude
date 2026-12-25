// Game catalog registry and local match stats for Etude Games (`/games`).
// Works 100% client-side across Desktop, iPad, Phone, and Serverless Web Edition (`etude.study/app`).

export type GameId = "sinuca" | "air-hockey" | "impostor" | "charades";

export interface GameEntry {
  readonly id: GameId;
  readonly route: string;
  readonly titleKey: string;
  readonly subtitleKey: string;
  readonly playersKey: string;
  readonly badgeKey: string;
}

export const GAMES_CATALOG: readonly GameEntry[] = [
  {
    id: "sinuca",
    route: "/games/sinuca",
    titleKey: "games.sinuca.title",
    subtitleKey: "games.sinuca.subtitle",
    playersKey: "games.sinuca.playersTag",
    badgeKey: "games.sinuca.badge",
  },
  {
    id: "air-hockey",
    route: "/games/air-hockey",
    titleKey: "games.hockey.title",
    subtitleKey: "games.hockey.subtitle",
    playersKey: "games.hockey.playersTag",
    badgeKey: "games.hockey.badge",
  },
  {
    id: "impostor",
    route: "/games/impostor",
    titleKey: "games.impostor.title",
    subtitleKey: "games.impostor.subtitle",
    playersKey: "games.impostor.playersTag",
    badgeKey: "games.impostor.badge",
  },
  {
    id: "charades",
    route: "/games/charades",
    titleKey: "games.charades.title",
    subtitleKey: "games.charades.subtitle",
    playersKey: "games.charades.playersTag",
    badgeKey: "games.charades.badge",
  },
];

export interface SinucaStats {
  matchesPlayed: number;
  p1Wins: number;
  p2Wins: number;
  botWins: number;
  humanVsBotWins: number;
  ballsPotted: number;
  bestStreak: number;
}

const STATS_KEY = "etude.games.sinuca.stats.v1";

const EMPTY_STATS: SinucaStats = {
  matchesPlayed: 0,
  p1Wins: 0,
  p2Wins: 0,
  botWins: 0,
  humanVsBotWins: 0,
  ballsPotted: 0,
  bestStreak: 0,
};

export function loadSinucaStats(): SinucaStats {
  try {
    const raw = globalThis.localStorage?.getItem(STATS_KEY);
    if (!raw) return { ...EMPTY_STATS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...EMPTY_STATS };
    const r = parsed as Record<string, unknown>;
    const num = (k: string) => (typeof r[k] === "number" && Number.isFinite(r[k]) && r[k] >= 0 ? Math.floor(r[k]) : 0);
    return {
      matchesPlayed: num("matchesPlayed"),
      p1Wins: num("p1Wins"),
      p2Wins: num("p2Wins"),
      botWins: num("botWins"),
      humanVsBotWins: num("humanVsBotWins"),
      ballsPotted: num("ballsPotted"),
      bestStreak: num("bestStreak"),
    };
  } catch {
    return { ...EMPTY_STATS };
  }
}

export function saveSinucaStats(stats: SinucaStats): void {
  try {
    globalThis.localStorage?.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function recordSinucaMatch(opts: {
  mode: "2p" | "bot" | "free";
  winner: 1 | 2;
  ballsPotted: number;
  maxRun: number;
}): SinucaStats {
  const prev = loadSinucaStats();
  if (opts.mode === "free") {
    const next: SinucaStats = {
      ...prev,
      ballsPotted: prev.ballsPotted + opts.ballsPotted,
      bestStreak: Math.max(prev.bestStreak, opts.maxRun),
    };
    saveSinucaStats(next);
    return next;
  }
  const next: SinucaStats = {
    matchesPlayed: prev.matchesPlayed + 1,
    p1Wins: prev.p1Wins + (opts.mode === "2p" && opts.winner === 1 ? 1 : 0),
    p2Wins: prev.p2Wins + (opts.mode === "2p" && opts.winner === 2 ? 1 : 0),
    humanVsBotWins: prev.humanVsBotWins + (opts.mode === "bot" && opts.winner === 1 ? 1 : 0),
    botWins: prev.botWins + (opts.mode === "bot" && opts.winner === 2 ? 1 : 0),
    ballsPotted: prev.ballsPotted + opts.ballsPotted,
    bestStreak: Math.max(prev.bestStreak, opts.maxRun),
  };
  saveSinucaStats(next);
  return next;
}
