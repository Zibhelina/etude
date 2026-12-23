// Small layout pieces shared by the settings sections.
import { Fragment, createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Field as Input, Panel } from "@/components/ui/workspace";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Switch } from "@/components/ui/switch";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/** Renders simple inline tags like `<b>...</b>` or `<code>...</code>` from a translated string without HTML injection. */
export function rich(
  text: string,
  tags: Record<string, (content: string) => ReactNode> = { b: (c) => <b>{c}</b> },
): ReactNode {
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

const VALIDATION_KEYS: Record<string, string> = {
  "Enter a full http(s) URL": "settings.validation.url",
  "Enter the model name your endpoint serves": "settings.validation.endpointModel",
  "Letters, digits and underscores only": "settings.validation.envName",
  "Between 0 and 2": "settings.validation.temperature",
  "Between 0 and 1": "settings.validation.temperatureAnthropic",
  "Between 1 and 600 seconds": "settings.validation.timeout",
  "Pick a model your ChatGPT plan offers": "settings.validation.chatgptModel",
  "Enter a model id": "settings.validation.decisionModel",
  "Enter the program to run": "settings.validation.agentCommand",
  "Give it a name": "settings.validation.nameRequired",
  "Say which language feedback should use": "settings.validation.feedbackLanguage",
  "A whole hour from 0 to 23": "settings.validation.dayStartHour",
  "Whole minutes from 0 to 1440": "settings.validation.learnAheadMinutes",
  "A whole number, 0 or more": "settings.validation.nonNegativeInt",
  "Between 51% and 99%": "settings.validation.desiredRetention",
};

/** Maps validation errors returned by pure settings-model.ts to localized strings. */
export function translateSettingsError(message: string | undefined, t: TranslateFn): string | undefined {
  if (!message) return undefined;
  const key = VALIDATION_KEYS[message];
  return key ? t(key) : message;
}

/** The page section (Account & Sync, Data, ...) a settings Section renders inside. A Section with the page
 *  section's own id is its main part and shows no label; the others get a small group label above their card. */
export const SettingsPageContext = createContext<string | null>(null);

/** Opens a Disclosure by id, e.g. when search lands on a field inside it. */
export const REVEAL_EVENT = "etude:settings-reveal";

/** `landmark` lets search land on the label when no row below repeats it. */
export function GroupLabel({ children, aside, landmark }: { children: React.ReactNode; aside?: React.ReactNode; landmark?: boolean }) {
  return (
    <div className="settings-label mb-2 flex min-h-4 items-center justify-between gap-3 px-1">
      <h3 data-settings-title={landmark ? "" : undefined} className="text-[11px] font-semibold uppercase tracking-[0.065em] text-muted-foreground">{children}</h3>
      {aside}
    </div>
  );
}

/** The rounded panel rows sit in. */
export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <Panel grouped className={cn("settings-card", className)}>{children}</Panel>;
}

/** A small line under a card, for context that doesn't need a row of its own. */
export function Note({ children }: { children: React.ReactNode }) {
  return <div data-settings-note className="mt-2.5 px-1 text-[13px] leading-relaxed text-pretty text-muted-foreground">{children}</div>;
}

export function Section({ id, title, description, children, className, bare }: { id?: string; title: string; description?: React.ReactNode; children: React.ReactNode; className?: string; bare?: boolean }) {
  const page = useContext(SettingsPageContext);
  const main = !page || page === id;
  return (
    <section id={id} data-settings-section={id} aria-label={title} className={cn("scroll-mt-24", className)}>
      {!main && <GroupLabel>{title}</GroupLabel>}
      {bare ? children : <Card>{children}</Card>}
      {description && <Note>{description}</Note>}
    </section>
  );
}

/** A labelled card inside a section that has several. */
export function Group({ title, children, note, aside, landmark }: { title?: string; children: React.ReactNode; note?: React.ReactNode; aside?: React.ReactNode; landmark?: boolean }) {
  return (
    <div>
      {title && <GroupLabel aside={aside} landmark={landmark}>{title}</GroupLabel>}
      <Card>{children}</Card>
      {note && <Note>{note}</Note>}
    </div>
  );
}

/** Rows still loading, shaped like the card that replaces them. */
export function RowsSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" data-settings-skeleton className={cn("et-sk-plate overflow-hidden", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-14 items-center justify-between gap-5 border-t border-[var(--et-hairline)] px-[18px] py-[15px] first:border-t-0">
          <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
            <span className="et-shimmer block h-[13px] rounded-full" style={{ width: `${[34, 27, 38][i % 3]}%` }} />
            <span className="et-shimmer block h-[10px] rounded-full" style={{ width: `${[62, 54, 68][i % 3]}%` }} />
          </div>
          <span className={cn("et-shimmer block shrink-0 rounded-full", i % 3 ? "h-6 w-[42px]" : "h-8 w-[104px]")} />
        </div>
      ))}
    </div>
  );
}

/** Rarely needed settings, folded under one line. */
export function Disclosure({ id, title, open: forced, defaultOpen, children }: { id: string; title: string; open?: boolean; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  useEffect(() => {
    const h = (e: Event) => (e as CustomEvent<string>).detail === id && setOpen(true);
    window.addEventListener(REVEAL_EVENT, h);
    return () => window.removeEventListener(REVEAL_EVENT, h);
  }, [id]);
  const shown = open || !!forced;
  return (
    <div data-disclosure={id}>
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setOpen(!shown)}
        className="-ml-1.5 inline-flex phone:h-10 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground h-8"
      >
        <ChevronRight className={cn("size-4 transition-transform duration-200", shown && "rotate-90")} />
        {title}
      </button>
      <SmoothFold open={shown} unmountWhenClosed>
        <div className="flex flex-col gap-7 pt-2">{children}</div>
      </SmoothFold>
    </div>
  );
}

/** One row inside a section card, separated from its neighbours by an inset hairline.
 *  A switch in `aside` stays beside the title; a wider control (stackAside) drops below it on phones. */
export function Block({ title, description, aside, stackAside, children, className }: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  /** true: on any narrow window. "phone": only on phones. */
  stackAside?: boolean | "phone";
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-settings-row className={cn("settings-block relative flex flex-col gap-4 px-[18px] py-3 first:rounded-t-[16px] last:rounded-b-[16px]", className)}>
      {(title || description || aside) && (
        <div className={cn("flex gap-x-4 gap-y-3", stackAside === "phone" ? "items-center phone:flex-col phone:items-stretch" : stackAside ? "flex-col sm:flex-row sm:items-center" : "items-center")}>
          <div className="min-w-0 flex-1">
            {title && <div data-settings-title className="text-[14px] leading-[1.35] font-[540] text-foreground">{title}</div>}
            {description && <div className="mt-0.5 text-[12.5px] leading-[1.4] text-pretty text-muted-foreground">{description}</div>}
          </div>
          {aside && <div className="shrink-0">{aside}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

/** A phone row that opens or does something: icon and label on the left, a value and a chevron on the right. Rows and
 *  Blocks can sit in one Card; the hairline starts at the label. Pass `href` for a link, `expanded` for a fold. */
export function PhoneRow({ title, hint, value, icon, onClick, href, download, external, expanded, busy, disabled, tone, chevron = true, label, data }: {
  title: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  onClick?(e: React.MouseEvent<HTMLElement>): void;
  href?: string;
  download?: string;
  external?: boolean;
  expanded?: boolean;
  busy?: boolean;
  disabled?: boolean;
  tone?: "destructive";
  chevron?: boolean;
  label?: string;
  data?: Record<`data-${string}`, string>;
}) {
  const inner = (
    <>
      {icon && <span className="phone-settings-row-icon">{icon}</span>}
      <span className="phone-settings-row-copy">
        <span data-settings-title className="phone-settings-row-title">{title}</span>
        {hint && <span className="phone-settings-row-hint">{hint}</span>}
      </span>
      {value && <span className="phone-settings-row-value">{value}</span>}
      {busy ? (
        <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
      ) : chevron ? (
        <ChevronRight className="phone-settings-row-chevron" aria-hidden="true" />
      ) : null}
    </>
  );
  const shared = {
    ...data,
    "data-settings-row": "",
    "data-icon": icon ? "" : undefined,
    "data-tone": tone,
    "aria-label": label,
    className: "phone-settings-row",
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      haptic("light");
      onClick?.(e);
    },
  };
  if (href) {
    return (
      <a {...shared} href={href} download={download} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
        {inner}
      </a>
    );
  }
  return (
    <button type="button" {...shared} aria-expanded={expanded} disabled={disabled || busy}>
      {inner}
    </button>
  );
}

/** A quick choice (a model, a server): bordered on desktop, a borderless matte pill on phones. */
export const choiceChip = (active: boolean) =>
  cn(
    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors phone:min-h-9 phone:border-transparent phone:px-3.5 phone:text-[13px]",
    active
      ? "border-foreground/50 bg-foreground/10 text-foreground phone:bg-primary phone:text-primary-foreground"
      : "border-border/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground phone:bg-[var(--phone-wash)]",
  );

export function Field({ label, hint, error, children, className, htmlFor, hideLabel }: { label: string; hint?: React.ReactNode; error?: string; children: React.ReactNode; className?: string; htmlFor?: string; hideLabel?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className={cn("text-xs font-medium text-muted-foreground", hideLabel && "sr-only")}>{label}</label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground/80">{hint}</p> : null}
    </div>
  );
}

export function TextField({ label, hint, error, value, onChange, placeholder, mono, className, list }: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  mono?: boolean;
  className?: string;
  list?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id}>
      <Input
        id={id}
        value={value}
        list={list}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={!!error}
        className={cn(mono && "font-mono")}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

/** A number input that lets the text be briefly invalid while typing; reports NaN for unparsable text. */
export function NumberField({ label, hint, error, value, onChange, suffix, step, className, min, max, hideLabel }: {
  label: string;
  hideLabel?: boolean;
  hint?: React.ReactNode;
  error?: string;
  value: number | undefined;
  onChange(v: number): void;
  suffix?: string;
  step?: number;
  min?: number;
  max?: number;
  className?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value == null || Number.isNaN(value) ? "" : String(value));
  useEffect(() => {
    if (value != null && !Number.isNaN(value) && Number(text) !== value) setText(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id} hideLabel={hideLabel}>
      <div className={cn("relative", !hideLabel && "sm:max-w-48")}>
        <Input
          id={id}
          inputMode="decimal"
          value={text}
          step={step}
          min={min}
          max={max}
          aria-invalid={!!error}
          className="tabular"
          style={suffix ? { paddingRight: "3.5rem" } : undefined}
          onChange={(e) => {
            setText(e.target.value);
            const t = e.target.value.trim();
            onChange(t === "" ? NaN : Number(t));
          }}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </Field>
  );
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      toast.error(t("settings.common.copyFailed"), { description: t("settings.common.copyBlocked") });
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <button
        onClick={copy}
        className="group flex min-h-10 w-full items-center gap-3 rounded-[12px] phone:rounded-[var(--et-r-control)] bg-[var(--et-input-bg)] px-3.5 py-2.5 text-left font-mono text-[13px] text-foreground/85 transition-colors hover:bg-[var(--et-tile-elevated)]"
        title={t("settings.common.copy")}
      >
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {value.split("/").map((part, i) => (
            <span key={i}>
              {i > 0 && "/"}
              {i > 0 && <wbr />}
              {part}
            </span>
          ))}
        </span>
        {copied ? <Check className="size-4 shrink-0 text-success" /> : <Copy className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />}
      </button>
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-[var(--border)] bg-background px-[7px] font-sans text-[11.5px] leading-none font-[570] text-foreground shadow-[0_1px_0_var(--border)]">{children}</kbd>;
}

/** The shared switch with a hit area big enough for a finger. */
export function BigSwitch(props: React.ComponentProps<typeof Switch>) {
  return <Switch {...props} className={cn("relative after:absolute after:-inset-3 after:content-['']", props.className)} />;
}
