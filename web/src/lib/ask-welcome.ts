// Contextual welcome message catalog for Ask Etude's empty chat state.
// Selects a localized (title, subtitle) pair based on special dates / holidays,
// day of week, time of day, calendar milestones, and optional study status.
// Pure module (no React / DOM imports) so Node tests can exercise every rule.

export type WelcomeCategory = "holiday" | "milestone" | "weekday" | "timeOfDay" | "study";

export type TimeBand =
  | "lateNight"    // 00:00 - 04:59
  | "earlyMorning" // 05:00 - 07:59
  | "morning"      // 08:00 - 11:59
  | "midday"       // 12:00 - 13:59
  | "afternoon"    // 14:00 - 17:59
  | "evening"      // 18:00 - 21:59
  | "night";       // 22:00 - 23:59

export type HolidayId =
  | "newYear"
  | "lunarNewYear"
  | "valentines"
  | "leapDay"
  | "womensDay"
  | "piDay"
  | "aprilFools"
  | "easter"
  | "earthDay"
  | "mayDay"
  | "programmersDay"
  | "halloween"
  | "christmasEve"
  | "christmas"
  | "newYearsEve"
  | "friday13";

export interface WelcomeTodayContext {
  due?: number;
  decks?: number;
}

export interface AskWelcomeSelection {
  id: string;
  category: WelcomeCategory;
  titleKey: string;
  subtitleKey: string;
}

export interface AskWelcomeMessage extends AskWelcomeSelection {
  title: string;
  subtitle: string;
}

type Translate = (key: string) => string;

interface WeightedCandidate {
  id: string;
  category: WelcomeCategory;
  weight: number;
  titleKeys: readonly string[];
  subtitleKeys: readonly string[];
}

// Verified Lunar New Year (Chinese New Year, CST/UTC+8) dates 2024-2040.
const LUNAR_NEW_YEAR: Readonly<Record<number, readonly [month: number, day: number]>> = {
  2024: [2, 10],
  2025: [1, 29],
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
  2031: [1, 23],
  2032: [2, 11],
  2033: [1, 31],
  2034: [2, 19],
  2035: [2, 8],
  2036: [1, 28],
  2037: [2, 15],
  2038: [2, 4],
  2039: [1, 24],
  2040: [2, 12],
};

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const SUBTITLES = {
  general: [
    "agent.welcome.sub.general.1",
    "agent.welcome.sub.general.2",
    "agent.welcome.sub.general.3",
    "agent.welcome.sub.general.4",
    "agent.welcome.sub.general.5",
  ],
  lateNight: [
    "agent.welcome.sub.lateNight.1",
    "agent.welcome.sub.lateNight.2",
    "agent.welcome.sub.lateNight.3",
  ],
  morning: [
    "agent.welcome.sub.morning.1",
    "agent.welcome.sub.morning.2",
  ],
  evening: [
    "agent.welcome.sub.evening.1",
    "agent.welcome.sub.evening.2",
  ],
  friday: [
    "agent.welcome.sub.friday.1",
    "agent.welcome.sub.friday.2",
  ],
  weekend: [
    "agent.welcome.sub.weekend.1",
    "agent.welcome.sub.weekend.2",
  ],
  monday: [
    "agent.welcome.sub.monday.1",
    "agent.welcome.sub.monday.2",
  ],
  firstOfMonth: [
    "agent.welcome.sub.firstOfMonth.1",
  ],
  allDone: [
    "agent.welcome.sub.allDone.1",
  ],
} as const;

const WEEKDAY_TITLES: Readonly<Record<(typeof WEEKDAY_KEYS)[number], readonly string[]>> = {
  sun: ["agent.welcome.weekday.sun.1", "agent.welcome.weekday.sun.2"],
  mon: ["agent.welcome.weekday.mon.1", "agent.welcome.weekday.mon.2"],
  tue: ["agent.welcome.weekday.tue.1", "agent.welcome.weekday.tue.2"],
  wed: ["agent.welcome.weekday.wed.1", "agent.welcome.weekday.wed.2"],
  thu: ["agent.welcome.weekday.thu.1", "agent.welcome.weekday.thu.2"],
  fri: ["agent.welcome.weekday.fri.1", "agent.welcome.weekday.fri.2"],
  sat: ["agent.welcome.weekday.sat.1", "agent.welcome.weekday.sat.2"],
};

const TIME_TITLES: Readonly<Record<TimeBand, readonly string[]>> = {
  lateNight: ["agent.welcome.time.lateNight.1", "agent.welcome.time.lateNight.2"],
  earlyMorning: ["agent.welcome.time.earlyMorning.1", "agent.welcome.time.morning.1"],
  morning: ["agent.welcome.time.morning.1", "agent.welcome.time.morning.2"],
  midday: ["agent.welcome.time.afternoon.1", "agent.welcome.time.midday.2"],
  afternoon: ["agent.welcome.time.afternoon.1", "agent.welcome.time.afternoon.2"],
  evening: ["agent.welcome.time.evening.1", "agent.welcome.time.evening.2"],
  night: ["agent.welcome.time.night.1", "agent.welcome.time.night.2"],
};

const HOLIDAY_IDS: readonly HolidayId[] = [
  "newYear",
  "lunarNewYear",
  "valentines",
  "leapDay",
  "womensDay",
  "piDay",
  "aprilFools",
  "easter",
  "earthDay",
  "mayDay",
  "programmersDay",
  "halloween",
  "christmasEve",
  "christmas",
  "newYearsEve",
  "friday13",
];

/** Complete sorted list of i18n keys referenced by the Ask welcome catalog. */
export const ASK_WELCOME_KEYS: readonly string[] = (() => {
  const keys = new Set<string>();
  for (const id of HOLIDAY_IDS) {
    keys.add(`agent.welcome.holiday.${id}.title`);
    keys.add(`agent.welcome.holiday.${id}.sub`);
  }
  keys.add("agent.welcome.milestone.firstOfMonth.title");
  keys.add("agent.welcome.study.allDone.title");
  for (const list of Object.values(WEEKDAY_TITLES)) for (const k of list) keys.add(k);
  for (const list of Object.values(TIME_TITLES)) for (const k of list) keys.add(k);
  for (const list of Object.values(SUBTITLES)) for (const k of list) keys.add(k);
  return [...keys].sort();
})();

/** Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Sunday. Returns [month 1..12, day 1..31]. */
export function gregorianEaster(year: number): readonly [month: number, day: number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Detects a globally recognizable holiday or special date on the user's local calendar. */
export function detectHoliday(date: Date): HolidayId | null {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (month === 1 && day === 1) return "newYear";
  const lny = LUNAR_NEW_YEAR[year];
  if (lny && month === lny[0] && day === lny[1]) return "lunarNewYear";
  if (month === 2 && day === 14) return "valentines";
  if (month === 2 && day === 29) return "leapDay";
  if (month === 3 && day === 8) return "womensDay";
  if (month === 3 && day === 14) return "piDay";
  if (month === 4 && day === 1) return "aprilFools";
  const [eMonth, eDay] = gregorianEaster(year);
  if (month === eMonth && day === eDay) return "easter";
  if (month === 4 && day === 22) return "earthDay";
  if (month === 5 && day === 1) return "mayDay";
  // 256th day of the year: Sep 12 in leap years, Sep 13 otherwise.
  if (month === 9 && day === (isLeapYear(year) ? 12 : 13)) return "programmersDay";
  if (month === 10 && day === 31) return "halloween";
  if (month === 12 && day === 24) return "christmasEve";
  if (month === 12 && day === 25) return "christmas";
  if (month === 12 && day === 31) return "newYearsEve";
  if (date.getDay() === 5 && day === 13) return "friday13";
  return null;
}

export function timeBandForHour(hour: number): TimeBand {
  if (hour < 5) return "lateNight";
  if (hour < 8) return "earlyMorning";
  if (hour < 12) return "morning";
  if (hour < 14) return "midday";
  if (hour < 18) return "afternoon";
  if (hour < 22) return "evening";
  return "night";
}

// Deterministic 32-bit mix (Mulberry32 step) so a seed cleanly picks category, title, and subtitle.
function mix(seed: number): number {
  let x = (seed | 0) + 0x6d2b79f5;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

export function hashSeed(input: string | number): number {
  if (typeof input === "number" && Number.isFinite(input)) return input >>> 0;
  const s = String(input);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickFrom<T>(items: readonly T[], unit: number): T {
  const idx = Math.min(items.length - 1, Math.floor(unit * items.length));
  return items[idx];
}

function subtitlesForWeekday(dayOfWeek: number, band: TimeBand): readonly string[] {
  if (band === "lateNight") return [...SUBTITLES.lateNight, SUBTITLES.general[0]];
  if (dayOfWeek === 5) return [...SUBTITLES.friday, SUBTITLES.general[0], SUBTITLES.general[1]];
  if (dayOfWeek === 0 || dayOfWeek === 6) return [...SUBTITLES.weekend, SUBTITLES.general[0], SUBTITLES.general[1]];
  if (dayOfWeek === 1) return [...SUBTITLES.monday, SUBTITLES.general[0], SUBTITLES.general[2]];
  return SUBTITLES.general;
}

function subtitlesForTimeBand(band: TimeBand, dayOfWeek: number): readonly string[] {
  switch (band) {
    case "lateNight":
      return SUBTITLES.lateNight;
    case "earlyMorning":
    case "morning":
      return [...SUBTITLES.morning, SUBTITLES.general[0], SUBTITLES.general[1]];
    case "evening":
    case "night":
      return [...SUBTITLES.evening, SUBTITLES.general[0], SUBTITLES.general[1]];
    case "midday":
    case "afternoon":
      return dayOfWeek === 5
        ? [...SUBTITLES.friday, ...SUBTITLES.general]
        : SUBTITLES.general;
  }
}

/** Picks which welcome message keys to show for a given local date, study snapshot, and seed. */
export function selectAskWelcome(opts: {
  now?: Date;
  today?: WelcomeTodayContext | null;
  seed?: number | string;
} = {}): AskWelcomeSelection {
  const now = opts.now ?? new Date();
  const baseSeed = hashSeed(opts.seed ?? Math.floor(Math.random() * 0xffffffff));

  // 1. Holidays & special dates always take priority on that calendar day.
  const holiday = detectHoliday(now);
  if (holiday) {
    return {
      id: `holiday.${holiday}`,
      category: "holiday",
      titleKey: `agent.welcome.holiday.${holiday}.title`,
      subtitleKey: `agent.welcome.holiday.${holiday}.sub`,
    };
  }

  const dayOfWeek = now.getDay();
  const weekdayKey = WEEKDAY_KEYS[dayOfWeek];
  const band = timeBandForHour(now.getHours());

  // 2. Build weighted pool for regular days.
  // Late night favors time-of-day (relatable owl greeting); Fridays & weekends favor weekday slightly.
  const isLateNight = band === "lateNight";
  const isFridayOrWeekend = dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
  const weekdayWeight = isLateNight ? 20 : isFridayOrWeekend ? 55 : 45;
  const timeWeight = isLateNight ? 70 : isFridayOrWeekend ? 38 : 45;

  const candidates: WeightedCandidate[] = [
    {
      id: `weekday.${weekdayKey}`,
      category: "weekday",
      weight: weekdayWeight,
      titleKeys: WEEKDAY_TITLES[weekdayKey],
      subtitleKeys: subtitlesForWeekday(dayOfWeek, band),
    },
    {
      id: `time.${band}`,
      category: "timeOfDay",
      weight: timeWeight,
      titleKeys: TIME_TITLES[band],
      subtitleKeys: subtitlesForTimeBand(band, dayOfWeek),
    },
  ];

  // First day of a non-holiday month gets a gentle milestone slot.
  if (now.getDate() === 1) {
    candidates.push({
      id: "milestone.firstOfMonth",
      category: "milestone",
      weight: 22,
      titleKeys: ["agent.welcome.milestone.firstOfMonth.title"],
      subtitleKeys: [...SUBTITLES.firstOfMonth, SUBTITLES.general[0]],
    });
  }

  // When the user has decks and finished every due review today, mix in a quiet "all caught up" nod.
  const decks = opts.today?.decks ?? 0;
  const due = opts.today?.due ?? 0;
  if (opts.today && decks > 0 && due === 0) {
    candidates.push({
      id: "study.allDone",
      category: "study",
      weight: 18,
      titleKeys: ["agent.welcome.study.allDone.title"],
      subtitleKeys: SUBTITLES.allDone,
    });
  }

  const totalWeight = candidates.reduce((sum, c) => sum + c.weight, 0);
  let r = mix(baseSeed) * totalWeight;
  let chosen = candidates[0];
  for (const c of candidates) {
    r -= c.weight;
    if (r <= 0) {
      chosen = c;
      break;
    }
  }

  const titleKey = pickFrom(chosen.titleKeys, mix(baseSeed + 101));
  const subtitleKey = pickFrom(chosen.subtitleKeys, mix(baseSeed + 211));

  return {
    id: chosen.id,
    category: chosen.category,
    titleKey,
    subtitleKey,
  };
}

/** Resolves a contextual welcome message through Etude's translator `t`. */
export function pickAskWelcome(
  t: Translate,
  opts: { now?: Date; today?: WelcomeTodayContext | null; seed?: number | string } = {},
): AskWelcomeMessage {
  const picked = selectAskWelcome(opts);
  return {
    ...picked,
    title: t(picked.titleKey),
    subtitle: t(picked.subtitleKey),
  };
}

const BAND_BOUNDARY_HOURS = [0, 5, 8, 12, 14, 18, 22] as const;

/** Milliseconds until the next time-of-day band or midnight boundary (minimum 1s). */
export function msUntilNextWelcomeBoundary(now = new Date()): number {
  const h = now.getHours();
  const nextHour = BAND_BOUNDARY_HOURS.find((b) => b > h);
  const target =
    nextHour !== undefined
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), nextHour, 0, 0, 0)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1000, target.getTime() - now.getTime() + 500);
}
