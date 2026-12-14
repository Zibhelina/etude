import type { Db, Row } from "./db.ts";
import type { CardRow, SchedulerDef, Grade, PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import { DAY_HORIZON, resolveOptions, runSchedule } from "./schedulers.ts";
import { parse } from "./util.ts";
import type { QueueScope } from "./queue-source.ts";
import type { SchedulerHost } from "./engine-schedulers.ts";
import type { ReplayCapabilities, StudyScope } from "./engine-contracts.ts";

export interface ReplayHost extends Pick<SchedulerHost, "scriptFor" | "runScheduler"> {
  engine: ReplayCapabilities;
  scopeWhere(scope: StudyScope): QueueScope;
  replayCards(cards: Row[]): { rescheduled: number };
  tx: Db["tx"];
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

/** The card columns a canonical replay computes; the rest of a card comes from its registers. */
const REPLAY_FIELDS = ["state", "due", "stability", "difficulty", "elapsed_days", "scheduled_days", "reps", "lapses", "learning_steps", "last_review", "sched_state"] as const;

export function replay(host: ReplayHost, scope?: Map<number, [string, string] | null>) {
  const base = "SELECT c.*,i.created,i.type,d.name AS deck FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id";
  type SyncedCard = CardRow & { deck: string; type: string; created: string; sync_id: string; sync_reset: string | null; sync_due: string | null; sync_due_at: string };
  const cards = scope ? [...scope.keys()].flatMap((id) => host.engine.db.all<SyncedCard>(`${base} WHERE c.id=?`, id)) : host.engine.db.all<SyncedCard>(base);
  if (!scope) host.engine.db.run("DELETE FROM sync_replay");
  const dayStartHour = host.engine.settings().dayStartHour;
  const configs = new Map<string, { cfg: PresetConfig; script: SchedulerDef | null }>();
  for (const c of cards) {
    const ck = `${c.deck}\u0000${c.type}`;
    if (!configs.has(ck)) {
      const cfg = host.engine.cardConfig(c.deck, c.type);
      configs.set(ck, { cfg, script: host.scriptFor(cfg) });
    }
    const { cfg, script } = configs.get(ck)!;
    let row: CardRow = { ...c, ...sched.emptyCard(new Date(c.sync_reset ?? c.created)), sched_state: null };
    let history: { at: string; rating: number | null; score: number | null }[] = [];
    let last: [string, string] | null = null;
    let countedDay = "", doneToday = 0;
    const saved = scope ? host.engine.db.get("SELECT ts,review,row FROM sync_replay WHERE card=?", c.sync_id) : undefined;
    const from = scope?.get(c.id);
    const resume = !!saved && !!from && (saved.ts === null || from[0] > saved.ts || (from[0] === saved.ts && from[1] > saved.review));
    if (resume) {
      row = { ...row, ...JSON.parse(saved.row) };
      if (saved.ts !== null) {
        last = [saved.ts, saved.review];
        if (script) history = host.engine.db.all("SELECT ts,rating,score FROM reviews WHERE card_id=? AND practice=0 AND (? IS NULL OR ts>?) AND (ts,sync_id)<=(?,?) ORDER BY ts DESC,sync_id DESC LIMIT 50", c.id, c.sync_reset, c.sync_reset, saved.ts, saved.review).reverse().map((r) => ({ at: r.ts, rating: r.rating || null, score: r.score }));
        if (script) {
          countedDay = iso(sched.studyDayStart(new Date(saved.ts), dayStartHour, true));
          doneToday = host.engine.db.get("SELECT count(*) AS n FROM reviews WHERE card_id=? AND practice=0 AND ts>=? AND (? IS NULL OR ts>?) AND (ts,sync_id)<=(?,?)",
            c.id, countedDay, c.sync_reset, c.sync_reset, saved.ts, saved.review)!.n;
        }
      }
    }
    const reviews = last
      ? host.engine.db.all("SELECT r.*,a.grade FROM reviews r LEFT JOIN attempts a ON a.id=r.attempt_id WHERE r.card_id=? AND (r.ts,r.sync_id)>(?,?) ORDER BY r.ts,r.sync_id", c.id, last[0], last[1])
      : host.engine.db.all("SELECT r.*,a.grade FROM reviews r LEFT JOIN attempts a ON a.id=r.attempt_id WHERE r.card_id=? ORDER BY r.ts,r.sync_id", c.id);
    for (const r of reviews) {
      const before = json(row);
      if (!r.practice && (!c.sync_reset || r.ts > c.sync_reset)) {
        if (script) {
          const g = parse<Grade | null>(r.grade,null);
          const start = new Date(r.ts);
          start.setUTCHours(dayStartHour,0,0,0);
          if (start > new Date(r.ts)) start.setUTCDate(start.getUTCDate()-1);
          const day = Array.from({length:DAY_HORIZON+1},(_,i) => new Date(start.getTime()+i*86400_000).toISOString());
          const past = history.slice(-50);
          if (countedDay !== day[0]) { countedDay = day[0]; doneToday = 0; }
          const out = runSchedule(script,{state:parse(row.sched_state,null),reps:row.reps,due:row.due,lastReview:row.last_review,created:c.created},{rating:script.ratings === false ? null : r.rating || null,score:r.score,verdict:g?.verdict ?? null,details:g?.details ?? null,ms:r.duration_ms,at:r.ts},resolveOptions(script,cfg.schedulerOptions),{now:r.ts,day,doneToday,history:past},sched.cardKey(c));
          doneToday++;
          // The day counts rate() keeps for a script's card.
          const days = (a: string | null, b: string) => (a ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 86400_000) : 0);
          row = {...row,state:2,due:out.due,elapsed_days:days(row.last_review,r.ts),scheduled_days:days(r.ts,out.due),reps:row.reps+1,lapses:row.lapses+(r.rating===1?1:0),last_review:r.ts,sched_state:json(out.state)};
        } else {
          const at = new Date(r.ts);
          const { next, dueUncapped } = sched.schedule(row, r.rating || sched.suggestRating(r.score, cfg) || 3, at, cfg);
          row = { ...row, ...sched.applyEasyDays(next, dueUncapped, at, cfg, dayStartHour, true) };
        }
        history.push({at:r.ts,rating:r.rating || null,score:r.score});
        if (history.length > 100) history = history.slice(-50);
      }
      host.engine.db.run("UPDATE reviews SET state=?,card_before=?,due_after=? WHERE id=?",JSON.parse(before).state,before,row.due,r.id);
      last = [r.ts, r.sync_id];
    }
    const state = Object.fromEntries(REPLAY_FIELDS.map((k) => [k, row[k]]));
    host.engine.db.run("INSERT INTO sync_replay VALUES(?,?,?,?) ON CONFLICT(card) DO UPDATE SET ts=excluded.ts,review=excluded.review,row=excluded.row", c.sync_id, last?.[0] ?? null, last?.[1] ?? null, json(state));
    if (c.sync_due && (!row.last_review || c.sync_due_at >= row.last_review)) { row.due=c.sync_due;row.scheduled_days=row.last_review?Math.max(0,Math.round((Date.parse(c.sync_due)-Date.parse(row.last_review))/86400_000)):0; }
    host.engine.db.run("UPDATE cards SET state=?,due=?,stability=?,difficulty=?,elapsed_days=?,scheduled_days=?,reps=?,lapses=?,learning_steps=?,last_review=?,sched_state=? WHERE id=?",row.state,row.due,row.stability,row.difficulty,row.elapsed_days,row.scheduled_days,row.reps,row.lapses,row.learning_steps,row.last_review,row.sched_state ?? null,c.id);
  }
}

/** Recomputes cards from their review history with the current settings, e.g. after changing retention. */
export function reschedule(host: ReplayHost, scope: StudyScope = {}) {
  const { where, params } = host.scopeWhere({ ...scope });
  return host.replayCards(host.engine.db.all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE ${where.replace("c.suspended = 0", "1")}`, ...params));
}

export function replayCards(host: ReplayHost, cards: Row[]) {
  let n = 0;
  // In a synced collection, follow the sync replay: tied reviews in sync-id order, and history from a card's reset on.
  const synced = !!host.engine.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'");
  const dayStartHour = host.engine.settings().dayStartHour;
  host.tx(() => {
    for (const c of cards) {
      const reset: string | null = synced ? (c.sync_reset ?? null) : null;
      const reviews = host.engine.db.all<{ ts: string; rating: number; score: number | null; duration_ms: number | null; grade: string | null }>(
        `SELECT r.ts, r.rating, r.score, r.duration_ms, a.grade FROM reviews r LEFT JOIN attempts a ON a.id = r.attempt_id WHERE r.card_id = ? AND r.practice = 0 AND (? IS NULL OR r.ts > ?) ORDER BY r.ts${synced ? ", r.sync_id" : ""}`,
        c.id,
        reset,
        reset,
      );
      if (!reviews.length) continue;
      const start = new Date(reset ?? c.created);
      const cfg = host.engine.cardConfig(c.deck, c.type);
      const script = host.scriptFor(cfg);
      if (script) {
        // Same script, same history: run it again answer by answer, tracking history in memory.
        const row: CardRow & { sync_id?: string | null } = { ...sched.emptyCard(start), id: c.id, item_id: c.item_id, face: c.face, sync_id: c.sync_id, suspended: 0, buried_until: null, sched_state: null };
        let history: { at: string; rating: number | null; score: number | null }[] = [];
        let countedDay = "", doneToday = 0;
        const days = (a: string | null, b: string) => (a ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 86400_000) : 0);
        for (const r of reviews) {
          const g = parse<Grade | null>(r.grade, null);
          const at = new Date(r.ts);
          const day = host.engine.studyDay(at, dayStartHour);
          if (countedDay !== day) { countedDay = day; doneToday = 0; }
          const out = host.runScheduler(
            script,
            cfg,
            { ...row, created: c.created },
            { rating: script.ratings === false ? null : r.rating || null, score: r.score, verdict: g?.verdict ?? null, details: g?.details ?? null, ms: r.duration_ms, at: r.ts },
            at,
            history,
            doneToday++,
          );
          row.state = 2;
          row.due = out.due;
          row.elapsed_days = days(row.last_review, r.ts);
          row.scheduled_days = days(r.ts, out.due);
          row.reps++;
          if (r.rating === 1) row.lapses++;
          row.last_review = r.ts;
          row.sched_state = json(out.state);
          history.push({ at: r.ts, rating: r.rating || null, score: r.score });
          if (history.length > 100) history = history.slice(-50);
        }
        host.engine.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = 0, difficulty = 0, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = 0, last_review = ?, sched_state = ? WHERE id = ?",
          row.due, row.elapsed_days, row.scheduled_days, row.reps, row.lapses, row.last_review, row.sched_state ?? null, c.id,
        );
      } else {
        // A drill's unrated answers count as the rating their score suggests.
        const rated = reviews.map((r) => ({ ts: r.ts, rating: r.rating >= 1 ? r.rating : (sched.suggestRating(r.score, cfg) ?? 3) }));
        const s = sched.replay(rated, start, cfg, sched.cardKey(c as CardRow), { dayStartHour });
        host.engine.db.run(
          "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = NULL WHERE id = ?",
          s.state, s.due, s.stability, s.difficulty, s.elapsed_days, s.scheduled_days, s.reps, s.lapses, s.learning_steps, s.last_review, c.id,
        );
      }
      n++;
    }
  });
  return { rescheduled: n };
}
