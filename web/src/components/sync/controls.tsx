import { useId } from "react";
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/settings-ui";
import { cn } from "@/lib/utils";
import { desktopApp } from "@/lib/platform";
import { type Flow } from "./flow.ts";

export function withInline(text: string, marker: string, node: ReactNode): ReactNode {
  const i = text.indexOf(marker);
  if (i === -1) return text;
  return <>{text.slice(0, i)}{node}{text.slice(i + marker.length)}</>;
}

const STEP_LABEL_KEYS: Partial<Record<Flow, string>> = { email: "sync.step.email", plan: "sync.step.plan", password: "sync.step.password" };

export function StepBar({ steps, current, passwordLabel }: { steps: Flow[]; current: Flow; passwordLabel: string }) {
  const { t } = useI18n();
  const at = Math.max(0, steps.indexOf(current));
  // One pill per step across the card: green where you are, a softer green for the steps behind you, a visible track ahead.
  return (
    <ol className="-mb-1 flex gap-1.5" aria-label={t("sync.step.ariaLabel")} data-sync-steps={steps.join(",")}>
      {steps.map((s, i) => (
        <li key={s} className="flex min-w-0 flex-1 flex-col gap-2" aria-current={i === at ? "step" : undefined}>
          <span className={cn("h-1.5 rounded-full transition-colors duration-300", i === at ? "bg-highlight" : i < at ? "bg-highlight/40" : "bg-foreground/15")} />
          <span className={cn("truncate text-[12px] font-medium", i === at ? "text-foreground" : i < at ? "text-muted-foreground" : "text-muted-foreground/70")}>
            {s === "password" ? passwordLabel : STEP_LABEL_KEYS[s] ? t(STEP_LABEL_KEYS[s]!) : undefined}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Header row inside a Sync block that wraps cleanly based on the card's own width (including split-pane tablet), never crushing text beside a wide button. */
export function SyncRow({
  title,
  description,
  aside,
  minWidth = "13rem",
}: {
  title?: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  minWidth?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="flex-1" style={{ minWidth: `min(100%, ${minWidth})` }}>
        {title && <div data-settings-title className="text-[14.5px] font-semibold text-foreground">{title}</div>}
        {description && <div className="mt-[3px] text-[13px] leading-[1.45] text-pretty text-muted-foreground">{description}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}

export function StepTitle({ title, lead }: { title: ReactNode; lead?: ReactNode }) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {lead && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{lead}</p>}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 break-words text-destructive">{children}</div>
    </div>
  );
}

export function TextInput({ label, hint, error, value, onChange, type = "text", placeholder, autoComplete, inputMode, mono, action }: {
  label: string;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange(v: string): void;
  type?: "text" | "email" | "password";
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric";
  mono?: boolean;
  /** Beside the field, like a Choose… button. */
  action?: ReactNode;
}) {
  const id = useId();
  const input = (
    <Input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      autoComplete={autoComplete}
      inputMode={inputMode}
      autoCapitalize="none"
      spellCheck={false}
      aria-invalid={!!error}
      className={cn("phone:h-10 h-9", mono && "font-mono text-[13px] md:text-[13px]", action && "min-w-0 flex-1")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      {action ? (
        <div className="flex gap-2">
          {input}
          {action}
        </div>
      ) : (
        input
      )}
    </Field>
  );
}

/** The system's folder picker, in the desktop app only. */
export function ChooseFolder({ onPick, className }: { onPick(folder: string): void; className?: string }) {
  const { t } = useI18n();
  const app = desktopApp();
  if (!app) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className={cn("phone:h-10 shrink-0 h-9", className)}
      onClick={async () => {
        const folder = await app.pickFolder();
        if (folder) onPick(folder);
      }}
    >
      {t("sync.action.chooseFolder")}
    </Button>
  );
}
