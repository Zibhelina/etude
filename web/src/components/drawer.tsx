import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { appPath } from "@/lib/router";
import { isEtudexPath, isNotesPath } from "@/lib/workbench-nav";

export function DrawerHeader({ title, label, icon, onToggle, children }: {
  title: string; label: string; icon: ReactNode; onToggle(): void; children: ReactNode;
}) {
  return (
    <div className="drawer-head">
      <h2 className="min-w-0 flex-1 truncate">{title}</h2>
      <button type="button" className="drawer-icon" aria-label={label} title={label} onClick={onToggle}>{icon}</button>
      {children}
    </div>
  );
}

export function DrawerSearch({ value, onChange, label, room, onEnter }: {
  value: string; onChange(value: string): void; label: string; room: "notes" | "agents"; onEnter?(): void;
}) {
  const { t } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focusSearch = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))) return;
      const drawer = field.current?.closest(".sb-dock-slot, .sb-flyout, .csb-shell.is-open");
      if (!field.current?.getClientRects().length || !drawer || field.current.closest(".sb-flyout:not(.is-open)") ||
          document.querySelector('[aria-modal="true"], [data-radix-popper-content-wrapper], [role="dialog"][data-state="open"]')) return;
      const inPeek = drawer.classList.contains("sb-flyout") || drawer.classList.contains("csb-shell");
      const inDrawer = target instanceof Node && drawer.contains(target);
      const path = appPath();
      const onOwnRoom = room === "notes" ? isNotesPath(path) : isEtudexPath(path);
      if (!inPeek && !inDrawer && !onOwnRoom) return;
      e.preventDefault();
      e.stopPropagation();
      field.current.focus();
    };
    document.addEventListener("keydown", focusSearch, true);
    return () => document.removeEventListener("keydown", focusSearch, true);
  }, [room]);
  return (
    <div className="drawer-search">
      <Search className="size-4 shrink-0" />
      <input ref={field} aria-label={label} placeholder={label} aria-keyshortcuts="/" value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.stopPropagation();
            onChange("");
            e.currentTarget.blur();
          } else if (e.key === "Enter") onEnter?.();
        }} />
      {value ? (
        <button type="button" className="drawer-icon" aria-label={t("editor.common.clearSearch")} onClick={() => { onChange(""); field.current?.focus(); }}>
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function DrawerSection({ label, count, action, defaultOpen = true, children, open, onOpenChange }: {
  label: string; count: number; action?: ReactNode; defaultOpen?: boolean; children: ReactNode;
  open?: boolean; onOpenChange?(open: boolean): void;
}) {
  const { fmtNumber } = useI18n();
  const [expanded, setExpanded] = useState(defaultOpen);
  const shown = open ?? expanded;
  return (
    <section className="drawer-section">
      <div className="flex items-center">
        <button className="drawer-section-toggle" type="button" aria-expanded={shown} onClick={() => (onOpenChange ?? setExpanded)(!shown)}>
          <ChevronRight className={shown ? "size-3 rotate-90" : "size-3"} />
          <span className="truncate">{label}</span><span className="text-[11px] font-normal tabular-nums">{fmtNumber(count)}</span>
        </button>
        {action}
      </div>
      {shown && children}
    </section>
  );
}
