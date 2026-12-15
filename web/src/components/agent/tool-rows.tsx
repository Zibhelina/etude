import { memo, useMemo, useState } from "react";
import { Ban, Check, ChevronDown, ChevronRight, Circle, CircleDot, ListChecks, Loader2, X } from "lucide-react";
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

function PlanStep({ e, live }: { e: PlanEntry; live?: boolean }) {
  const Icon = e.status === "completed" ? Check : e.status === "in_progress" ? (live ? Loader2 : CircleDot) : Circle;
  return (
    <li className="flex items-start gap-2" data-plan-step={e.status}>
      <Icon className={cn("mt-[3px] size-3.5 shrink-0", e.status === "completed" ? "text-muted-foreground" : e.status === "in_progress" ? "text-primary" : "text-muted-foreground/60", e.status === "in_progress" && live && "animate-spin")} />
      <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", e.status === "completed" ? "text-muted-foreground line-through decoration-muted-foreground/40" : e.status === "in_progress" ? "font-medium text-foreground" : "text-foreground/85")}>{e.content}</span>
    </li>
  );
}

/** A reply's plan, done: every step with how it ended. */
export function PlanCard({ entries }: { entries: PlanEntry[] }) {
  const { t, fmtNumber } = useI18n();
  const { done, total } = planProgress(entries);
  return (
    <div className="agent-rise rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 text-[13px]" data-agent-plan>
      <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <ListChecks className="size-3.5" />
        <span>{t("agent.plan.title")}</span>
        <span className="tabular-nums">· {t("agent.plan.progress", { done: fmtNumber(done), total: fmtNumber(total) })}</span>
      </div>
      <ol className="flex flex-col gap-1">
        {entries.map((e, i) => (
          <PlanStep key={i} e={e} />
        ))}
      </ol>
    </div>
  );
}

/** The plan of the reply being written, pinned over the message box: how far it got and the step it's on; opens to the whole list. */
export function PlanBar({ entries }: { entries: PlanEntry[] }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const { done, total, current } = planProgress(entries);
  return (
    <div data-agent-plan-bar className="mb-2 overflow-hidden rounded-2xl border border-border/80 bg-card/85 text-[12.5px] text-muted-foreground shadow-xs backdrop-blur-sm">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-accent/50">
        <ListChecks className="size-3.5 shrink-0 text-primary" aria-hidden />
        <span className="shrink-0 font-medium text-foreground/90">{t("agent.plan.title")}</span>
        <span className="shrink-0 tabular-nums">{t("agent.plan.progress", { done: fmtNumber(done), total: fmtNumber(total) })}</span>
        {current && !open ? (
          <>
            <span aria-hidden className="opacity-45">·</span>
            <span className="min-w-0 flex-1 truncate text-foreground/80">{current.content}</span>
          </>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <ChevronDown className={cn("size-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div className="h-0.5 bg-border/50">
        <div className="h-full bg-primary/70 transition-[width] duration-300" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
      <UiSmoothFold open={open} unmountWhenClosed>
        <ol className="flex max-h-56 flex-col gap-1 overflow-auto px-3 py-2 text-[12.5px]">
          {entries.map((e, i) => (
            <PlanStep key={i} e={e} live />
          ))}
        </ol>
      </UiSmoothFold>
    </div>
  );
}
