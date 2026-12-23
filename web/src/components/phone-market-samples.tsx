// "Try sample cards" on a deck's phone page: a few of its real cards, running before you get the deck. A deck's file can
// be several megabytes, so nothing is fetched until the reader asks. Nothing here is saved or scheduled.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Layers, Loader2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { CardFrame, type CardFrameHandle, type CardResult } from "@/components/card-frame";
import { api, type CardType, type MarketEntry } from "@/lib/api";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const SAMPLES = 5;

interface Sample {
  def: CardType;
  html: string;
  fields: Record<string, unknown>;
}

interface Shown {
  view: Record<string, unknown>;
  key: Record<string, unknown>;
  seed: number;
}

/** A few items from start to end of the deck, so the samples cover more than its first lesson. */
export function spread<T>(items: T[], n = SAMPLES): T[] {
  if (items.length <= n) return items;
  return Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]);
}

async function loadSamples(entry: MarketEntry): Promise<Sample[]> {
  const { content } = await api.marketEntry(entry.kind, entry.id);
  const types = new Map<string, Promise<{ def: CardType; html: string } | null>>();
  // The deck brings its own card types; the rest are built in.
  const typeOf = (id: string) => {
    if (!types.has(id)) {
      const def = content.types?.find((x) => x.id === id);
      types.set(
        id,
        (def ? Promise.resolve(def) : api.type(id))
          .then(async (d) => ({ def: d, html: (await api.frameHtml(d)).html }))
          .catch(() => null),
      );
    }
    return types.get(id)!;
  };
  const found = await Promise.all(
    spread(content.items ?? []).map(async (item) => {
      const type = await typeOf(item.type);
      return type && { ...type, fields: item.fields };
    }),
  );
  return found.filter((x) => x !== null);
}

function SectionHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex min-h-7 items-center justify-between gap-3">
      <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{title}</h2>
      {children}
    </div>
  );
}

/** Which sample this is, and the way to the others. */
function Pager({ at, total, onMove }: { at: number; total: number; onMove(next: number): void }) {
  const { t } = useI18n();
  if (total < 2) return null;
  const move = (step: number) => {
    haptic("selection");
    onMove(at + step);
  };
  return (
    <div className="-mr-3 flex items-center">
      <button type="button" className="pmk-sample-step" aria-label={t("market.phone.sample.previous")} disabled={at === 0} onClick={() => move(-1)}>
        <ChevronLeft className="size-[18px]" strokeWidth={2.1} aria-hidden="true" />
      </button>
      <span className="min-w-9 text-center text-[13px] text-muted-foreground tabular-nums" aria-live="polite">
        {t("market.phone.sample.position", { n: fmtNumber(at + 1), total: fmtNumber(total) })}
      </span>
      <button type="button" className="pmk-sample-step" aria-label={t("market.phone.sample.next")} disabled={at === total - 1} onClick={() => move(1)}>
        <ChevronRight className="size-[18px]" strokeWidth={2.1} aria-hidden="true" />
      </button>
    </div>
  );
}

/** A free deck's samples: an invitation, then real cards one at a time. */
export function PhoneSampleCards({ entry, size }: { entry: MarketEntry; size: string }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [at, setAt] = useState(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const start = async () => {
    haptic("medium");
    setStatus("loading");
    try {
      const found = await loadSamples(entry);
      if (!live.current) return;
      setSamples(found);
      setStatus(found.length ? "ready" : "error");
    } catch {
      if (live.current) setStatus("error");
    }
  };

  return (
    <section className="mx-4 border-b border-[var(--pmk-rule)] py-5" data-phone-samples={status}>
      <SectionHead title={t("market.phone.sample.title")}>
        {status === "ready" && <Pager at={at} total={samples.length} onMove={setAt} />}
      </SectionHead>
      {status === "ready" ? (
        <SampleCard key={at} sample={samples[at]} id={`${entry.id}:${at}`} />
      ) : (
        <div className="pmk-sample-invite" role={status === "error" ? "alert" : undefined}>
          <span className="pmk-sample-invite-icon" aria-hidden="true">
            {status === "error" ? <WifiOff /> : <Layers />}
          </span>
          <p>
            <b>{t(status === "error" ? "market.phone.sample.failed" : "market.phone.sample.lead")}</b>
            <span>{status === "error" ? t("market.phone.sample.failedHint") : t("market.phone.sample.hint", { size: size.replace(" ", "\u00a0") })}</span>
          </p>
          <button type="button" className="pmk-pill-surface pmk-compact-pill" disabled={status === "loading"} onClick={() => void start()} data-try-samples>
            {status === "loading" ? <Loader2 className="size-4 animate-spin" aria-label={t("market.publish.loading")} /> : t(status === "error" ? "market.action.retry" : "market.action.tryIt")}
          </button>
        </div>
      )}
    </section>
  );
}

function SampleCard({ sample, id }: { sample: Sample; id: string }) {
  const { t } = useI18n();
  const { def, html, fields } = sample;
  const [data, setData] = useState<Shown | null>(null);
  const [failed, setFailed] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [tested, setTested] = useState<CardResult | null>(null);
  const frame = useRef<CardFrameHandle>(null);
  const checks = def.grader.kind === "script" || def.grader.kind === "hybrid";

  useEffect(() => {
    let live = true;
    api.previewType(def, fields, { seed: 1, face: def.faces?.[0] ?? "main" }).then(
      (r) => {
        if (!live) return;
        if (r.view) setData({ view: r.view, key: r.key ?? {}, seed: r.seed ?? 1 });
        else setFailed(true);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [def, fields]);

  const check = useCallback(
    async (answer: unknown) => {
      if (!data || !checks) return;
      try {
        const { grade } = await api.previewType(def, fields, { seed: data.seed, face: def.faces?.[0] ?? "main", answer });
        if (!grade) return;
        haptic(grade.verdict === "correct" ? "success" : "warning");
        setTested({ grade, key: data.key, answer } as CardResult);
      } catch (e) {
        toast.error(t("market.phone.sample.checkFailed"), { description: (e as Error).message });
      }
    },
    [data, checks, def, fields, t],
  );

  const result =
    tested ??
    (revealed && data
      ? ({ grade: { score: null, verdict: "ungraded", suggested: null, grader: { kind: "preview" } }, key: data.key, answer: null, preview: true } as unknown as CardResult)
      : null);

  return (
    <div className="flex flex-col gap-3">
      <div className="pmk-sample-stage">
        {failed ? (
          <p className="py-10 text-center text-[14px] text-muted-foreground">{t("market.phone.sample.cardFailed")}</p>
        ) : data ? (
          <CardFrame
            ref={frame}
            html={html}
            frameKey={`${id}:${result ? "result" : "answer"}`}
            view={data.view}
            mode={result ? "result" : "answer"}
            result={result}
            answer={tested?.answer}
            autoFocus={false}
            minHeight={180}
            onSubmit={(answer) => void check(answer)}
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="m-shimmer h-[220px] rounded-[10px]" />
        )}
      </div>
      {!failed && (
        <div className="flex gap-2.5">
          <button
            type="button"
            className="pmk-sample-button pmk-pill-surface"
            disabled={!data}
            onClick={() => {
              haptic("light");
              setRevealed(!result);
              setTested(null);
            }}
          >
            {t(result ? "study.preview.hideAnswer" : "study.showAnswer")}
          </button>
          {checks && !result && (
            <button type="button" className="pmk-sample-button pmk-pill-primary" disabled={!data} onClick={() => frame.current?.collect()}>
              {t("study.preview.checkAnswer")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const plain = (v: unknown) =>
  String(v ?? "")
    .replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

/** A paid deck's samples: its listing carries a few cards as plain fields. Tap one to turn it over. */
export function PhonePaidSampleCards({ preview }: { preview: { fields?: Record<string, unknown> }[] }) {
  const { t } = useI18n();
  const cards = preview
    .map((p) => Object.values(p.fields ?? {}).filter((v) => typeof v === "string" || typeof v === "number").map(plain).filter(Boolean))
    .filter((sides) => sides.length > 0);
  if (!cards.length) return null;
  return (
    <section className="pmk-rail-section py-5" data-phone-samples="ready">
      <div className="px-4">
        <SectionHead title={t("market.phone.sample.title")} />
      </div>
      <div className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {cards.map(([front, back], i) => (
          <FlipCard key={i} front={front} back={back} single={cards.length === 1} />
        ))}
      </div>
    </section>
  );
}

function FlipCard({ front, back, single }: { front: string; back?: string; single: boolean }) {
  const { t } = useI18n();
  const [turned, setTurned] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={back ? turned : undefined}
      disabled={!back}
      onClick={() => {
        haptic("light");
        setTurned(!turned);
      }}
      className={cn("pmk-flip", single && "is-single")}
    >
      <span className="pmk-flip-inner" data-turned={turned ? "" : undefined}>
        <span className="pmk-flip-side" aria-hidden={turned}>
          <b>{front}</b>
          {back && <small>{t("market.phone.sample.tapToTurn")}</small>}
        </span>
        {back && (
          <span className="pmk-flip-side" data-side="back" aria-hidden={!turned}>
            <small>{front}</small>
            <b>{back}</b>
          </span>
        )}
      </span>
    </button>
  );
}
