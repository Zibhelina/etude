// Recursive Deck Home: any deck or subdeck can open a built-in Catalog or its own sandboxed
// `home.html` (World Map, song browser, lesson path, tactic hub). Subdecks open recursively into
// their own home (or straight into Study when they use the default queue).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Folder, Play, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/workspace";
import { Breadcrumb, EmptyState, Page } from "@/components/page";
import { DeckIcon } from "@/components/deck-icon";
import { api, type DeckHomeData, type DeckHomeSubdeck } from "@/lib/api";
import { navigate } from "@/lib/router";
import { pageScheme, THEME_EVENT, useScheme } from "@/lib/theme";
import { etudeFetch, isLocal } from "@/lib/transport";
import { safeDecodeURIComponent } from "@/lib/http";
import { fmtFixedPercent, fmtNumber, t, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { trackEvent } from "@/lib/telemetry";
import { studyRemainingCounts } from "@/lib/study-counts";
import { usePhone } from "@/lib/phone";
import "./decks-ui.css";

const enc = encodeURIComponent;
const NONCE_PLACEHOLDER = 'nonce="%ETUDE_NONCE%"';
const withPageNonce = (html: string) => html.replaceAll(NONCE_PLACEHOLDER, `nonce="${(globalThis as { __etudeFrameNonce?: string }).__etudeFrameNonce ?? ""}"`);

const THEME_VARS = [
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground", "--muted",
  "--muted-foreground", "--secondary", "--secondary-foreground", "--border", "--input", "--primary", "--primary-foreground",
  "--accent", "--accent-foreground", "--ring", "--destructive", "--success", "--warning", "--danger", "--highlight",
  "--again", "--hard", "--good", "--easy", "--new", "--learn", "--review", "--radius", "--font-sans", "--font-mono",
];

function homeTheme() {
  const cs = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const v of THEME_VARS) {
    const val = cs.getPropertyValue(v).trim();
    if (val) vars[v] = val;
  }
  return { scheme: pageScheme(), vars };
}

/** Compact label for a card's scheduler state / progress in the built-in Catalog view. */
function progressBadge(c: DeckHomeData["cards"][number]): string {
  const p = c.progress as Record<string, unknown> | null;
  if (p && typeof p === "object") {
    if (typeof p.stars === "number") return `${"★".repeat(Math.min(5, Math.max(0, Math.round(p.stars))))}`;
    if (typeof p.box === "number") return t("decks.home.boxBadge", { n: fmtNumber(p.box) });
    if (typeof p.level === "number") return t("decks.home.levelBadge", { n: fmtNumber(p.level) });
    if (typeof p.pct === "number") return fmtFixedPercent(p.pct / 100, 0);
  }
  if (c.state === 0) return t("decks.common.stateNew");
  if (c.reps > 0) return `${fmtNumber(c.reps)}×`;
  return "";
}

function openSubdeck(sub: Pick<DeckHomeSubdeck, "name" | "home" | "mode">) {
  if (sub.mode === "watch") navigate(`/watch?deck=${enc(sub.name)}`);
  else if (sub.home !== "queue") navigate(`/home?deck=${enc(sub.name)}`);
  else navigate(`/study?deck=${enc(sub.name)}`);
}

/** Sandboxed iframe host for a custom `home.html` Deck Home. */
function DeckHomeFrame({
  data,
  onOpenDeck,
  onOpenCard,
  onStudy,
}: {
  data: DeckHomeData;
  onOpenDeck(name: string): void;
  onOpenCard(cardId: number): void;
  onStudy(opts: { deck?: string; q?: string; ahead?: boolean }): void;
}) {
  const { t: tr } = useI18n();
  const iframe = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(320);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef({ data, onOpenDeck, onOpenCard, onStudy });
  latest.current = { data, onOpenDeck, onOpenCard, onStudy };
  const src = `/frame-home/${enc(data.deck.name)}`;
  const local = isLocal();
  const [localHtml, setLocalHtml] = useState<string | null>(null);
  const scheme = useScheme();

  const post = useCallback((msg: Record<string, unknown>, transfer: Transferable[] = []) => {
    iframe.current?.contentWindow?.postMessage({ etude: 1, ...msg }, "*", transfer);
  }, []);

  useEffect(() => {
    if (!local) return;
    let live = true;
    setLocalHtml(null);
    etudeFetch(src)
      .then((r) => r.text())
      .then((html) => live && setLocalHtml(html))
      .catch((e) => toast.error(String(e?.message ?? e)));
    return () => {
      live = false;
    };
  }, [local, src]);

  useEffect(() => {
    if (!loaded) return;
    post({ type: "update", deck: data.deck, subdecks: data.subdecks, cards: data.cards, stats: data.stats });
  }, [loaded, data, post]);

  useEffect(() => {
    setLoaded(false);
    let deckEventsSent = 0;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.current?.contentWindow) return;
      const msg = e.data;
      if (!msg || msg.etude !== 1) return;
      const cur = latest.current;
      switch (msg.type) {
        case "loaded": {
          const typeId = cur.data.deck.typeId;
          const prefsPromise = typeId ? api.typePrefs(typeId).catch(() => ({})) : Promise.resolve({});
          prefsPromise.then((prefs) =>
            post({ type: "init", deck: cur.data.deck, subdecks: cur.data.subdecks, cards: cur.data.cards, stats: cur.data.stats, prefs, theme: homeTheme() }),
          );
          break;
        }
        case "mounted":
          setLoaded(true);
          break;
        case "size":
          if (typeof msg.height === "number") setHeight(Math.max(200, Math.min(msg.height + 8, 8000)));
          break;
        case "open-deck": {
          const target = typeof msg.deck === "string" ? msg.deck.trim() : "";
          if (!target) break;
          // Only allow navigating to this deck, its subdecks, or its direct parent.
          const self = cur.data.deck.name;
          const ok = target === self || target.startsWith(self + "::") || target === cur.data.deck.parent;
          if (ok) cur.onOpenDeck(target);
          break;
        }
        case "open-card": {
          const id = Number(msg.cardId);
          if (Number.isInteger(id) && cur.data.cards.some((c) => c.cardId === id)) cur.onOpenCard(id);
          break;
        }
        case "study": {
          const target = typeof msg.deck === "string" && msg.deck.trim() ? msg.deck.trim() : cur.data.deck.name;
          const self = cur.data.deck.name;
          if (target !== self && !target.startsWith(self + "::")) break;
          cur.onStudy({ deck: target, q: typeof msg.q === "string" ? msg.q : undefined, ahead: msg.ahead === true });
          break;
        }
        case "set-pref": {
          const typeId = cur.data.deck.typeId;
          if (typeId && typeof msg.key === "string") void api.setTypePref(typeId, msg.key, msg.value ?? null).catch(() => {});
          break;
        }
        case "track": {
          if (deckEventsSent >= 50) break;
          const action = typeof msg.action === "string" ? msg.action.trim().toLowerCase() : "";
          if (!action || !/^[a-z0-9][a-z0-9_.:/-]{0,63}$/.test(action)) break;
          deckEventsSent++;
          const rawProps = msg.props && typeof msg.props === "object" && !Array.isArray(msg.props) ? (msg.props as Record<string, unknown>) : undefined;
          trackEvent("deck.event", { screen: "home", target: action, deckName: cur.data.deck.name, props: rawProps });
          break;
        }
        case "error":
          toast.error(String(msg.message ?? t("decks.home.frameError")));
          break;
        case "get": {
          const req = msg.req;
          let path = "";
          try {
            const u = new URL(String(msg.url), location.href);
            path = u.pathname + u.search;
          } catch {}
          if (!isLocal() || !/^\/(media|type-assets)\//.test(path)) {
            post({ type: "bytes", req, error: "not allowed" });
            break;
          }
          const assetType = /^\/type-assets\/([^/?#]+)\//.exec(path)?.[1];
          const own = cur.data.deck.typeId;
          if (assetType && own && safeDecodeURIComponent(assetType) !== own) {
            post({ type: "bytes", req, error: "not allowed" });
            break;
          }
          etudeFetch(path)
            .then(async (r) => {
              const body = await r.arrayBuffer();
              post({ type: "bytes", req, status: r.status, contentType: r.headers.get("content-type") ?? "", body }, [body]);
            })
            .catch((err) => post({ type: "bytes", req, error: String(err?.message ?? err) }));
          break;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [data.deck.name, post]);

  useEffect(() => {
    const onTheme = () => post({ type: "theme", theme: homeTheme() });
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, [post]);

  return (
    <iframe
      key={data.deck.name}
      ref={iframe}
      title={tr("decks.home.frameTitle", { title: data.deck.title })}
      sandbox="allow-scripts"
      src={local ? undefined : src}
      srcDoc={local && localHtml !== null ? withPageNonce(localHtml) : undefined}
      className="block w-full border-0 bg-transparent"
      style={{ height, colorScheme: scheme }}
    />
  );
}

export function DeckHomePage({ name }: { name: string }) {
  const { t: tr, fmtNumber: fn } = useI18n();
  const phone = usePhone();
  const canvas = phone ? undefined : "dk-page dk-canvas is-narrow";
  const [data, setData] = useState<DeckHomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const r = await api.deckHome(name);
      setData(r);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [name]);

  useEffect(() => {
    trackEvent("deck.open", { screen: "home", deckName: name });
  }, [name]);
  useEffect(() => {
    reload();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  const tags = useMemo(() => {
    if (!data) return [];
    const counts = new Map<string, number>();
    for (const c of data.cards) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [data]);

  const filteredCards = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.cards.filter((c) => {
      if (tag && !c.tags.includes(tag)) return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.face.toLowerCase().includes(q) || c.tags.some((t) => t.toLowerCase().includes(q));
    });
  }, [data, query, tag]);

  if (error && !data) {
    return (
      <Page className={canvas}>
        <EmptyState title={tr("decks.home.openErrorTitle")} action={<Button variant="outline" size="sm" onClick={() => navigate("/?library=1")}>{tr("decks.detail.backToDecks")}</Button>}>
          {error}
        </EmptyState>
      </Page>
    );
  }
  if (!data) {
    return (
      <Page className={canvas}>
        <div role="status" aria-busy="true" aria-label={tr("decks.common.loading")}>
          <div className="et-shimmer h-3.5 w-24 rounded-md" />
          <div className="et-shimmer mt-4 h-8 w-64 rounded-lg" />
          <div className="mt-8 grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="et-sk-plate grid gap-2.5 p-4"><span className="et-shimmer h-3.5 w-2/3 rounded-md" /><span className="et-shimmer h-3 w-1/3 rounded-md" /></div>)}</div>
        </div>
      </Page>
    );
  }

  const parts = data.deck.name.split("::");
  const crumbs = [
    { label: tr("decks.common.decks"), onClick: () => navigate("/?library=1") },
    ...parts.slice(0, -1).map((p, i) => {
      const target = parts.slice(0, i + 1).join("::");
      return {
        label: p,
        onClick: async () => {
          try {
            const parentHome = await api.deckHome(target);
            navigate(parentHome.deck.home !== "queue" ? `/home?deck=${enc(target)}` : `/deck?name=${enc(target)}`);
          } catch {
            navigate(`/deck?name=${enc(target)}`);
          }
        },
      };
    }),
  ];

  const handleOpenDeck = async (target: string) => {
    const sub = data.subdecks.find((s) => s.name === target);
    if (sub) return openSubdeck(sub);
    try {
      const targetHome = await api.deckHome(target);
      navigate(targetHome.deck.home !== "queue" ? `/home?deck=${enc(target)}` : `/study?deck=${enc(target)}`);
    } catch {
      navigate(`/study?deck=${enc(target)}`);
    }
  };

  return (
    <Page className={canvas}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Breadcrumb items={crumbs} />
          <div className="mt-1.5 flex items-center gap-2.5">
            {data.deck.icon && <DeckIcon icon={data.deck.icon} size={28} />}
            <h1 className={phone ? "text-[24px] font-semibold tracking-tight" : "text-[34px] leading-[1.12] font-[650] tracking-[-0.034em]"}>{data.deck.title}</h1>
          </div>
          {data.deck.description && <p className="mt-1 text-[14px] text-muted-foreground">{data.deck.description}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => navigate(`/deck?name=${enc(data.deck.name)}`)}>
            <SlidersHorizontal className="size-3.5" />
            {tr("decks.detail.tabManage")}
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => navigate(`/study?deck=${enc(data.deck.name)}`)}>
            <Play className="size-3.5" />
            {tr("decks.home.studyQueue")}
          </Button>
        </div>
      </div>

      <div className="mt-6">
        {data.deck.home === "custom" ? (
          <DeckHomeFrame
            data={data}
            onOpenDeck={handleOpenDeck}
            onOpenCard={(cardId) => navigate(`/study?deck=${enc(data.deck.name)}&card=${cardId}`)}
            onStudy={({ deck, q, ahead }) => {
              const p = new URLSearchParams();
              p.set("deck", deck ?? data.deck.name);
              if (q) p.set("q", q);
              if (ahead) p.set("ahead", "1");
              navigate(`/study?${p}`);
            }}
          />
        ) : (
          <div className="space-y-6" data-deck-home="catalog">
            {data.subdecks.length > 0 && (
              <section>
                <h2 className={phone ? "mb-2.5 text-[12px] font-semibold tracking-wide uppercase text-muted-foreground" : "dk-section-title"}>{tr("decks.home.sections")}</h2>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {data.subdecks.map((sub) => {
                    const due = studyRemainingCounts(sub).total;
                    const cardsStr = tr("decks.common.cardsCount", { count: sub.cards, n: fn(sub.cards) });
                    return (
                      <button
                        key={sub.name}
                        type="button"
                        onClick={() => openSubdeck(sub)}
                        className="group flex items-center gap-3 rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-4 text-left transition-colors hover:bg-[var(--et-tile-elevated)]"
                      >
                        {sub.icon ? <DeckIcon icon={sub.icon} size={28} /> : <Folder className="size-5 shrink-0 text-muted-foreground" />}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-semibold">{sub.title}</div>
                          <div className="mt-0.5 text-[12.5px] text-muted-foreground">
                            {due > 0 ? tr("decks.home.subdeckStatsDue", { cards: cardsStr, due: fn(due) }) : cardsStr}
                          </div>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {data.cards.length > 0 && (
              <section>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <SearchField containerClassName="flex-1 basis-[200px]" value={query} onChange={(e) => setQuery(e.target.value)}
                    placeholder={tr("decks.home.filterPlaceholder")} aria-label={tr("decks.home.filterPlaceholder")}
                    clear={query ? { label: tr("decks.detail.clearSearch"), run: () => setQuery("") } : undefined} />
                  {tags.length > 0 && (
                    <div className={phone ? "flex flex-wrap gap-1.5" : "dk-chips"}>
                      <button
                        type="button"
                        onClick={() => setTag(null)}
                        aria-pressed={tag === null}
                        className={phone ? cn("rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors", tag === null ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent") : "dk-chip"}
                      >
                        {tr("decks.common.all")}
                      </button>
                      {tags.slice(0, 12).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setTag(tag === t ? null : t)}
                          aria-pressed={tag === t}
                          className={phone ? cn("rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors", tag === t ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent") : "dk-chip"}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="divide-y divide-[var(--et-hairline)] overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]">
                  {filteredCards.map((c) => {
                    const badge = progressBadge(c);
                    return (
                      <button
                        key={c.cardId}
                        type="button"
                        onClick={() => navigate(`/study?deck=${enc(data.deck.name)}&card=${c.cardId}`)}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium">{c.title || c.itemId}</div>
                          {(c.face !== "main" || c.tags.length > 0) && (
                            <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                              {c.face !== "main" ? c.face : ""}
                              {c.face !== "main" && c.tags.length > 0 ? " · " : ""}
                              {c.tags.join(" · ")}
                            </div>
                          )}
                        </div>
                        {badge && <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[12px] font-medium tabular-nums">{badge}</span>}
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                    );
                  })}
                  {filteredCards.length === 0 && <div className="px-4 py-8 text-center text-[13.5px] text-muted-foreground">{tr("decks.home.noMatchingCards")}</div>}
                </div>
              </section>
            )}

            {data.subdecks.length === 0 && data.cards.length === 0 && (
              <EmptyState title={tr("decks.home.emptyTitle")} action={<Button variant="outline" size="sm" onClick={() => navigate(`/deck?name=${enc(data.deck.name)}`)}>{tr("decks.detail.addCards")}</Button>}>
                {tr("decks.home.emptyBody")}
              </EmptyState>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
