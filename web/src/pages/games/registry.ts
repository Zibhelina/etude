// Game catalog registry, hub filter metadata, i18n fallback helpers, and Sinuca match stats for `/games`.
// Pure TypeScript (no asset imports) so both the web bundle and Node tests can import this module cleanly.

export type LivingWorldGameId = "lumina-grove" | "aether-drift" | "sonora" | "shanshui";

export type EducationalGameId =
  | "exotherm"
  | "slipstream"
  | "lysis"
  | "overclock"
  | "babel-express";

export type TabletopGameId = "sinuca" | "air-hockey" | "impostor" | "charades";

export type GameId = LivingWorldGameId | EducationalGameId | TabletopGameId;

export type EducationalGameCategory = "science" | "math" | "languages";

export type GameCategory = "all" | "worlds" | EducationalGameCategory | "tabletop";

export interface GameEntry {
  readonly id: GameId;
  readonly route: string;
  readonly category: Exclude<GameCategory, "all">;
  readonly titleKey: string;
  readonly subtitleKey: string;
  readonly playersKey: string;
  readonly badgeKey: string;
  readonly subjectKey?: string;
}

export interface LivingWorldEntry {
  readonly id: LivingWorldGameId;
  readonly route: string;
  readonly titleKey: string;
  readonly subtitleKey: string;
  readonly badgeKey: string;
  readonly genreKey: string;
  readonly playersKey: string;
}

export interface EducationalGameEntry {
  readonly id: EducationalGameId;
  readonly route: string;
  readonly category: EducationalGameCategory;
  readonly titleKey: string;
  readonly titleFallback: string;
  readonly subtitleKey: string;
  readonly subtitleFallback: string;
  readonly badgeKey: string;
  readonly badgeFallback: string;
  readonly subjectKey: string;
  readonly subjectFallback: string;
  readonly playersKey: string;
  readonly playersFallback: string;
}

export interface CategoryFilterDef {
  readonly id: GameCategory;
  readonly labelKey: string;
  readonly labelFallback: string;
}

export const HUB_KEYS = {
  storeSubtitle: "games.hub.storeSubtitle",
  filterAria: "games.hub.filterAria",
  filterAll: "games.hub.filterAll",
  filterWorlds: "games.worlds.heading",
  filterScience: "games.hub.filterScience",
  filterMath: "games.hub.filterMath",
  filterLanguages: "games.hub.filterLanguages",
  filterTabletop: "games.hub.filterTabletop",
  originalsHeading: "games.hub.originalsHeading",
  originalsSubtitle: "games.hub.originalsSubtitle",
  tabletopHeading: "games.hub.tabletopHeading",
  tabletopSubtitle: "games.hub.tabletopSubtitle",
  dailyBadge: "games.shared.dailyBadge",
  dailyStamp: "games.hub.dailyStamp",
  dailyDoneAria: "games.hub.dailyDoneAria",
  bestScore: "games.shared.bestScore",
  play: "games.shared.play",
  openGameAria: "games.hub.openGameAria",
  loadErrorTitle: "games.hub.loadErrorTitle",
  loadErrorBody: "games.hub.loadErrorBody",
  retry: "games.hub.retry",
  backToGames: "games.shared.backToGames",
} as const;

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

/** Resolves a hub translation key when merged into locale catalogs, falling back cleanly before merge. */
export function hubText(
  t: TranslateFn,
  key: string,
  fallback: string,
  params?: Record<string, string | number>,
): string {
  const out = t(key, params);
  if (out !== key) return out;
  if (!params) return fallback;
  return fallback.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

export const GAME_CATEGORIES: readonly CategoryFilterDef[] = [
  { id: "all", labelKey: HUB_KEYS.filterAll, labelFallback: "All" },
  { id: "worlds", labelKey: HUB_KEYS.filterWorlds, labelFallback: "3D Living Worlds" },
  { id: "science", labelKey: HUB_KEYS.filterScience, labelFallback: "Science" },
  { id: "math", labelKey: HUB_KEYS.filterMath, labelFallback: "Math & Logic" },
  { id: "languages", labelKey: HUB_KEYS.filterLanguages, labelFallback: "Languages" },
  { id: "tabletop", labelKey: HUB_KEYS.filterTabletop, labelFallback: "Tabletop" },
];

export const LIVING_WORLDS_CATALOG: readonly LivingWorldEntry[] = [
  {
    id: "lumina-grove",
    route: "/games/lumina-grove",
    titleKey: "games.luminaGrove.title",
    subtitleKey: "games.luminaGrove.subtitle",
    badgeKey: "games.luminaGrove.badge",
    genreKey: "games.luminaGrove.genre",
    playersKey: "games.worlds.tag3d",
  },
  {
    id: "aether-drift",
    route: "/games/aether-drift",
    titleKey: "games.aetherDrift.title",
    subtitleKey: "games.aetherDrift.subtitle",
    badgeKey: "games.aetherDrift.badge",
    genreKey: "games.aetherDrift.genre",
    playersKey: "games.worlds.tag3d",
  },
  {
    id: "sonora",
    route: "/games/sonora",
    titleKey: "games.sonora.title",
    subtitleKey: "games.sonora.subtitle",
    badgeKey: "games.sonora.badge",
    genreKey: "games.sonora.genre",
    playersKey: "games.worlds.tag3d",
  },
  {
    id: "shanshui",
    route: "/games/shanshui",
    titleKey: "games.shanshui.title",
    subtitleKey: "games.shanshui.subtitle",
    badgeKey: "games.shanshui.badge",
    genreKey: "games.shanshui.genre",
    playersKey: "games.worlds.tag3d",
  },
];

const LIVING_WORLD_ID_SET: ReadonlySet<string> = new Set(LIVING_WORLDS_CATALOG.map((g) => g.id));

export function isLivingWorldGameId(value: string | null | undefined): value is LivingWorldGameId {
  return typeof value === "string" && LIVING_WORLD_ID_SET.has(value);
}

/** Ordered for balanced 2-up hero row (dark + daylight) above 3-up second row on desktop. */
export const EDUCATIONAL_GAMES: readonly EducationalGameEntry[] = [
  {
    id: "exotherm",
    route: "/games/exotherm",
    category: "science",
    titleKey: "games.exotherm.title",
    titleFallback: "Exotherm",
    subtitleKey: "games.exotherm.subtitle",
    subtitleFallback:
      "Drop reagents into a live flask, ignite chain reactions, and draft catalysts before meltdown.",
    badgeKey: "games.exotherm.badge",
    badgeFallback: "Chain puzzle",
    subjectKey: "games.exotherm.subjectTag",
    subjectFallback: "Chemistry",
    playersKey: "games.exotherm.playersTag",
    playersFallback: "1P · 4 min",
  },
  {
    id: "slipstream",
    route: "/games/slipstream",
    category: "math",
    titleKey: "games.slipstream.title",
    titleFallback: "Slipstream",
    subtitleKey: "games.slipstream.subtitle",
    subtitleFallback:
      "Sculpt smooth calculus slopes in sunlit limestone, launch your sled, and chase the fastest curve.",
    badgeKey: "games.slipstream.badge",
    badgeFallback: "Curve racer",
    subjectKey: "games.slipstream.subjectTag",
    subjectFallback: "Calculus",
    playersKey: "games.slipstream.playersTag",
    playersFallback: "1P · 3 min",
  },
  {
    id: "lysis",
    route: "/games/lysis",
    category: "science",
    titleKey: "games.lysis.title",
    titleFallback: "LYSIS",
    subtitleKey: "games.lysis.subtitle",
    subtitleFallback: "Pilot a macrophage. Match shapes, ride the fever, stop the outbreak.",
    badgeKey: "games.lysis.badge",
    badgeFallback: "Roguelite",
    subjectKey: "games.lysis.subjectTag",
    subjectFallback: "Immunology",
    playersKey: "games.lysis.playersTag",
    playersFallback: "1P · 5 min",
  },
  {
    id: "overclock",
    route: "/games/overclock",
    category: "math",
    titleKey: "games.overclock.title",
    titleFallback: "Overclock",
    subtitleKey: "games.overclock.subtitle",
    subtitleFallback:
      "Wire gold logic gates on a ceramic die and push the clock to 64 Hz.",
    badgeKey: "games.overclock.badge",
    badgeFallback: "Digital logic",
    subjectKey: "games.overclock.subjectTag",
    subjectFallback: "Circuits",
    playersKey: "games.overclock.playersTag",
    playersFallback: "1P · 5 min",
  },
  {
    id: "babel-express",
    route: "/games/babel-express",
    category: "languages",
    titleKey: "games.babel.title",
    titleFallback: "Babel Express",
    subtitleKey: "games.babel.subtitle",
    subtitleFallback:
      "Decode scripts from station clues and route trains in real word order.",
    badgeKey: "games.babel.badge",
    badgeFallback: "Deduction",
    subjectKey: "games.babel.subjectTag",
    subjectFallback: "Languages",
    playersKey: "games.babel.playersTag",
    playersFallback: "1P · 5 min",
  },
];

const EDUCATIONAL_ID_SET: ReadonlySet<string> = new Set(EDUCATIONAL_GAMES.map((g) => g.id));

export function isEducationalGameId(value: string | null | undefined): value is EducationalGameId {
  return typeof value === "string" && EDUCATIONAL_ID_SET.has(value);
}

export function filterEducationalGames(category: GameCategory): readonly EducationalGameEntry[] {
  if (category === "all") return EDUCATIONAL_GAMES;
  if (category === "tabletop" || category === "worlds") return [];
  return EDUCATIONAL_GAMES.filter((g) => g.category === category);
}

export const GAMES_CATALOG: readonly GameEntry[] = [
  ...LIVING_WORLDS_CATALOG.map(
    (g): GameEntry => ({
      id: g.id,
      route: g.route,
      category: "worlds",
      titleKey: g.titleKey,
      subtitleKey: g.subtitleKey,
      playersKey: g.playersKey,
      badgeKey: g.badgeKey,
      subjectKey: g.genreKey,
    }),
  ),
  ...EDUCATIONAL_GAMES.map(
    (g): GameEntry => ({
      id: g.id,
      route: g.route,
      category: g.category,
      titleKey: g.titleKey,
      subtitleKey: g.subtitleKey,
      playersKey: g.playersKey,
      badgeKey: g.badgeKey,
      subjectKey: g.subjectKey,
    }),
  ),
  {
    id: "sinuca",
    route: "/games/sinuca",
    category: "tabletop",
    titleKey: "games.sinuca.title",
    subtitleKey: "games.sinuca.subtitle",
    playersKey: "games.sinuca.playersTag",
    badgeKey: "games.sinuca.badge",
  },
  {
    id: "air-hockey",
    route: "/games/air-hockey",
    category: "tabletop",
    titleKey: "games.hockey.title",
    subtitleKey: "games.hockey.subtitle",
    playersKey: "games.hockey.playersTag",
    badgeKey: "games.hockey.badge",
  },
  {
    id: "impostor",
    route: "/games/impostor",
    category: "tabletop",
    titleKey: "games.impostor.title",
    subtitleKey: "games.impostor.subtitle",
    playersKey: "games.impostor.playersTag",
    badgeKey: "games.impostor.badge",
  },
  {
    id: "charades",
    route: "/games/charades",
    category: "tabletop",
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
    const num = (k: string) =>
      typeof r[k] === "number" && Number.isFinite(r[k]) && r[k] >= 0 ? Math.floor(r[k]) : 0;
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
