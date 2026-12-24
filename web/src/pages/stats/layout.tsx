import { Fragment, type ReactNode } from "react";
import { ChartColumn, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Renders simple inline tags like `<b>...</b>` from a translated string without HTML injection. */
export function rich(text: string, tags: Record<string, (content: string) => ReactNode> = { b: (c) => <b>{c}</b> }): ReactNode {
  const out: ReactNode[] = [];
  const re = /<([a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const render = tags[m[1]];
    out.push(render ? <Fragment key={k++}>{render(m[2])}</Fragment> : m[0]);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// ------------------------------------------------------------------ layout pieces

export function Section({ q, a, aside, children, className, label, icon }: { q: ReactNode; a?: ReactNode; aside?: ReactNode; children?: ReactNode; className?: string; label?: string; icon?: LucideIcon }) {
  return (
    <section aria-label={label ?? (typeof q === "string" ? q : undefined)} className={cn("@container min-w-0", className)}>
      <Q icon={icon} aside={aside}>{q}</Q>
      {a && <A>{a}</A>}
      {children}
    </section>
  );
}

export function Q({ children, aside, icon: Icon = ChartColumn }: { children: ReactNode; aside?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
      <h2 className="stats-kicker"><Icon size={16} strokeWidth={1.55} aria-hidden />{children}</h2>
      {aside}
    </div>
  );
}

export function A({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("stats-heading stats-a mt-3 mb-6 max-w-[36em] text-pretty", className)}>{children}</p>;
}

export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("stats-foot mt-3 text-[13px] leading-[1.45] text-pretty text-muted-foreground @max-[680px]:leading-normal", className)}>{children}</p>;
}

export function Row2({ children }: { children: ReactNode }) {
  return <div className="stats-pair">{children}</div>;
}

export function Stack({ children }: { children: ReactNode }) {
  return <div className="stats-flow border-t">{children}</div>;
}

/** A two- or three-option switch in a section's corner. */
export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <span className="inline-flex max-w-full flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className="stats-chip">
          {l}
        </button>
      ))}
    </span>
  );
}

export function Kv({ items, className }: { items: { value: ReactNode; label: string; tone?: string }[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-3 gap-3 @max-[680px]:gap-2", className)}>
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 flex-col gap-0.5">
          <b className={cn("stats-heading tabular text-[clamp(20px,6cqw,36px)] leading-tight", it.tone)}>{it.value}</b>
          <span className="text-[13px] text-muted-foreground">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="max-w-prose py-6 text-sm leading-relaxed text-muted-foreground">{children}</div>;
}
