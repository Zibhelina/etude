import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Etude } from "../src/core/engine.ts";
import {
  DEFAULT_DAILY_REVIEW_GOAL,
  FREE_MARKET_ALLOWLIST,
  HOME_MIN_DWELL_MS,
  buildHomeSummary,
  recordHomeVisit,
  spreadBacklog,
  undoSpreadBacklog,
} from "../src/core/home.ts";
import { agentFor } from "../src/core/agent.ts";
import { accountFor } from "../src/core/account.ts";
import { coursesFor, packageFromHtml } from "../src/core/courses.ts";
import { drain, install as installSync } from "../src/core/sync/log.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";

async function openTemp() {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-home-test-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  return {
    e,
    dir,
    cleanup() {
      e.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("Home summary lifecycle states", () => {
  it("leads with the composer when empty and preserves watch content regardless of its name", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const s0 = buildHomeSummary(e);
      assert.equal(s0.state, "blank");
      assert.equal(s0.progress.totalDecks, 0);
      assert.equal(s0.progress.totalNotes, 0);
      assert.equal(s0.progress.totalChats, 0);
      assert.deepEqual(s0.upcoming, []);
      assert.deepEqual(
        s0.discovery.freeMarketDecks.map((d) => d.slug),
        FREE_MARKET_ALLOWLIST.map((d) => d.slug),
      );

      assert.equal(s0.lead, "entry");
      assert.equal(s0.hasHistory, false);
      assert.equal(s0.accountSignedIn, false);
      e.ensureDeck("Etude Showcase");
      e.updateDeck("Etude Showcase", { config: { mode: "watch" } });
      e.upsertItem({ id: "sc.1", type: "basic", deck: "Etude Showcase", fields: { front: "Hi", back: "There" } });
      const s1 = buildHomeSummary(e);
      assert.equal(s1.lead, "watch");
      assert.equal(s1.watchDeck, "Etude Showcase");
      assert.equal(s1.today.dueTotal, 0);
    } finally {
      cleanup();
    }
  });

  it("resolves early state and notes-only sub-case cleanly", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const note = e.notes.create({ title: "Eigenvalues Summary" });
      e.notes.update(note.id, {
        doc: {
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Spectral Theorem" }] },
            { type: "paragraph", content: [{ type: "text", text: "Every real symmetric matrix is orthogonally diagonalizable." }] },
          ],
        },
      });
      const notesOnly = buildHomeSummary(e);
      assert.equal(notesOnly.state, "early");
      assert.equal(notesOnly.lead, "notes");
      assert.equal(notesOnly.progress.totalCards, 0);
      assert.equal(notesOnly.progress.totalNotes, 1);
      assert.equal(notesOnly.progress.latestNote?.id, note.id);
      assert.ok(notesOnly.jumpBackIn.some((item) => item.kind === "page" && item.id === note.id));
      assert.ok(!notesOnly.discovery.unactivatedPillars.includes("notes"));

      // Adding a study deck with due cards moves into early study state.
      e.upsertItem({ id: "la.1", type: "basic", deck: "Linear Algebra", fields: { front: "det(I)", back: "1" } });
      const earlyStudy = buildHomeSummary(e);
      assert.equal(earlyStudy.state, "early");
      assert.equal(earlyStudy.today.dueNew, 1);
      assert.equal(earlyStudy.today.dueTotal, 1);
      assert.equal(earlyStudy.today.topDecks.length, 1);
      assert.equal(earlyStudy.today.topDecks[0].name, "Linear Algebra");
    } finally {
      cleanup();
    }
  });

  it("keeps quiet days, empty destinations, and archived work distinct across refreshes", async () => {
    const { e, cleanup } = await openTemp();
    try {
      e.ensureDeck("Spanish");
      const first = buildHomeSummary(e);
      assert.equal(first.lead, "entry");
      assert.equal(first.writableEmptyDecks.soleName, "Spanish");
      e.ensureDeck("French");
      assert.deepEqual(buildHomeSummary(e).writableEmptyDecks, { count: 2, soleName: null });
      e.upsertItem({ id: "word", type: "basic", deck: "Spanish", fields: { front: "cat", back: "gato" } });
      const current = buildHomeSummary(e);
      assert.equal(current.lead, "study");
      assert.equal(current.studyDeck, "Spanish");
      assert.equal(current.today.dueNew, 1);
      e.updateDeck("Spanish", { config: { newPerDay: 0 } });
      const capped = buildHomeSummary(e);
      assert.equal(capped.state, "caught_up");
      assert.equal(capped.canStudyAhead, false);
      e.setSuspended(e.item("word").cards.map((c) => c.id), true);
      const suspended = buildHomeSummary(e);
      assert.equal(suspended.state, "caught_up");
      assert.equal(suspended.lead, "study");
      assert.equal(suspended.studyDeck, "Spanish");
      assert.equal(suspended.canStudyAhead, false);
      e.setDeckArchived("Spanish", true);
      e.setDeckArchived("French", true);
      const archived = buildHomeSummary(e);
      assert.equal(archived.lead, "archive");
      assert.equal(archived.hasHistory, true);
      assert.equal(archived.studyDeck, null);
    } finally { cleanup(); }
  });

  it("recognizes chat history without inventing a note and plans beyond the preview week", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const conv = agentFor(e).createConversation("custom:test");
      e.db.run("INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'user', '{}', ?, 0)", conv.id, new Date().toISOString());
      const chat = buildHomeSummary(e);
      assert.equal(chat.lead, "entry");
      assert.equal(chat.hasHistory, true);
      assert.equal(chat.hasNotes, false);
      e.calendar.createEvent({ calendarId: e.calendar.listCalendars()[0].id, startAt: "2038-06-01", allDay: true, title: "Future plan" });
      const planned = buildHomeSummary(e, { now: new Date("2038-01-01T12:00:00Z") });
      assert.equal(planned.lead, "agenda");
      assert.deepEqual(planned.upcoming, []);
    } finally { cleanup(); }
  });

  it("refreshes local account state without exporting credentials or waiting for a collection write", async (t) => {
    const { e, cleanup } = await openTemp();
    try {
      const initial = buildHomeSummary(e);
      const token = t.mock.method(accountFor(e), "token", () => "fixture-only");
      const signedIn = buildHomeSummary(e);
      assert.equal(signedIn.accountSignedIn, true);
      assert.equal(signedIn.generatedAt, initial.generatedAt);
      assert.equal(JSON.stringify(signedIn).includes("fixture-only"), false);
      token.mock.restore();
      assert.equal(buildHomeSummary(e).accountSignedIn, false);
    } finally { cleanup(); }
  });

  it("retains unvisited courses and pinned folders even without any study decks", async () => {
    const { e, cleanup } = await openTemp();
    try {
      coursesFor(e).install(packageFromHtml("<!doctype html><title>Orbits</title><p>Begin</p>", { id: "orbits" }));
      const course = buildHomeSummary(e);
      assert.equal(course.lead, "course");
      assert.deepEqual(course.course, { id: "orbits", name: "Orbits" });
      const folder = e.notes.create({ title: "Projects", kind: "folder" });
      e.notes.pin(folder.id);
      const pinned = buildHomeSummary(e);
      assert.equal(pinned.lead, "notes");
      assert.equal(pinned.hasNotes, true);
      assert.deepEqual(pinned.course, course.course);
    } finally { cleanup(); }
  });

  it("keeps prerequisite-locked cards out of the live Study count", async () => {
    const { e, cleanup } = await openTemp();
    try {
      for (const [id, tags] of [["a", ["concept::m::a"]], ["b", ["concept::m::b", "needs::m::a"]]] as const) {
        e.upsertItem({ id, deck: "Basics", type: "basic", fields: { front: id, back: "answer" }, tags: [...tags] });
      }
      e.updateDeck("Basics", { config: { prerequisites: true } });
      assert.equal(e.counts({ deck: "Basics" }).locked, 1);
      assert.equal(buildHomeSummary(e).today.dueNew, 1);
    } finally { cleanup(); }
  });

  it("resolves caught_up state when study cards exist and nothing is due today", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date("2026-12-10T18:00:00Z");
      e.upsertItem({ id: "bio.1", type: "basic", deck: "Biology 101", fields: { front: "ATP", back: "Energy" } });
      const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'bio.1'")!;
      const tomorrow = new Date(now.getTime() + 24 * 3600_000).toISOString();
      e.db.run(
        "UPDATE cards SET state = 2, due = ?, stability = 6, difficulty = 5, reps = 2, last_review = ? WHERE id = ?",
        tomorrow,
        now.toISOString(),
        card.id,
      );

      const s = buildHomeSummary(e, { now });
      assert.equal(s.state, "caught_up");
      assert.equal(s.today.dueTotal, 0);
      assert.equal(s.today.tomorrowDue, 1);
      assert.equal(s.today.tomorrowDecks.length, 1);
      assert.equal(s.today.tomorrowDecks[0].name, "Biology 101");
    } finally {
      cleanup();
    }
  });

  it("resolves seasoned state when 3+ pillars are active and surfaces upcoming 7-day timeline", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date("2026-12-10T18:00:00Z");
      e.updateSettings({ name: "Alex" });
      e.ensureDeck("Linear Algebra");
      const examDate = new Date(now.getTime() + 2 * 86_400_000).toISOString();
      e.updateDeck("Linear Algebra", { config: { deadline: examDate } });
      e.upsertItem({ id: "la.1", type: "basic", deck: "Linear Algebra", fields: { front: "A = QLQ^T", back: "Spectral" } });
      e.db.run("UPDATE cards SET due = ? WHERE item_id = 'la.1'", now.toISOString());

      e.notes.create({ title: "Lecture Notes" });
      const agent = agentFor(e);
      const conv = agent.createConversation("custom:test");
      e.db.run(
        "INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'user', ?, ?, 0)",
        conv.id,
        JSON.stringify({ text: "Turn these theorems into flashcards." }),
        now.toISOString(),
      );

      const s = buildHomeSummary(e, { now });
      assert.equal(s.state, "seasoned");
      assert.equal(s.greetingName, "Alex");
      assert.ok(s.progress.activatedPillars.length >= 3);
      assert.equal(s.upcoming.length, 1);
      assert.equal(s.upcoming[0].kind, "exam");
      assert.ok(s.jumpBackIn.some((i) => i.kind === "chat" && i.id === conv.id));
    } finally {
      cleanup();
    }
  });

  it("resolves returning state on > 2x daily goal overdue OR >= 4 days away with >= 15 overdue", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date("2026-12-10T18:00:00Z");
      const fiveDaysAgo = new Date(now.getTime() - 5 * 86_400_000).toISOString();
      const twoDaysAgo = new Date(now.getTime() - 2 * 86_400_000).toISOString();

      for (let i = 0; i < 20; i++) {
        const deck = i % 2 === 0 ? "Linear Algebra" : "Japanese N3";
        e.upsertItem({ id: `r.${i}`, type: "basic", deck, fields: { front: `Q${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `r.${i}`)!;
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?",
          twoDaysAgo,
          i + 2,
          fiveDaysAgo,
          card.id,
        );
        if (i === 0) {
          e.db.run(
            "INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, practice) VALUES (?, ?, 3, 2, '{}', ?, 0)",
            card.id,
            fiveDaysAgo,
            twoDaysAgo,
          );
        }
      }

      const s = buildHomeSummary(e, { now });
      assert.equal(s.state, "returning");
      assert.equal(s.today.overdueReview, 20);
      assert.equal(s.today.daysSinceLastReview, 5);
      assert.equal(s.today.warmupDeckCount, 2);
      const warmupSum = s.today.warmupDecks.reduce((acc, d) => acc + d.due, 0);
      assert.equal(warmupSum, 15, "warm-up deck composition sums strictly to 15");

      // Also test threshold > 2 * dailyReviewGoal even when reviewed yesterday.
      const yesterday = new Date(now.getTime() - 86_400_000).toISOString();
      for (let i = 20; i < DEFAULT_DAILY_REVIEW_GOAL * 2 + 5; i++) {
        e.upsertItem({ id: `r.${i}`, type: "basic", deck: "Biology 101", fields: { front: `Q${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `r.${i}`)!;
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = 4, difficulty = 5, reps = 2, last_review = ? WHERE id = ?",
          twoDaysAgo,
          yesterday,
          card.id,
        );
      }
      const card0 = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'r.0'")!;
      e.db.run(
        "INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, practice) VALUES (?, ?, 3, 2, '{}', ?, 0)",
        card0.id,
        yesterday,
        twoDaysAgo,
      );
      const s2 = buildHomeSummary(e, { now });
      assert.equal(s2.state, "returning");
      assert.ok(s2.today.overdueReview > DEFAULT_DAILY_REVIEW_GOAL * 2);
    } finally {
      cleanup();
    }
  });
});

describe("Dwell filter and sync-log quarantine", () => {
  it("ignores < 10s passive visits, accepts >= 10s visits, and emits zero sync-log entries", async () => {
    const { e, cleanup } = await openTemp();
    try {
      installSync(e.db);
      const t0 = new Date("2026-12-10T10:00:00Z");
      const t1 = new Date("2026-12-10T11:00:00Z");
      const t2 = new Date("2026-12-10T12:00:00Z");

      const n1 = e.notes.create({ title: "Note One" });
      const n2 = e.notes.create({ title: "Note Two" });
      e.db.run("UPDATE notes SET updated = ?, created = ? WHERE id = ?", t0.toISOString(), t0.toISOString(), n1.id);
      e.db.run("UPDATE notes SET updated = ?, created = ? WHERE id = ?", t1.toISOString(), t1.toISOString(), n2.id);

      // Drain prior sync changes from note creation.
      drain(e.db);
      const eventsBefore = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_events")!.n;
      const regsBefore = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_registers")!.n;

      // Passive 3s visit on Note One is rejected and does not displace Note Two.
      const shortVisit = recordHomeVisit(e, { kind: "page", id: n1.id, dwellMs: 3000, now: t2 });
      assert.equal(shortVisit.recorded, false);
      const before = buildHomeSummary(e, { now: t2 });
      const pageBefore = before.jumpBackIn.find((x) => x.kind === "page");
      assert.equal(pageBefore?.id, n2.id);

      // Genuine >= 10s visit on Note One promotes it AND produces zero sync changes!
      const longVisit = recordHomeVisit(e, { kind: "page", id: n1.id, dwellMs: HOME_MIN_DWELL_MS, now: t2 });
      assert.equal(longVisit.recorded, true);
      const outboxAfter = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_outbox")!.n;
      drain(e.db);
      const eventsAfter = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_events")!.n;
      const regsAfter = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_registers")!.n;
      assert.equal(outboxAfter, 0, "local_home_visits must NEVER trigger sync_outbox");
      assert.equal(eventsAfter, eventsBefore, "local_home_visits must NEVER emit sync_events");
      assert.equal(regsAfter, regsBefore, "local_home_visits must NEVER write sync_registers");

      const after = buildHomeSummary(e, { now: t2 });
      const pageAfter = after.jumpBackIn.find((x) => x.kind === "page");
      assert.equal(pageAfter?.id, n1.id);
    } finally {
      cleanup();
    }
  });

  it("promotes canvases and PDFs in Jump Back In when >= 10s dwell is recorded under page:<id>", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const t0 = new Date("2026-12-10T10:00:00Z");
      const t1 = new Date("2026-12-10T11:00:00Z");
      const t2 = new Date("2026-12-10T12:00:00Z");

      const c1 = e.notes.create({ title: "Older Canvas", kind: "canvas" });
      const c2 = e.notes.create({ title: "Newer Canvas", kind: "canvas" });
      e.db.run("UPDATE notes SET updated = ?, created = ? WHERE id = ?", t0.toISOString(), t0.toISOString(), c1.id);
      e.db.run("UPDATE notes SET updated = ?, created = ? WHERE id = ?", t1.toISOString(), t1.toISOString(), c2.id);

      const before = buildHomeSummary(e, { now: t2 });
      const canvasBefore = before.jumpBackIn.find((x) => x.kind === "canvas");
      assert.equal(canvasBefore?.id, c2.id);

      // App.tsx records /notes?id=<id> dwell under kind "page" for both pages and canvases.
      const visit = recordHomeVisit(e, { kind: "page", id: c1.id, dwellMs: HOME_MIN_DWELL_MS, now: t2 });
      assert.equal(visit.recorded, true);

      const after = buildHomeSummary(e, { now: t2 });
      const canvasAfter = after.jumpBackIn.find((x) => x.kind === "canvas");
      assert.equal(canvasAfter?.id, c1.id);
      assert.equal(canvasAfter?.updatedAt, t2.toISOString());
    } finally {
      cleanup();
    }
  });
});

describe("Non-destructive spread-backlog and study warmup queue", () => {
  it("counts every warm-up deck while keeping the fan capped at four", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date("2026-12-10T18:00:00Z");
      for (let i = 0; i < 15; i++) {
        e.upsertItem({ id: `warm.${i}`, type: "basic", deck: `Subject ${i % 5}`, fields: { front: `Q${i}`, back: `A${i}` } });
      }
      const last = "2026-12-04T18:00:00Z";
      const due = "2026-12-08T18:00:00Z";
      e.db.run("UPDATE cards SET state = 2, due = ?, stability = 4, difficulty = 5, reps = 2, last_review = ?", due, last);
      e.db.run("INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, practice) SELECT id, ?, 3, 2, '{}', ?, 0 FROM cards LIMIT 1", last, due);
      const { today } = buildHomeSummary(e, { now });
      assert.equal(today.warmupDeckCount, 5);
      assert.equal(today.warmupDecks.length, 4);
    } finally {
      cleanup();
    }
  });

  it("spreads overdue cards across N days by descending retrievability without touching FSRS stability/difficulty/reps/lapses and supports undo", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date("2026-12-10T18:00:00Z");
      const overdue = new Date(now.getTime() - 5 * 86_400_000).toISOString();
      const lastRev = new Date(now.getTime() - 10 * 86_400_000).toISOString();

      const ids: number[] = [];
      for (let i = 0; i < 21; i++) {
        e.upsertItem({ id: `sp.${i}`, type: "basic", deck: "Algorithms", fields: { front: `Q${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `sp.${i}`)!;
        ids.push(card.id);
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?, last_review = ? WHERE id = ?",
          overdue,
          2 + i * 1.5,
          5.2,
          4,
          1,
          lastRev,
          card.id,
        );
      }

      const beforeRows = e.db.all<any>("SELECT id, due, stability, difficulty, reps, lapses FROM cards ORDER BY id");
      const res = spreadBacklog(e, { days: 7, now });
      assert.equal(res.count, 21);
      assert.equal(res.days, 7);
      assert.ok(res.token.length > 0);

      const afterRows = e.db.all<any>("SELECT id, due, stability, difficulty, reps, lapses FROM cards ORDER BY id");
      for (let i = 0; i < beforeRows.length; i++) {
        assert.equal(afterRows[i].stability, beforeRows[i].stability, "stability untouched");
        assert.equal(afterRows[i].difficulty, beforeRows[i].difficulty, "difficulty untouched");
        assert.equal(afterRows[i].reps, beforeRows[i].reps, "reps untouched");
        assert.equal(afterRows[i].lapses, beforeRows[i].lapses, "lapses untouched");
      }

      // Highest-stability (highest retrievability) card stays due earliest (today), lowest-stability lands latest.
      const easiestDue = afterRows[afterRows.length - 1].due;
      const hardestDue = afterRows[0].due;
      assert.ok(easiestDue < hardestDue, "easiest recovery stays today, hardest spread further out");

      // Distinct spread days should cover all 7 days.
      const distinctDays = new Set(afterRows.map((r) => r.due.slice(0, 10)));
      assert.equal(distinctDays.size, 7);

      // Undo restores exact previous due dates.
      const undone = undoSpreadBacklog(e, { token: res.token });
      assert.equal(undone.restored, 21);
      const restoredRows = e.db.all<any>("SELECT id, due FROM cards ORDER BY id");
      assert.deepEqual(
        restoredRows.map((r) => r.due),
        beforeRows.map((r) => r.due),
      );
    } finally {
      cleanup();
    }
  });

  it("warmup study queue pauses new cards, limits to 15, and orders by highest retrievability first", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const now = new Date();
      const overdue = new Date(now.getTime() - 3 * 86_400_000).toISOString();
      const lastRev = new Date(now.getTime() - 8 * 86_400_000).toISOString();

      // Add 5 new cards + 20 overdue review cards with ascending stability.
      for (let i = 0; i < 5; i++) {
        e.upsertItem({ id: `new.${i}`, type: "basic", deck: "Physics", fields: { front: `N${i}`, back: `A${i}` } });
      }
      const revCardIds: number[] = [];
      for (let i = 0; i < 20; i++) {
        e.upsertItem({ id: `rev.${i}`, type: "basic", deck: "Physics", fields: { front: `R${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `rev.${i}`)!;
        revCardIds.push(card.id);
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?",
          overdue,
          1 + i * 2,
          lastRev,
          card.id,
        );
      }

      const q = e.queue({ warmup: true, limit: 15, noNew: true, order: "retrievability" });
      assert.equal(q.news.length, 0, "new cards paused in warm-up");
      assert.equal(q.reviews.length, 15, "capped to 15 warm-up cards");
      // Highest stability (revCardIds[19]) has highest retrievability and comes first.
      assert.equal(q.reviews[0].id, revCardIds[19]);
      assert.equal(q.reviews[14].id, revCardIds[5]);

      // HTTP endpoint parity for warmup & home routes.
      const app = createApp(e);
      const resNext = await app.request("/api/study/next?mode=warmup&limit=15&noNew=1&order=retrievability");
      assert.equal(resNext.status, 200);
      const bodyNext = await resNext.json();
      assert.equal(bodyNext.card.cardId, revCardIds[19]);
      assert.equal(bodyNext.counts.new, 0);
      assert.equal(bodyNext.counts.review, 15);

      const resHome = await app.request("/api/home");
      assert.equal(resHome.status, 200);
      const bodyHome = await resHome.json();
      assert.equal(typeof bodyHome.state, "string");
    } finally {
      cleanup();
    }
  });
});

describe("Performance and extreme-content caps", () => {
  it("computes GET /api/home within budget and caps lists on 5,000 cards / 50 decks / 100 notes", async () => {
    const { e, cleanup } = await openTemp();
    try {
      const nowIso = new Date().toISOString();
      e.db.tx(() => {
        for (let d = 0; d < 50; d++) {
          const deckName = `Subject ${d} ` + "X".repeat(60);
          e.db.run("INSERT INTO decks (name) VALUES (?)", deckName);
          const deckId = e.db.get<{ id: number }>("SELECT id FROM decks WHERE name = ?", deckName)!.id;
          for (let c = 0; c < 100; c++) {
            const itemId = `perf.${d}.${c}`;
            e.db.run(
              "INSERT INTO items (id, type, deck_id, fields, created, updated) VALUES (?, 'basic', ?, '{}', ?, ?)",
              itemId,
              deckId,
              nowIso,
              nowIso,
            );
            e.db.run(
              "INSERT INTO cards (item_id, face, state, due, stability, difficulty, reps) VALUES (?, 'main', 0, ?, 0, 0, 0)",
              itemId,
              nowIso,
            );
          }
        }
      });
      for (let n = 0; n < 100; n++) {
        e.notes.create({ title: `Note ${n}` });
      }

      const t0 = performance.now();
      const summary = buildHomeSummary(e);
      const elapsedMs = performance.now() - t0;

      assert.ok(summary.today.topDecks.length <= 4, "topDecks capped at 4");
      assert.ok(summary.today.extraDueDecksCount >= 46, "reports remaining decks count");
      assert.ok(summary.jumpBackIn.length <= 4, "jumpBackIn capped at 4");
      assert.ok(summary.upcoming.length <= 5, "upcoming capped at 5");
      const budgetMs = process.env.ETUDE_SQL === "wasm" ? 1000 : 200;
      assert.ok(elapsedMs < budgetMs, `expected fast summary build (<${budgetMs}ms), took ${elapsedMs.toFixed(1)}ms`);
    } finally {
      cleanup();
    }
  });
});

describe("Home month", () => {
  const calendar = new URL("../web/src/lib/home-calendar.ts", import.meta.url);
  const range = { startDay: "2026-11-29", endDay: "2027-01-10" };

  it("clips spans to the grid, skips hidden and cancelled events, and respects exclusive local midnight", async () => {
    const { homeCalendarDays, nextScheduledDay } = await import(calendar.href);
    const event = {
      calendarId: "a", masterId: "event", title: "Workshop", occurrenceKey: "1", allDay: false,
      startAt: new Date(2026, 11, 16, 22).toISOString(), endAt: new Date(2026, 11, 18).toISOString(),
    };
    const days = homeCalendarDays(range, {
      calendar: {
        calendars: [{ id: "a", visible: true, color: "#ee9877" }, { id: "b", visible: false }],
        events: [
          event, { ...event, calendarId: "b" }, { ...event, status: "cancelled" },
          { ...event, allDay: true, startAt: "2026-10-01", endAt: "2026-11-30" },
          { ...event, allDay: true, startAt: "2027-01-09", endAt: "2027-01-20" },
        ],
      },
      agenda: [
        { kind: "exam", date: "2026-12-16", deck: "Science", at: new Date(2026, 11, 16, 19).toISOString(), unseen: 12 },
        { kind: "task", date: "2026-12-17", noteId: "board", cardId: "task", board: "Lab" },
      ],
    }, []);
    assert.deepEqual([...days.keys()].sort(), ["2026-11-29", "2026-12-16", "2026-12-17", "2027-01-09"]);
    assert.deepEqual(days.get("2026-12-16").map((row: { kind: string }) => row.kind), ["exam", "event"]);
    assert.equal(days.get("2026-12-17")[0].color, "#ee9877");
    assert.equal(days.get("2026-12-17")[1].boardTitle, "Lab");
    assert.equal(nextScheduledDay(days, "2026-12-15"), "2026-12-16");
    assert.equal(nextScheduledDay(days, "2026-12-17"), undefined);
  });

  it("uses the seven-day summary only for sources that have not loaded", async () => {
    const { homeCalendarDays } = await import(calendar.href);
    const date = "2026-12-11";
    const upcoming = [{ kind: "event", date, title: "Seminar" }, { kind: "exam", date, title: "Exam" }];
    assert.equal(homeCalendarDays(range, {}, upcoming).get(date).length, 2);
    assert.equal(homeCalendarDays(range, { agenda: [] }, upcoming).get(date)[0].kind, "event");
    assert.equal(homeCalendarDays(range, { agenda: [], calendar: { calendars: [], events: [] } }, upcoming).size, 0);
  });
});

describe("Home, study queue flags, and agent inspection CLI", () => {
  async function cli(home: string, db: string, argv: string[]) {
    let out = "", err = "";
    const code = await run(["--db", db, ...argv], {
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      stdin: () => "",
      isTTY: false,
      env: { ...process.env, ETUDE_HOME: home },
    });
    return { code, json: out.trim() ? JSON.parse(out) : null, err };
  }

  it("supports home summary, spread-backlog --dry-run, cross-process undo-spread, and visit", async () => {
    const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-home-cli-"));
    const db = join(dir, "etude.db");
    try {
      const e = await Etude.open(db, { home: dir });
      installSync(e.db);
      const now = new Date();
      const overdue = new Date(now.getTime() - 4 * 86_400_000).toISOString();
      const lastRev = new Date(now.getTime() - 9 * 86_400_000).toISOString();
      for (let i = 0; i < 14; i++) {
        e.upsertItem({ id: `hc.${i}`, type: "basic", deck: "Calculus", fields: { front: `Q${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `hc.${i}`)!;
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?",
          overdue,
          2 + i * 2,
          lastRev,
          card.id,
        );
      }
      const note = e.notes.create({ title: "Integration Notes" });
      drain(e.db);
      const beforeDues = e.db.all<{ id: number; due: string }>("SELECT id, due FROM cards ORDER BY id");
      e.close();

      // Default verb `etude home` -> `home summary`.
      const sum = await cli(dir, db, ["home"]);
      assert.equal(sum.code, 0, sum.err);
      assert.equal(sum.json.today.overdueReview, 14);

      // Dry-run spread previews count without mutating DB or persisting undo token.
      const dry = await cli(dir, db, ["home", "spread-backlog", "--days", "7", "--dry-run"]);
      assert.equal(dry.code, 0, dry.err);
      assert.equal(dry.json.dryRun, true);
      assert.equal(dry.json.spread, 14);
      assert.equal(dry.json.days, 7);
      assert.equal(dry.json.undoToken, null);

      const eCheck = await Etude.open(db, { home: dir });
      assert.deepEqual(
        eCheck.db.all<{ id: number; due: string }>("SELECT id, due FROM cards ORDER BY id"),
        beforeDues,
        "dry-run must not mutate cards",
      );
      eCheck.close();

      // Real spread persists undo token in SQLite; separate CLI invocation undoes by token.
      const sp = await cli(dir, db, ["home", "spread-backlog", "--days", "7"]);
      assert.equal(sp.code, 0, sp.err);
      assert.equal(sp.json.spread, 14);
      assert.ok(typeof sp.json.undoToken === "string" && sp.json.undoToken.length > 0);

      const und = await cli(dir, db, ["home", "undo-spread", sp.json.undoToken]);
      assert.equal(und.code, 0, und.err);
      assert.equal(und.json.restored, 14);

      const eAfter = await Etude.open(db, { home: dir });
      assert.deepEqual(
        eAfter.db.all<{ id: number; due: string }>("SELECT id, due FROM cards ORDER BY id"),
        beforeDues,
      );
      // Confirm local_home_spread_undo is NOT synced (zero triggers on that table).
      const spreadTriggers = eAfter.db.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'local_home_spread_undo'",
      );
      assert.equal(spreadTriggers.length, 0);
      eAfter.close();

      // Second spread + zero-card spread must not shadow the previous undo token for tokenless undo-spread.
      const sp2 = await cli(dir, db, ["home", "spread-backlog", "--days", "5"]);
      assert.equal(sp2.code, 0, sp2.err);
      assert.equal(sp2.json.spread, 14);
      const ePush = await Etude.open(db, { home: dir });
      ePush.db.run("UPDATE cards SET due = ?", new Date(now.getTime() + 10 * 86_400_000).toISOString());
      ePush.close();
      const spEmpty = await cli(dir, db, ["home", "spread-backlog", "--days", "5"]);
      assert.equal(spEmpty.code, 0, spEmpty.err);
      assert.equal(spEmpty.json.spread, 0);
      assert.equal(spEmpty.json.undoToken, null);
      const eRest = await Etude.open(db, { home: dir });
      for (const item of sp2.json.previous) {
        eRest.db.run("UPDATE cards SET due = ? WHERE id = ?", item.spreadDue, item.cardId);
      }
      eRest.close();
      const undLatest = await cli(dir, db, ["home", "undo-spread"]);
      assert.equal(undLatest.code, 0, undLatest.err);
      assert.equal(undLatest.json.restored, 14);

      // `home visit` respects dwell threshold and --mutated.
      const vShort = await cli(dir, db, ["home", "visit", "page", note.id, "--dwell-ms", "2500"]);
      assert.equal(vShort.code, 0, vShort.err);
      assert.equal(vShort.json.recorded, false);

      const vLong = await cli(dir, db, ["home", "visit", "page", note.id, "--dwell-ms", "15000"]);
      assert.equal(vLong.code, 0, vLong.err);
      assert.equal(vLong.json.recorded, true);

      const vMut = await cli(dir, db, ["home", "visit", "deck", "Calculus", "--mutated"]);
      assert.equal(vMut.code, 0, vMut.err);
      assert.equal(vMut.json.recorded, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports study counts/next --warmup, --no-new, --limit, --order and agent search/tasks CLI", async () => {
    const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-study-cli-"));
    const db = join(dir, "etude.db");
    try {
      const e = await Etude.open(db, { home: dir });
      const now = new Date();
      const overdue = new Date(now.getTime() - 3 * 86_400_000).toISOString();
      const lastRev = new Date(now.getTime() - 8 * 86_400_000).toISOString();
      for (let i = 0; i < 4; i++) {
        e.upsertItem({ id: `nw.${i}`, type: "basic", deck: "Physics", fields: { front: `N${i}`, back: `A${i}` } });
      }
      const revCardIds: number[] = [];
      for (let i = 0; i < 12; i++) {
        e.upsertItem({ id: `rv.${i}`, type: "basic", deck: "Physics", fields: { front: `R${i}`, back: `A${i}` } });
        const card = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", `rv.${i}`)!;
        revCardIds.push(card.id);
        e.db.run(
          "UPDATE cards SET state = 2, due = ?, stability = ?, difficulty = 5, reps = 3, last_review = ? WHERE id = ?",
          overdue,
          1 + i * 3,
          lastRev,
          card.id,
        );
      }
      const a = agentFor(e);
      const conv = a.createConversation("custom:test");
      a.renameConversation(conv.id, "Quantum Mechanics Study");
      e.db.run(
        "INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'user', ?, ?, 0)",
        conv.id,
        JSON.stringify({ text: "Explain the Schrodinger equation eigenvalues" }),
        now.toISOString(),
      );
      e.close();

      // study counts with --warmup --limit 5
      const cWarm = await cli(dir, db, ["study", "counts", "--warmup", "--limit", "5"]);
      assert.equal(cWarm.code, 0, cWarm.err);
      assert.equal(cWarm.json.new, 0);
      assert.equal(cWarm.json.review, 5);

      // study next with --warmup --limit 5 picks highest retrievability card (revCardIds[11]).
      const nWarm = await cli(dir, db, ["study", "next", "--warmup", "--limit", "5"]);
      assert.equal(nWarm.code, 0, nWarm.err);
      assert.equal(nWarm.json.card.cardId, revCardIds[11]);
      assert.equal(nWarm.json.counts.new, 0);
      assert.equal(nWarm.json.counts.review, 5);

      // study next with --no-new --order retrievability --limit 3
      const nNoNew = await cli(dir, db, ["study", "next", "--no-new", "--order", "retrievability", "--limit", "3"]);
      assert.equal(nNoNew.code, 0, nNoNew.err);
      assert.equal(nNoNew.json.card.cardId, revCardIds[11]);
      assert.equal(nNoNew.json.counts.new, 0);
      assert.equal(nNoNew.json.counts.review, 3);

      // agent search & agent tasks
      const srch = await cli(dir, db, ["agent", "search", "eigenvalues", "--limit", "5"]);
      assert.equal(srch.code, 0, srch.err);
      assert.equal(srch.json.length, 1);
      assert.equal(srch.json[0].id, conv.id);

      const tasksAll = await cli(dir, db, ["agent", "tasks"]);
      assert.equal(tasksAll.code, 0, tasksAll.err);
      assert.deepEqual(tasksAll.json, { conversations: [], tasks: {} });

      const tasksOne = await cli(dir, db, ["agent", "tasks", conv.id]);
      assert.equal(tasksOne.code, 0, tasksOne.err);
      assert.deepEqual(tasksOne.json, { conversation: conv.id, tasks: [] });

      const tasksMissing = await cli(dir, db, ["agent", "tasks", "nonexistent"]);
      assert.notEqual(tasksMissing.code, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
