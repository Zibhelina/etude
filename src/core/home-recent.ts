import type { DocNode } from "./notes-md.ts";
import type { Db } from "./db.ts";
import type { HomeRecentItem } from "./home.ts";
import type { RootAgg } from "./home-decks.ts";
import { parse } from "./util.ts";

/** Minimum continuous dwell duration (ms) before a passive view counts as a genuine visit. */
export const HOME_MIN_DWELL_MS = 10_000;

/** Extracts a concise heading, plain excerpt, and optional inline math preview from a ProseMirror note doc or text. */
function extractNotePreview(docRaw: string | null, textRaw: string | null): { heading: string | null; excerpt: string; mathPreview: string | null } {
  let heading: string | null = null;
  let mathPreview: string | null = null;
  const paragraphs: string[] = [];

  const textOf = (node: DocNode): string => {
    if (!node || typeof node !== "object") return "";
    if (node.type === "text" && typeof node.text === "string") return node.text;
    if ((node.type === "mathInline" || node.type === "mathBlock" || node.type === "math") && typeof node.attrs?.latex === "string") {
      if (!mathPreview) mathPreview = node.attrs.latex.trim().slice(0, 64);
      return "";
    }
    if (Array.isArray(node.content)) return node.content.map(textOf).join("");
    return "";
  };

  const doc = parse<DocNode | null>(docRaw, null);
  if (doc && Array.isArray(doc.content)) {
    for (const block of doc.content) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "heading" && !heading) {
        const h = textOf(block).replace(/\s+/g, " ").trim();
        if (h) heading = h.slice(0, 72);
      } else if (block.type === "mathBlock" && typeof block.attrs?.latex === "string") {
        if (!mathPreview) mathPreview = block.attrs.latex.trim().slice(0, 64);
      } else {
        const p = textOf(block).replace(/\s+/g, " ").trim();
        if (p) paragraphs.push(p);
      }
      if (paragraphs.length >= 2 && heading && mathPreview) break;
    }
  }

  let excerpt = paragraphs.join(" ").trim();
  if (!excerpt && textRaw) {
    const lines = textRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!heading && lines[0]?.startsWith("#")) {
      heading = lines.shift()!.replace(/^#+\s*/, "").slice(0, 72);
    }
    excerpt = lines.join(" ").replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim();
  }
  if (excerpt.length > 150) excerpt = excerpt.slice(0, 147).replace(/\s+\S*$/, "") + "…";
  return { heading, excerpt, mathPreview };
}

function countCanvasItems(sceneRaw: string | null): number {
  const scene = parse<{ elements?: { isDeleted?: boolean }[] } | null>(sceneRaw, null);
  if (!scene || !Array.isArray(scene.elements)) return 0;
  let count = 0;
  for (const el of scene.elements) {
    if (el && typeof el === "object" && !el.isDeleted) count++;
  }
  return count;
}

function extractChatPromptPreview(contentRaw: string): string {
  const parsed = parse<unknown>(contentRaw, null);
  if (typeof parsed === "string") return parsed.replace(/\s+/g, " ").trim();
  if (record(parsed)) {
    if (typeof parsed.text === "string") return parsed.text.replace(/\s+/g, " ").trim();
    if (Array.isArray(parsed.items)) {
      const txt = parsed.items
        .map((it: unknown) => (record(it) && it.type === "text" && typeof it.text === "string" ? it.text : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (txt) return txt;
    }
  }
  return contentRaw.replace(/\s+/g, " ").trim();
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function positiveCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function isCardCreationCommand(command: string | undefined): command is "item add" | "card add" | "pack import" {
  return command === "item add" || command === "card add" || command === "pack import";
}

/** Pack imports return one report per file. New tool messages save the count before truncating stdout. */
export function createdCards(command: string, result: unknown, prior?: number): number {
  if (!isCardCreationCommand(command)) return 0;
  const reports: unknown[] = Array.isArray(result) ? result : [result];
  let total = 0;
  for (const report of reports) {
    if (!record(report) || report.dryRun || report.error || report.skipped === true || report.unchanged === true) continue;
    if (report.status === "skipped" || report.status === "unchanged") continue;
    if (report.cardsCreated !== undefined) total += positiveCount(report.cardsCreated);
    else if (report.result === "updated" && prior !== undefined && record(report.item) && Array.isArray(report.item.cards)) {
      total += Math.max(0, report.item.cards.length - prior);
    } else if (report.result !== undefined && report.result !== "created") continue;
    else if (report.created === true && Array.isArray(report.cardIds)) total += report.cardIds.length;
    else if (report.result === "created" && record(report.item) && Array.isArray(report.item.cards)) total += report.item.cards.length;
    // Older reports only recorded the number of items.
    else if (record(report.items)) total += positiveCount(report.items.created);
    else if (typeof report.created === "number") total += positiveCount(report.created);
    else if (report.created === true || (report.created === undefined && report.result === "created" && command !== "pack import")) total++;
  }
  return total;
}

function countChatCreatedCardsToday(db: Db, convId: string, dayStartIso: string): number | undefined {
  const rows = db.all<{ content: string }>(
    `SELECT content FROM agent_messages
     WHERE conversation_id = ? AND role = 'assistant' AND undone = 0 AND created >= ?`,
    convId,
    dayStartIso,
  );
  let created = 0;
  for (const r of rows) {
    const parsed = parse<unknown>(r.content, null);
    if (!record(parsed) || !Array.isArray(parsed.items)) continue;
    for (const item of parsed.items as unknown[]) {
      if (!record(item) || item.type !== "tool" || item.status !== "done" || item.writes === false ||
          (item.tool !== undefined && item.tool !== "etude_run") || (item.exit !== undefined && item.exit !== 0)) continue;
      const argv: unknown[] = Array.isArray(item.argv) ? item.argv : [];
      if (argv.includes("--dry-run")) continue;
      if (item.createdCardsCount !== undefined) {
        created += positiveCount(item.createdCardsCount);
        continue;
      }
      const start = argv[0] === "etude" ? 1 : 0;
      const words = argv.slice(start, start + 2);
      if (!words.every((word) => typeof word === "string")) continue;
      const command = argv.length ? words.join(" ") : item.name;
      if (typeof command !== "string") continue;
      const output = typeof item.output === "string" ? parse<unknown>(item.output, null) : item.output;
      created += createdCards(command, output);
    }
  }
  return created || undefined;
}

interface RecentOptions {
  roots: Map<string, RootAgg>;
  dayStartIso: string;
  secPerCard: number;
  hasNotesTable: boolean;
  hasAgentTables: boolean;
  hasVisits: boolean;
}

export function readHomeRecent(db: Db, options: RecentOptions) {
  const { roots, dayStartIso, secPerCard, hasNotesTable, hasAgentTables, hasVisits } = options;
  const visits = new Map<string, { visitedAt: string; dwellMs: number }>();
  if (hasVisits) {
    for (const row of db.all<{ kind: string; id: string; visited_at: string; dwell_ms: number }>(
      "SELECT kind, id, visited_at, dwell_ms FROM local_home_visits WHERE dwell_ms >= ?",
      HOME_MIN_DWELL_MS,
    )) {
      visits.set(`${row.kind}:${row.id}`, { visitedAt: row.visited_at, dwellMs: Number(row.dwell_ms) || 0 });
    }
  }

  // Jump Back In (dwell-filtered recent items: notes, canvases, PDFs, Ask chats, decks; max 4).
  const jumpBackIn: HomeRecentItem[] = [];
  let latestNote: { id: string; title: string } | null = null;

  if (hasNotesTable) {
    type NoteMetaRow = {
      id: string;
      kind: string;
      title: string;
      icon: string | null;
      created: string;
      updated: string;
    };
    type NoteBodyRow = {
      id: string;
      doc: string | null;
      text: string | null;
      scene: string | null;
      file: string | null;
    };
    // Rank lightweight metadata first so full note docs/scenes are only loaded for the chosen preview candidates.
    const noteRows = hasVisits
      ? db.all<NoteMetaRow>(
          `SELECT n.id, n.kind, n.title, n.icon, n.created, n.updated
           FROM notes n
           LEFT JOIN local_home_visits v1 ON v1.kind = n.kind AND v1.id = n.id AND v1.dwell_ms >= ?
           LEFT JOIN local_home_visits v2 ON v2.kind = 'page' AND v2.id = n.id AND v2.dwell_ms >= ?
           WHERE n.archived = 0 AND n.kind IN ('page', 'database', 'canvas', 'pdf')
           ORDER BY MAX(COALESCE(n.updated, ''), COALESCE(v1.visited_at, ''), COALESCE(v2.visited_at, '')) DESC
           LIMIT 32`,
          HOME_MIN_DWELL_MS,
          HOME_MIN_DWELL_MS,
        )
      : db.all<NoteMetaRow>(
          `SELECT id, kind, title, icon, created, updated
           FROM notes
           WHERE archived = 0 AND kind IN ('page', 'database', 'canvas', 'pdf')
           ORDER BY updated DESC
           LIMIT 32`,
        );

    const rankedNotes = noteRows
      .map((n) => {
        const v = visits.get(`${n.kind}:${n.id}`) ?? visits.get(`page:${n.id}`);
        const rankTs = v && v.visitedAt > n.updated ? v.visitedAt : n.updated;
        return { n, rankTs, createdToday: n.created >= dayStartIso };
      })
      .sort((a, b) => b.rankTs.localeCompare(a.rankTs));

    if (rankedNotes.length > 0) {
      const top = rankedNotes[0].n;
      latestNote = { id: top.id, title: top.title };
    }

    // Prefer up to 1 page/pdf sheet + 1 canvas sketch (matching the v2 Notebook pair grammar).
    const firstSheet = rankedNotes.find((x) => x.n.kind === "page" || x.n.kind === "pdf" || x.n.kind === "database");
    const firstCanvas = rankedNotes.find((x) => x.n.kind === "canvas");
    const pickedNotes = [firstSheet, firstCanvas].filter((x): x is NonNullable<typeof x> => !!x);
    if (pickedNotes.length < 2) {
      for (const cand of rankedNotes) {
        if (pickedNotes.length >= 2) break;
        if (!pickedNotes.some((p) => p.n.id === cand.n.id)) pickedNotes.push(cand);
      }
    }

    const bodies = new Map<string, NoteBodyRow>();
    if (pickedNotes.length > 0) {
      const ids = pickedNotes.map((p) => p.n.id);
      for (const r of db.all<NoteBodyRow>(
        `SELECT id, doc, text, scene, file FROM notes WHERE id IN (${ids.map(() => "?").join(",")})`,
        ...ids,
      )) {
        bodies.set(r.id, r);
      }
    }

    for (const { n, rankTs, createdToday } of pickedNotes) {
      const body = bodies.get(n.id);
      if (n.kind === "page" || n.kind === "database") {
        const prev = extractNotePreview(body?.doc ?? null, body?.text ?? null);
        jumpBackIn.push({
          kind: n.kind,
          id: n.id,
          title: n.title || prev.heading || "Untitled",
          icon: n.icon ?? null,
          heading: prev.heading,
          excerpt: prev.excerpt,
          mathPreview: prev.mathPreview,
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      } else if (n.kind === "canvas") {
        jumpBackIn.push({
          kind: "canvas",
          id: n.id,
          title: n.title || "Untitled canvas",
          icon: n.icon ?? null,
          itemCount: countCanvasItems(body?.scene ?? null),
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      } else if (n.kind === "pdf") {
        const meta = parse<{ page?: number; currentPage?: number; totalPages?: number } | null>(body?.scene ?? null, null);
        const currentPage = Number(meta?.page ?? meta?.currentPage ?? 1) || 1;
        const totalPages = typeof meta?.totalPages === "number" && meta.totalPages > 0 ? meta.totalPages : null;
        jumpBackIn.push({
          kind: "pdf",
          id: n.id,
          title: n.title || "PDF document",
          currentPage,
          totalPages,
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      }
    }
  }

  if (hasAgentTables) {
    type ConvRow = { id: string; title: string; created: string; updated: string };
    const convRows = hasVisits
      ? db.all<ConvRow>(
          `SELECT c.id, c.title, c.created, c.updated
           FROM agent_conversations c
           LEFT JOIN local_home_visits v ON v.kind = 'chat' AND v.id = c.id AND v.dwell_ms >= ?
           WHERE EXISTS (SELECT 1 FROM agent_messages m WHERE m.conversation_id = c.id AND m.undone = 0)
           ORDER BY MAX(COALESCE(c.updated, ''), COALESCE(v.visited_at, '')) DESC
           LIMIT 8`,
          HOME_MIN_DWELL_MS,
        )
      : db.all<ConvRow>(
          `SELECT c.id, c.title, c.created, c.updated
           FROM agent_conversations c
           WHERE EXISTS (SELECT 1 FROM agent_messages m WHERE m.conversation_id = c.id AND m.undone = 0)
           ORDER BY c.updated DESC
           LIMIT 8`,
        );
    const rankedChats = convRows
      .map((c) => {
        const v = visits.get(`chat:${c.id}`);
        const rankTs = v && v.visitedAt > c.updated ? v.visitedAt : c.updated;
        return { c, rankTs };
      })
      .sort((a, b) => b.rankTs.localeCompare(a.rankTs));

    if (rankedChats.length > 0) {
      const { c, rankTs } = rankedChats[0];
      const lastUserMsg = db.get<{ content: string }>(
        `SELECT content FROM agent_messages
         WHERE conversation_id = ? AND role = 'user' AND undone = 0
         ORDER BY id DESC LIMIT 1`,
        c.id,
      );
      const rawPreview = lastUserMsg ? extractChatPromptPreview(lastUserMsg.content) : c.title;
      const preview = rawPreview.length > 140 ? rawPreview.slice(0, 137).replace(/\s+\S*$/, "") + "…" : rawPreview;
      const createdCardsCount = countChatCreatedCardsToday(db, c.id, dayStartIso);
      jumpBackIn.push({
        kind: "chat",
        id: c.id,
        title: c.title || "Ask conversation",
        preview,
        ...(createdCardsCount ? { createdCardsCount } : {}),
        updatedAt: rankTs,
        ...(c.created >= dayStartIso ? { createdToday: true } : {}),
      });
    }
  }

  // Fill remaining Jump Back In slots (up to 4) with dwell-visited / recently mutated decks if space remains.
  if (jumpBackIn.length < 4) {
    const rankedDecks = [...roots.values()]
      .map((r) => {
        const v = visits.get(`deck:${r.name}`) ?? visits.get(`deck:${r.id}`);
        const ts =
          v && (!r.lastMutationAt || v.visitedAt > r.lastMutationAt)
            ? v.visitedAt
            : r.lastMutationAt;
        return { r, ts };
      })
      .filter((x): x is { r: RootAgg; ts: string } => !!x.ts)
      .sort((a, b) => b.ts.localeCompare(a.ts));

    for (const { r, ts } of rankedDecks) {
      if (jumpBackIn.length >= 4) break;
      const due = r.cappedDue;
      const studied = Math.max(0, r.cards - r.unseen);
      const progressPct = r.cards > 0 ? Math.round((studied / r.cards) * 100) : 0;
      jumpBackIn.push({
        kind: "deck",
        id: r.id,
        name: r.name,
        leaf: r.leaf,
        icon: r.icon,
        due,
        cards: r.cards,
        progressPct,
        estimatedMinutes: due > 0 ? Math.max(1, Math.round((due * secPerCard) / 60)) : 0,
        mode: r.mode,
        updatedAt: ts,
        ...(r.createdToday ? { createdToday: true } : {}),
      });
    }
  }

  return { jumpBackIn, latestNote, hasRecentVisits: visits.size > 0 };
}
