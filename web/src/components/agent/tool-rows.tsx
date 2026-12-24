import { memo, useMemo, useState } from "react";
import { Ban, Check, ChevronDown, ChevronRight, Circle, CircleDot, Loader2, Minus, X } from "lucide-react";
import { SmoothFold } from "@/components/agent-controls";
import { SmoothFold as UiSmoothFold } from "@/components/ui/smooth-fold";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { FileDiff, PlanEntry, ToolItem } from "@/lib/agent";
import { diffCounts, lineDiff, planProgress, toolLabel, toolVerb, type DiffLine } from "./helpers";

const EMPTY_DIFFS: FileDiff[] = [];

export function RowShell({ icon, children, trailing, onClick, expanded }: { icon?: React.ReactNode; children: React.ReactNode; trailing?: React.ReactNode; onClick?(): void; expanded?: boolean }) {
  const inner = (
    <>
      {icon && <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>}
      <span className="flex min-w-0 flex-1 items-center gap-1.5">{children}</span>
      {trailing}
    </>
  );
  const cls = "-ml-1.5 flex h-7 w-[calc(100%+0.375rem)] min-w-0 items-center gap-2 rounded-[10px] px-1.5 text-left text-[13px] text-muted-foreground";
  return onClick ? (
    <button type="button" onClick={onClick} aria-expanded={expanded} className={cn(cls, "transition-colors hover:bg-accent/60 hover:text-foreground")}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export const Chevron = ({ open }: { open: boolean }) => <ChevronRight className={cn("size-3.5 shrink-0 transition-transform duration-200 ease-[var(--et-liquid-spring)]", open && "rotate-90")} />;

export const ToolGroup = memo(
  function ToolGroup({ tools, live }: { tools: ToolItem[]; live: boolean }) {
    const { t, fmtNumber } = useI18n();
    const [open, setOpen] = useState(false);
    const current = tools.find((t) => t.status === "running");
    if (current && live) {
      return (
        <RowShell icon={<Loader2 className="size-3.5 animate-spin" />}>
          <span className="shrink-0">{toolVerb(current, true)}</span>
          <code className="min-w-0 truncate font-mono text-xs text-foreground/75">{toolLabel(current)}</code>
          <span className="shrink-0">…</span>
        </RowShell>
      );
    }
    if (tools.length === 1) return <ToolRow item={tools[0]} />;
    const failed = tools.filter((t) => t.status === "error").length;
    const denied = tools.filter((t) => t.status === "denied").length;
    return (
      <div className="achat-thought-row">
        <button type="button" data-agent-steps aria-expanded={open} onClick={() => setOpen((o) => !o)} className="achat-thought-toggle outline-ring focus-visible:outline-2">
          <span>
            {t("agent.tools.steps", { count: tools.length, n: fmtNumber(tools.length) })}
            {failed ? <span className="text-destructive"> · {t("agent.tools.failed", { count: failed, n: fmtNumber(failed) })}</span> : null}
            {denied ? ` · ${t("agent.tools.notRun", { count: denied, n: fmtNumber(denied) })}` : null}
          </span>
          <ChevronRight className={cn("size-3 transition-transform duration-200 ease-[var(--et-liquid-spring)]", open && "rotate-90")} />
        </button>
        <SmoothFold open={open}>
          {() => (
            <div className="mt-0.5 ml-[0.45rem] flex flex-col border-l pl-2.5">
              {tools.map((tool) => (
                <ToolRow key={tool.id} item={tool} />
              ))}
            </div>
          )}
        </SmoothFold>
      </div>
    );
  },
  (prev, next) => prev.live === next.live && prev.tools.length === next.tools.length && prev.tools.every((t, i) => t === next.tools[i]),
);

export const ToolRow = memo(function ToolRow({ item }: { item: ToolItem }) {
  useI18n();
  const [open, setOpen] = useState(false);
  const Icon = item.status === "running" ? Loader2 : item.status === "denied" ? Ban : item.status === "error" ? X : Check;
  const icon = <Icon className={cn("size-3.5", item.status === "running" && "animate-spin", item.status === "error" && "text-destructive")} />;
  const body = (
    <>
      <span className="shrink-0">{toolVerb(item)}</span>
      <code className="min-w-0 truncate font-mono text-xs text-foreground/75">{toolLabel(item)}</code>
    </>
  );
  const diffs = item.diffs ?? EMPTY_DIFFS;
  const diffEntries = useMemo(() => diffs.map((d) => ({ diff: d, lines: lineDiff(d.oldText, d.newText, 3, d.startLine ?? 1) })), [diffs]);
  const extraOutput = useMemo(() => {
    if (!item.output) return "";
    if (!diffs.length) return item.output;
    const placeholders = new Set(diffs.map((d) => `${d.path} changed`));
    return item.output.split("\n").filter((l) => !placeholders.has(l)).join("\n").trim();
  }, [item.output, diffs]);
  if (!item.output && !diffs.length) return <RowShell icon={icon}>{body}</RowShell>;
  return (
    <div>
      <RowShell icon={icon} onClick={() => setOpen((o) => !o)} expanded={open} trailing={<>{diffEntries.length > 0 && <DiffCount entries={diffEntries} />}<Chevron open={open} /></>}>
        {body}
      </RowShell>
      <SmoothFold open={open}>
        {() =>
          diffEntries.length ? (
            <div className="mt-1 mb-1 flex flex-col gap-1.5">
              {diffEntries.map(({ diff, lines }, i) => (
                <DiffView key={`${diff.path}.${i}`} diff={diff} lines={lines} />
              ))}
              {extraOutput && (
                <pre className="max-h-64 overflow-auto rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 font-mono text-[11.5px] whitespace-pre-wrap">{extraOutput}</pre>
              )}
            </div>
          ) : (
            <pre className="mt-1 mb-1 max-h-64 overflow-auto rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 font-mono text-[11.5px] whitespace-pre-wrap">{item.output}</pre>
          )
        }
      </SmoothFold>
    </div>
  );
});

/** "+12 −3" for the files a step changed. */
function DiffCount({ entries }: { entries: { diff: FileDiff; lines: DiffLine[] }[] }) {
  const { added, removed } = useMemo(
    () =>
      entries.reduce(
        (n, { lines }) => {
          const c = diffCounts(lines);
          return { added: n.added + c.added, removed: n.removed + c.removed };
        },
        { added: 0, removed: 0 },
      ),
    [entries],
  );
  return (
    <span className="shrink-0 font-mono text-[11px] tabular-nums" data-agent-diff-count>
      <span className="text-[var(--diff-add,oklch(0.6_0.15_150))]">+{added}</span> <span className="text-destructive">−{removed}</span>
    </span>
  );
}

/** One changed file: its path, then the changed lines with a little context, as a unified diff. */
export function DiffView({ diff, lines: precomputed }: { diff: FileDiff; lines?: DiffLine[] }) {
  const { t, fmtNumber } = useI18n();
  const lines = useMemo(() => precomputed ?? lineDiff(diff.oldText, diff.newText, 3, diff.startLine ?? 1), [precomputed, diff.oldText, diff.newText, diff.startLine]);
  const slash = Math.max(diff.path.lastIndexOf("/"), diff.path.lastIndexOf("\\"));
  const counts = diffCounts(lines);
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--et-tile-border)]" data-agent-diff={diff.path}>
      <div className="flex min-w-0 items-center gap-2 border-b border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-2.5 py-1 text-[12px]" title={diff.path}>
        <span className="min-w-0 flex-1 truncate">
          {slash >= 0 && <span className="text-muted-foreground">{diff.path.slice(0, slash + 1)}</span>}
          <span className="font-medium text-foreground">{diff.path.slice(slash + 1)}</span>
        </span>
        {diff.oldText === null && <span className="shrink-0 text-[11px] text-muted-foreground">{t("agent.diff.newFile")}</span>}
        <span className="shrink-0 font-mono text-[11px] tabular-nums">
          <span className="text-[var(--diff-add,oklch(0.6_0.15_150))]">+{counts.added}</span> <span className="text-destructive">−{counts.removed}</span>
        </span>
      </div>
      <div className="max-h-80 overflow-auto font-mono text-[11.5px] leading-[1.5]">
        {lines.length === 0 ? (
          <div className="px-2.5 py-1.5 text-muted-foreground">{t("agent.diff.noChanges")}</div>
        ) : (
          lines.map((l, i) =>
            l.kind === "gap" ? (
              <div key={i} className="bg-muted/60 px-2.5 py-0.5 text-[11px] text-muted-foreground select-none">
                {t("agent.diff.unchanged", { count: Number(l.text), n: fmtNumber(Number(l.text)) })}
              </div>
            ) : (
              <div
                key={i}
                data-diff-line={l.kind}
                className={cn(
                  "flex min-w-max whitespace-pre",
                  l.kind === "add" && "bg-[color-mix(in_oklab,var(--background),oklch(0.65_0.17_150)_16%)]",
                  l.kind === "del" && "bg-[color-mix(in_oklab,var(--background),var(--destructive)_14%)]",
                )}
              >
                <span className="w-10 shrink-0 pr-1.5 text-right text-muted-foreground/70 select-none">{l.kind === "add" ? l.b : l.a}</span>
                <span className="w-4 shrink-0 text-center text-muted-foreground select-none">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
                <span className="pr-3">{l.text || " "}</span>
              </div>
            ),
          )
        )}
        {diff.cut && <div className="px-2.5 py-1 text-[11px] text-muted-foreground">{t("agent.diff.cut")}</div>}
      </div>
    </div>
  );
}

function PlanProgressRing({
  done,
  failed,
  total,
  running,
  spin = false,
  allDone,
}: {
  done: number;
  failed: number;
  total: number;
  running: boolean;
  spin?: boolean;
  allDone: boolean;
}) {
  const r = 6;
  const c = 2 * Math.PI * r;
  const doneFrac = total > 0 ? Math.min(1, done / total) : 0;
  const failFrac = total > 0 ? Math.min(1 - doneFrac, failed / total) : 0;
  const doneLen = doneFrac * c;
  const failLen = failFrac * c;
  const showSpinnerArc = running && spin && done === 0 && failed === 0;

  return (
    <span className="achat-plan-ring" aria-hidden>
      <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0", showSpinnerArc && "achat-ring-spin")}>
        <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth="1.5" className="opacity-22" />
        {showSpinnerArc ? (
          <circle
            cx="8"
            cy="8"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray={`${(c * 0.28).toFixed(2)} ${c.toFixed(2)}`}
            className="text-foreground/85"
          />
        ) : (
          <>
            {doneLen > 0 && (
              <circle
                cx="8"
                cy="8"
                r={r}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeDasharray={`${doneLen.toFixed(2)} ${c.toFixed(2)}`}
                transform="rotate(-90 8 8)"
                className="text-foreground/85 transition-[stroke-dasharray] duration-300"
              />
            )}
            {failLen > 0 && (
              <circle
                cx="8"
                cy="8"
                r={r}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeDasharray={`${failLen.toFixed(2)} ${c.toFixed(2)}`}
                strokeDashoffset={(-doneLen).toFixed(2)}
                transform="rotate(-90 8 8)"
                className="text-destructive transition-[stroke-dasharray,stroke-dashoffset] duration-300"
              />
            )}
          </>
        )}
        {running && !showSpinnerArc && <circle cx="8" cy="8" r="2.1" fill="currentColor" className="animate-pulse text-foreground/80" />}
        {!running && !allDone && done === 0 && failed === 0 && <circle cx="8" cy="8" r="1.8" fill="currentColor" className="opacity-40" />}
        {allDone && failed === 0 && !running && (
          <path d="M5.4 8.2 7.2 10l3.5-3.8" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" className="text-foreground/85" />
        )}
        {!running && failed > 0 && allDone && (
          <path d="M6 6l4 4M10 6l-4 4" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" className="text-destructive" />
        )}
      </svg>
    </span>
  );
}

function PlanStep({ e, live }: { e: PlanEntry; live?: boolean }) {
  const isActive = e.status === "in_progress";
  const Icon =
    e.status === "completed"
      ? Check
      : isActive
        ? live
          ? Loader2
          : CircleDot
        : e.status === "skipped"
          ? Minus
          : e.status === "failed"
            ? X
            : Circle;
  const iconClass =
    e.status === "completed"
      ? "text-muted-foreground/80"
      : isActive
        ? "text-foreground/90"
        : e.status === "skipped"
          ? "text-muted-foreground/65"
          : e.status === "failed"
            ? "text-destructive"
            : "text-muted-foreground/40";
  const textClass =
    e.status === "completed"
      ? "text-muted-foreground"
      : isActive
        ? "font-medium text-foreground"
        : e.status === "skipped"
          ? "text-muted-foreground/75"
          : e.status === "failed"
            ? "text-destructive"
            : "text-foreground/85";
  return (
    <li className={cn("achat-plan-step", isActive && live && "is-active")} data-plan-step={e.status}>
      <span className="mt-[2px] grid size-4 shrink-0 place-items-center" aria-hidden>
        <Icon
          className={cn("size-3.5", iconClass, isActive && live && "animate-spin")}
          strokeWidth={e.status === "completed" ? 2.2 : e.status === "pending" ? 1.6 : 1.9}
        />
      </span>
      <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", textClass)}>{e.content}</span>
    </li>
  );
}

function PlanMetaCounts({ done, skipped, failed, total }: { done: number; skipped: number; failed: number; total: number }) {
  const { t, fmtNumber } = useI18n();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium tabular-nums text-muted-foreground">
      <span>{t("agent.plan.progress", { done: fmtNumber(done), total: fmtNumber(total) })}</span>
      {failed > 0 && <span className="text-destructive">· {t("agent.tools.failed", { count: failed, n: fmtNumber(failed) })}</span>}
      {skipped > 0 && <span>· {fmtNumber(skipped)} {t("agent.question.skipped").toLowerCase()}</span>}
    </span>
  );
}

/** A reply's plan, done: every step with how it ended. */
export function PlanCard({ entries }: { entries: PlanEntry[] }) {
  const { t } = useI18n();
  const { done, skipped, failed, total } = planProgress(entries);
  const allDone = total > 0 && done + skipped + failed >= total;
  return (
    <div className="agent-rise achat-plan-card" data-agent-plan>
      <div className="achat-plan-head is-static">
        <PlanProgressRing done={done} failed={failed} total={total} running={false} allDone={allDone} />
        <span className="shrink-0 text-[13px] font-medium tracking-[-0.01em] text-foreground">{t("agent.plan.title")}</span>
        <span className="min-w-0 flex-1" />
        <PlanMetaCounts done={done} skipped={skipped} failed={failed} total={total} />
      </div>
      <ol className="achat-plan-list">
        {entries.map((e, i) => (
          <PlanStep key={i} e={e} />
        ))}
      </ol>
    </div>
  );
}

/** The plan of the reply being written, pinned over the message box: how far it got and the step it's on; opens to the whole list. */
export function PlanBar({ entries }: { entries: PlanEntry[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { done, skipped, failed, total, current, next } = planProgress(entries);
  const allDone = total > 0 && done + skipped + failed >= total;
  const activeStep = current ?? next;
  return (
    <div data-agent-plan-bar className="achat-plan-bar">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="achat-plan-head">
        <PlanProgressRing done={done} failed={failed} total={total} running={Boolean(current)} spin={!open} allDone={allDone} />
        <span className="shrink-0 text-[13px] font-medium tracking-[-0.01em] text-foreground">{t("agent.plan.title")}</span>
        {activeStep && !open ? (
          <>
            <span aria-hidden className="shrink-0 text-muted-foreground/40">·</span>
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", current ? "text-muted-foreground" : "text-muted-foreground/75")}>
              {activeStep.content}
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <PlanMetaCounts done={done} skipped={skipped} failed={failed} total={total} />
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground/65 transition-transform duration-200 ease-[var(--et-liquid-spring)]", open && "rotate-180")} aria-hidden />
      </button>
      <UiSmoothFold open={open} unmountWhenClosed>
        <ol className="achat-plan-list is-bar">
          {entries.map((e, i) => (
            <PlanStep key={i} e={e} live />
          ))}
        </ol>
      </UiSmoothFold>
    </div>
  );
}
