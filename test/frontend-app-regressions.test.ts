// Regression tests for Frontend App, Home v2, Ask UI, Calendar & Study bug fixes.
process.env.TZ = "America/Los_Angeles";

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expandRRule } from "../src/core/calendar.ts";
import { readCss } from "./helpers/read-css.ts";
const importWeb = (spec: string): Promise<any> => import(spec);
const {
  dayKey,
  describeRRule,
  draftToRRule,
  packTimedEvents,
  rruleToDraft,
  wallClockIsoOnDay,
} = await importWeb("../web/src/pages/calendar/calendar-utils.ts");
type RepeatDraft = {
  preset: "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly" | "custom";
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  byDay: string[];
  endKind: "never" | "until" | "count";
  untilDate: string;
  count: number;
  rawFallback: string | null;
};

function readWeb(relPath: string): string {
  return readFileSync(new URL(`../web/src/${relPath}`, import.meta.url), "utf8");
}

/** Extracts an exported function from a TSX/TS frontend file and compiles it via Node's native TS stripper. */
function loadExportedFn<T extends (...args: any[]) => any>(relPath: string, fnName: string): T {
  const src = readWeb(relPath);
  const marker = `export function ${fnName}(`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `expected exported function ${fnName} in web/src/${relPath}`);
  // Advance past the balanced parameter list `(...)` so object types in params don't trip brace counting.
  let parenDepth = 0;
  let paramsEnd = -1;
  for (let i = start + marker.length - 1; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(") {
      parenDepth++;
    } else if (ch === ")") {
      parenDepth--;
      if (parenDepth === 0) {
        paramsEnd = i + 1;
        break;
      }
    }
  }
  assert.ok(paramsEnd > start, `could not locate parameter list end for ${fnName}`);
  let braceDepth = 0;
  let started = false;
  let end = -1;
  for (let i = paramsEnd; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      braceDepth++;
      started = true;
    } else if (ch === "}") {
      braceDepth--;
      if (started && braceDepth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  assert.ok(end > paramsEnd, `could not locate body end for ${fnName}`);
  const snippet = src.slice(start, end).replace(/^export\s+/, "");
  const js = stripTypeScriptTypes(snippet, { mode: "strip" });
  return new Function(`${js}; return ${fnName};`)() as T;
}

function makeTimedOcc(id: string, title: string, startAt: string, endAt: string): any {
  return {
    id,
    calendarId: "cal-1",
    uid: `uid-${id}`,
    title,
    description: "",
    location: "",
    url: "",
    startAt,
    endAt,
    allDay: false,
    timezone: "America/Los_Angeles",
    rrule: null,
    status: "confirmed",
    color: null,
    reminders: [],
    linkedNoteId: null,
    linkedDeck: null,
    occurrenceKey: startAt,
    isRecurring: false,
    isOverride: false,
  };
}

describe("P0-9: homeApi calls /api/home paths directly without withBase()", () => {
  it("routes /api/home requests directly and preserves sub-path Bearer auth", async () => {
    const g = globalThis as Record<string, unknown>;
    const savedLoc = Object.getOwnPropertyDescriptor(g, "location");
    const savedStorage = Object.getOwnPropertyDescriptor(g, "localStorage");
    const savedFetch = Object.getOwnPropertyDescriptor(g, "fetch");
    const savedTransport = Object.getOwnPropertyDescriptor(g, "__etudeTransport");

    const calls: { url: string; method: string; auth: string | null }[] = [];
    const storageMap = new Map<string, string>([["etude.token", "tok-test-123"]]);
    Object.defineProperty(g, "location", {
      configurable: true,
      value: {
        origin: "https://app.example.test",
        pathname: "/app/start",
        search: "",
        hash: "",
        href: "https://app.example.test/app/start",
      },
    });
    Object.defineProperty(g, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => void storageMap.set(k, v),
        removeItem: (k: string) => void storageMap.delete(k),
      },
    });
    delete g.__etudeTransport;
    Object.defineProperty(g, "fetch", {
      configurable: true,
      writable: true,
      value: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const headers = new Headers(init?.headers);
        calls.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization") });
        return new Response(JSON.stringify({ ok: true, recorded: true, restored: 0 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    try {
      const { homeApi } = await importWeb("../web/src/lib/home.ts?p0-9-test");
      await homeApi.summary();
      await homeApi.visit({ kind: "deck", id: "Demo", dwellMs: 12000 });
      await homeApi.spreadBacklog(7);
      await homeApi.undoSpreadBacklog("tok", []);

      assert.deepEqual(
        calls.map((c) => [c.method, c.url, c.auth]),
        [
          ["GET", "/api/home", "Bearer tok-test-123"],
          ["POST", "/api/home/visit", "Bearer tok-test-123"],
          ["POST", "/api/home/spread-backlog", "Bearer tok-test-123"],
          ["POST", "/api/home/spread-backlog/undo", "Bearer tok-test-123"],
        ],
      );
      assert.equal(readWeb("lib/home.ts").includes("withBase("), false);
    } finally {
      if (savedLoc) Object.defineProperty(g, "location", savedLoc);
      else delete g.location;
      if (savedStorage) Object.defineProperty(g, "localStorage", savedStorage);
      else delete g.localStorage;
      if (savedFetch) Object.defineProperty(g, "fetch", savedFetch);
      else delete g.fetch;
      if (savedTransport) Object.defineProperty(g, "__etudeTransport", savedTransport);
      else delete g.__etudeTransport;
    }
  });
});

describe("P1-24: Calendar packTimedEvents & wallClockIsoOnDay on DST transition days", () => {
  it("positions events by local wall-clock minutes on Spring-Forward day (23h day)", () => {
    // 2026-03-08 in America/Los_Angeles springs forward at 02:00 -> 03:00.
    const day = "2026-03-08";
    const early = makeTimedOcc(
      "early",
      "Before DST",
      new Date(2026, 2, 8, 0, 30, 0, 0).toISOString(),
      new Date(2026, 2, 8, 1, 30, 0, 0).toISOString(),
    );
    const morning = makeTimedOcc(
      "morning",
      "Morning Review",
      new Date(2026, 2, 8, 9, 0, 0, 0).toISOString(),
      new Date(2026, 2, 8, 10, 0, 0, 0).toISOString(),
    );
    const late = makeTimedOcc(
      "late",
      "Until Midnight",
      new Date(2026, 2, 8, 23, 0, 0, 0).toISOString(),
      new Date(2026, 2, 9, 0, 0, 0, 0).toISOString(),
    );

    const packed = packTimedEvents([early, morning, late], day);
    assert.equal(packed.length, 3);
    assert.equal(packed[0].startMin, 30);
    assert.equal(packed[0].actualEndMin, 90);
    // Elapsed ms from midnight is 8h (480m), but wall-clock is 09:00 (540m) -> 10:00 (600m).
    assert.equal(packed[1].startMin, 540);
    assert.equal(packed[1].actualEndMin, 600);
    assert.equal(packed[2].startMin, 1380);
    assert.equal(packed[2].actualEndMin, 1440);
  });

  it("positions events by local wall-clock minutes on Fall-Back day (25h day)", () => {
    // 2026-11-01 in America/Los_Angeles falls back at 02:00 -> 01:00.
    const day = "2026-11-01";
    const morning = makeTimedOcc(
      "morning",
      "Morning Review",
      new Date(2026, 10, 1, 9, 0, 0, 0).toISOString(),
      new Date(2026, 10, 1, 10, 30, 0, 0).toISOString(),
    );
    const late = makeTimedOcc(
      "late",
      "Late Evening",
      new Date(2026, 10, 1, 23, 0, 0, 0).toISOString(),
      new Date(2026, 10, 2, 0, 0, 0, 0).toISOString(),
    );

    const packed = packTimedEvents([morning, late], day);
    assert.equal(packed.length, 2);
    // Elapsed ms from midnight is 10h (600m), but wall-clock is 09:00 (540m) -> 10:30 (630m).
    assert.equal(packed[0].startMin, 540);
    assert.equal(packed[0].actualEndMin, 630);
    assert.equal(packed[1].startMin, 1380);
    assert.equal(packed[1].actualEndMin, 1440);
  });

  it("wallClockIsoOnDay constructs exact local wall-clock times across DST and midnight", () => {
    for (const day of ["2026-03-08", "2026-11-01"]) {
      const at9 = new Date(wallClockIsoOnDay(day, 9 * 60 + 15));
      assert.equal(dayKey(at9), day);
      assert.equal(at9.getHours(), 9);
      assert.equal(at9.getMinutes(), 15);

      const atZero = new Date(wallClockIsoOnDay(day, 0));
      assert.equal(dayKey(atZero), day);
      assert.equal(atZero.getHours(), 0);
      assert.equal(atZero.getMinutes(), 0);

      const atEnd = new Date(wallClockIsoOnDay(day, 1440));
      assert.notEqual(dayKey(atEnd), day);
      assert.equal(atEnd.getHours(), 0);
      assert.equal(atEnd.getMinutes(), 0);
    }
  });
});

describe("P1-25: Calendar RRULE UNTIL preserves evening occurrences in UTC- timezones", () => {
  it("encodes local end-of-day in UTC for timed events, round-trips via rruleToDraft, and includes evening events in expandRRule", () => {
    const draft: RepeatDraft = {
      preset: "custom",
      freq: "DAILY",
      interval: 1,
      byDay: ["MO"],
      endKind: "until",
      untilDate: "2026-06-15",
      count: 10,
      rawFallback: null,
    };

    const rrule = draftToRRule(draft, false);
    assert.ok(rrule);
    // In America/Los_Angeles (PDT, UTC-7 in June), 2026-06-15 23:59:59 local == 2026-06-16T06:59:59Z.
    assert.equal(rrule, "FREQ=DAILY;UNTIL=20260616T065959Z");

    const roundTripped = rruleToDraft(rrule, "2026-06-10");
    assert.equal(roundTripped.endKind, "until");
    assert.equal(roundTripped.untilDate, "2026-06-15");

    const desc = describeRRule(rrule, "en-US");
    assert.ok(desc?.includes("Jun 15, 2026"), `expected description to show local date Jun 15, 2026, got: ${desc}`);

    // Evening event at 19:00 local (02:00Z next day) MUST appear on 2026-06-15 and NOT on 2026-06-16.
    const startIso = new Date(2026, 5, 13, 19, 0, 0, 0).toISOString();
    const endIso = new Date(2026, 5, 13, 20, 0, 0, 0).toISOString();
    const occs = expandRRule(
      {
        startAt: startIso,
        endAt: endIso,
        allDay: false,
        timezone: "America/Los_Angeles",
        rrule,
        exdates: [],
      },
      new Date(2026, 5, 13, 0, 0, 0, 0).toISOString(),
      new Date(2026, 5, 20, 0, 0, 0, 0).toISOString(),
    );
    assert.deepEqual(
      occs.map((o) => dayKey(new Date(o.startAt))),
      ["2026-06-13", "2026-06-14", "2026-06-15"],
    );
  });

  it("keeps date-only UNTIL=YYYYMMDD for all-day events", () => {
    const draft: RepeatDraft = {
      preset: "custom",
      freq: "WEEKLY",
      interval: 1,
      byDay: ["MO"],
      endKind: "until",
      untilDate: "2026-06-15",
      count: 10,
      rawFallback: null,
    };
    const rrule = draftToRRule(draft, true);
    assert.equal(rrule, "FREQ=WEEKLY;BYDAY=MO;UNTIL=20260615");
    const roundTripped = rruleToDraft(rrule, "2026-06-01");
    assert.equal(roundTripped.untilDate, "2026-06-15");
  });
});

describe("P2-38: spell-client resolveSpellBaseUrl handles nested phone routes", () => {
  const resolveSpellBaseUrl = loadExportedFn<
    (rawBase: string | undefined, loc?: { href?: string; origin?: string } | null) => string
  >("lib/spell-client.ts", "resolveSpellBaseUrl");

  it("resolves relative './' against origin root rather than nested route path", () => {
    assert.equal(
      resolveSpellBaseUrl("./", {
        origin: "capacitor://localhost",
        href: "capacitor://localhost/types/basic",
      }),
      "capacitor://localhost/",
    );
    assert.equal(
      resolveSpellBaseUrl("./", {
        origin: "https://localhost",
        href: "https://localhost/plugin/demo/screen",
      }),
      "https://localhost/",
    );
  });

  it("preserves non-relative sub-path bases and file:// fallback", () => {
    assert.equal(
      resolveSpellBaseUrl("/app/", {
        origin: "https://app.example.test",
        href: "https://app.example.test/app/types/basic",
      }),
      "https://app.example.test/app/",
    );
    assert.equal(
      resolveSpellBaseUrl("./", {
        origin: "null",
        href: "file:///bundle/index.html",
      }),
      "file:///bundle/",
    );
    assert.equal(resolveSpellBaseUrl("./", null), "http://localhost/");
  });
});

describe("P2-29: HtmlWidget host-side userActivation + cooldown guard", () => {
  const canWidgetAutoSend = loadExportedFn<
    (opts: {
      now: number;
      mountedAt: number;
      lastInteractAt: number;
      lastSentAt: number;
      userActivationActive: boolean;
      frameFocused: boolean;
    }) => boolean
  >("components/agent-rich/widgets.tsx", "canWidgetAutoSend");

  it("blocks silent auto-send on load and stale idle timer sends", () => {
    // Immediate postMessage on load right after user clicked Send (userActivation still true, frame not focused).
    assert.equal(
      canWidgetAutoSend({
        now: 10_200,
        mountedAt: 10_000,
        lastInteractAt: 0,
        lastSentAt: 0,
        userActivationActive: true,
        frameFocused: false,
      }),
      false,
    );
    // Delayed setTimeout when user has no active gesture and did not interact with the widget.
    assert.equal(
      canWidgetAutoSend({
        now: 15_000,
        mountedAt: 10_000,
        lastInteractAt: 0,
        lastSentAt: 0,
        userActivationActive: false,
        frameFocused: false,
      }),
      false,
    );
  });

  it("allows genuine widget interaction and enforces cooldown rate-limiting", () => {
    // User clicked inside widget iframe (iframe focused + userActivationActive).
    assert.equal(
      canWidgetAutoSend({
        now: 10_300,
        mountedAt: 10_000,
        lastInteractAt: 0,
        lastSentAt: 0,
        userActivationActive: true,
        frameFocused: true,
      }),
      true,
    );
    // Rapid second send within 1s cooldown is blocked.
    assert.equal(
      canWidgetAutoSend({
        now: 10_800,
        mountedAt: 10_000,
        lastInteractAt: 10_300,
        lastSentAt: 10_300,
        userActivationActive: true,
        frameFocused: true,
      }),
      false,
    );
    // Allowed again after cooldown expires with recent interaction.
    assert.equal(
      canWidgetAutoSend({
        now: 11_400,
        mountedAt: 10_000,
        lastInteractAt: 11_350,
        lastSentAt: 10_300,
        userActivationActive: true,
        frameFocused: true,
      }),
      true,
    );
  });

  it("disables send by default on raw FileWidget, keeps allowSend on ```widget file embeds, and uses transient userActivation.isActive in BRIDGE_SCRIPT", () => {
    const rich = readWeb("components/agent-rich/widgets.tsx");
    assert.match(rich, /navigator\.userActivation\s*&&\s*!navigator\.userActivation\.isActive/);
    assert.match(rich, /function FileWidget\(\{ src, height, bare = false, allowSend = false \}/);
    assert.match(rich, /<HtmlWidget html=\{html\} height=\{height\} bare=\{bare\} allowSend=\{allowSend\} \/>/);
    assert.match(rich, /<FileWidget src=\{shownUrl\(host, j\.file\)\} height=\{height\} bare=\{b\} allowSend \/>/);
  });
});

describe("P2-57: CardFrame canAutoFocusCardFrame avoids focus-without-user-activation", () => {
  const canAutoFocusCardFrame = loadExportedFn<
    (
      doc?: { hasFocus(): boolean; visibilityState: string },
      nav?: { userActivation?: { hasBeenActive: boolean } },
    ) => boolean
  >("components/card-frame.tsx", "canAutoFocusCardFrame");

  it("blocks autofocus on cold load without user activation and in background tabs", () => {
    assert.equal(
      canAutoFocusCardFrame(
        { hasFocus: () => true, visibilityState: "visible" },
        { userActivation: { hasBeenActive: false } },
      ),
      false,
    );
    assert.equal(
      canAutoFocusCardFrame(
        { hasFocus: () => false, visibilityState: "visible" },
        { userActivation: { hasBeenActive: true } },
      ),
      false,
    );
    assert.equal(
      canAutoFocusCardFrame(
        { hasFocus: () => true, visibilityState: "hidden" },
        { userActivation: { hasBeenActive: true } },
      ),
      false,
    );
  });

  it("allows autofocus during active study sessions and when userActivation API is unavailable", () => {
    assert.equal(
      canAutoFocusCardFrame(
        { hasFocus: () => true, visibilityState: "visible" },
        { userActivation: { hasBeenActive: true } },
      ),
      true,
    );
    assert.equal(
      canAutoFocusCardFrame(
        { hasFocus: () => true, visibilityState: "visible" },
        {},
      ),
      true,
    );
  });
});

describe("Frontend regression invariants across Home v2, Ask, Study, Calendar, Plugins & Routes", () => {
  it("P0-10 & P2-72: DesktopHome preserves deck config on pauseDeckNewToday and passes locale to HomeCalendar", () => {
    const src = readWeb("components/desktop-home.tsx");
    assert.match(src, /const detail = await api\.deck\(deckName\);/);
    assert.match(src, /\.\.\.detail\.config/);
    assert.match(src, /detail\.config\.todayLimits\?\.day === summary\.today\.day/);
    const cal = readWeb("components/home-calendar.tsx");
    assert.match(cal, /const \{ t, locale, fmtDate, fmtTime, fmtNumber \} = useI18n\(\);/);
    assert.match(cal, /<MiniMonth[\s\S]*locale=\{locale\}/);
  });

  it("P1-23 & P2-47: App handles phone /ask route and keys StatsPage by deck", () => {
    const src = readWeb("app/route-host.tsx");
    assert.match(
      src,
      /if \(phone && path === "\/ask"\) (?:return <LazyPhoneAskPage\b|[\s\S]*agent\.setOpen\(true,\s*"\/"\)[\s\S]*navigate\("\/", \{ replace: true \}\))/,
    );
    assert.match(src, /<StatsPage key=\{params\.get\("deck"\) \?\? "__all"\} deck=\{params\.get\("deck"\) \?\? undefined\} \/>/);
  });

  it("P1-26: StudyPage and WatchPage guard global keyboard listeners", () => {
    for (const file of ["pages/study.tsx", "pages/watch.tsx"]) {
      const src = readWeb(file);
      assert.match(src, /if \(e\.defaultPrevented \|\| e\.isComposing\) return;/, file);
      assert.match(src, /rootRef\.current\?\.closest\("\.notes-split\.is-multi \.note-pane:not\(\.is-focus\)"\)/, file);
      assert.match(src, /\[role="dialog"\]:not\(\[data-state="closed"\]\), \[role="alertdialog"\]:not\(\[data-state="closed"\]\), \[role="menu"\]:not\(\[data-state="closed"\]\)/, file);
      assert.match(src, /\[data-agent-panel\], \[data-minimi-chat\], \.cm-editor, \.excalidraw/, file);
    }
  });

  it("P1-27, P1-28, P2-36, P2-37, P2-43, P2-44, P2-45, P3-15: agent-panel, voice dialogs & message-list invariants", () => {
    const panel = readWeb("components/agent-panel.tsx");
    const chat = readWeb("components/agent/use-agent-chat.ts");
    const composer = readWeb("components/agent/composer.tsx");
    // P1-27 & P2-36
    assert.match(chat, /:not\(\[data-minimi-chat\]\)/);
    assert.ok((composer.match(/:not\(\[data-minimi-chat\]\)/g) ?? []).length >= 2);
    assert.match(chat, /\[data-voice-bar\]/);
    assert.match(composer, /\bdata-voice-bar\b/);
    // P1-28
    const dictation = readWeb("lib/use-dictation.ts");
    for (const source of [composer, readWeb("components/phone-ask/use-voice-input.ts")]) assert.match(source, /useDictation\(\{[\s\S]*?owner: chat\.dictationOwner/);
    assert.match(dictation, /if \(active\.current\) return;/);
    assert.match(dictation, /if \(active\.current !== run \|\| left\(run\)\) \{\s*rec\.cancel\(\);/);
    // P2-37
    assert.match(chat, /holdReload\(\(\) => reloadBusyRef\.current\)/);
    // P2-43
    assert.match(chat, /if \(done\.length\) setAtts\(done\);/);
    // P2-44
    assert.match(chat, /catch \(e\) \{\s*setPicks\(\(p\) => \{/);
    // P2-45
    for (const source of [panel, chat, composer, readWeb("components/agent/selection-reply-pill.tsx"), readWeb("components/agent/panel-viewport.ts")]) {
      assert.equal(source.includes("location.pathname"), false);
    }
    // P3-15
    assert.match(panel, /TAB_PREFILL_EVENT/);

    const voiceDlg = readWeb("components/voice-dictation-dialog.tsx");
    assert.match(voiceDlg, /role="dialog"[\s\S]*?data-state=\{presence\.state\}[\s\S]*?data-voice-dialog/);
    assert.match(voiceDlg, /role="dialog"[\s\S]*?data-state=\{presence\.state\}[\s\S]*?data-tts-dialog/);

    const msgList = readWeb("components/agent/message-list.tsx");
    assert.match(msgList, /if \(e\.key === "Escape"\) \{\s*e\.preventDefault\(\);\s*setOpen\(false\);/);
    const readAloud = readWeb("components/agent/use-read-aloud.ts");
    for (const source of [msgList, readWeb("components/phone-ask/reply-actions.tsx")]) assert.match(source, /useReadAloud\(plain,/);
    assert.match(readAloud, /seqRef/);
    assert.match(readAloud, /abortRef/);
  });

  it("P1-30: slash menu resets closedFor when text changes", () => {
    const src = readWeb("components/agent/slash-menu.tsx");
    assert.match(src, /if \(closedFor !== null && text !== closedFor\) setClosedFor\(null\);/);
  });

  it("P1-32: Types search clips its collapsed content and expands on focus or input", () => {
    const src = readWeb("pages/types.tsx");
    assert.match(src, /<SearchField\s+containerClassName=\{cn\("types-search overflow-hidden", searching \|\| query \? "w-full sm:w-auto" : "w-11 sm:w-auto"/);
    assert.match(src, /onFocus=\{\(\) => setSearching\(true\)\}/);
    assert.match(readCss(), /\.types-search:not\(:focus-within\)\.w-11 \{[^}]*padding-inline-end: 0;/);
  });

  it("P2-37 & P2-45: live-reload, chat-sidebar, view-remote use appPath() and contentEditable guard", () => {
    const lr = readWeb("lib/live-reload.ts");
    assert.match(lr, /a\.isContentEditable/);
    assert.match(lr, /appPath\(\)/);
    assert.equal(lr.includes("location.pathname"), false);

    const cs = readWeb("components/chat-sidebar.tsx");
    assert.equal(cs.includes("location.pathname"), false);
    assert.equal(cs.includes("/settings?tab=ai"), false);
    assert.match(cs, /\/settings#ai-agents/);

    const vr = readWeb("lib/view-remote.ts");
    assert.equal(vr.includes("location.pathname"), false);
    assert.match(vr, /appPath\(\) \+ location\.search/);
  });

  it("P2-40: PluginHost stores hydratedUiRef as a Map keyed by pluginId", () => {
    const src = readWeb("components/plugin-host.tsx");
    assert.match(src, /hydratedUiRef = useRef<Map<string, string>>\(new Map\(\)\)/);
    assert.match(src, /hydratedUiRef\.current\.delete\(prevId\)/);
  });

  it("P2-41 & P2-42: StudyPage, EmbedStudy, and CoursePage guard async races", () => {
    const study = readWeb("pages/study.tsx");
    assert.match(study, /cardGenRef/);
    assert.match(study, /askAbortRef/);

    const embed = readWeb("pages/embed.tsx");
    assert.match(embed, /cardGenRef/);

    const course = readWeb("pages/course.tsx");
    assert.match(course, /resetProgress[\s\S]*window\.clearTimeout\(saveTimer\.current\)[\s\S]*pendingSave\.current = null/);
  });

  it("P2-46 & P2-47 & P3-16: Calendar, MonthView, Browse, Stats, Deck, ScreenView invariants", () => {
    const cal = readWeb("pages/calendar/use-calendar-keys.ts");
    assert.match(cal, /shellRef\.current\?\.closest\("\.notes-split\.is-multi \.note-pane:not\(\.is-focus\)"\)/);
    assert.match(cal, /if \(popover\) \{\s*e\.preventDefault\(\);/);

    const mv = readWeb("pages/calendar/month-view.tsx");
    assert.match(mv, /if \(e\.key !== "Escape" \|\| e\.defaultPrevented\) return;\s*e\.preventDefault\(\);/);
    assert.match(mv, /data-state=\{overflow \? "open" : overflowPresence\.state\}/);

    const browse = readWeb("pages/browse.tsx");
    assert.match(browse, /if \(e\.defaultPrevented \|\| e\.isComposing\) return;/);
    assert.match(browse, /rootRef\.current\?\.closest\("\.notes-split\.is-multi \.note-pane:not\(\.is-focus\)"\)/);

    const stats = ["pages/stats.tsx", ...readdirSync(new URL("../web/src/pages/stats/", import.meta.url)).map((f) => `pages/stats/${f}`)].map(readWeb).join("\n");
    // Stats and the deck picker share one request lifecycle; reject stale data for both together.
    assert.match(stats, /if \(alive\) setSnapshot\(\{ deck, stats, decks \}\)/);
    assert.match(stats, /if \(alive\) setMap\(m\)/);
    assert.match(stats, /if \(alive\) setSummary\(s\)/);
    assert.equal((stats.match(/alive = false;/g) ?? []).length, 3);

    const deck = readWeb("pages/deck/cards.tsx");
    // A newer list request makes every older answer stale.
    assert.match(deck, /const pending = useRef<CardsRequest \| null>\(null\);/);
    assert.ok((deck.match(/if \(pending\.current !== request\) return;/g) ?? []).length >= 4);

    const sv = readWeb("components/screen-view.tsx");
    assert.match(sv, /safeDecodeURIComponent/);
    assert.equal(sv.includes("decodeURIComponent("), false);
  });
});
