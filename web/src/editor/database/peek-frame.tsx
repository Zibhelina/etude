import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { Maximize2, PanelRight, Square, X } from "lucide-react";
import { dt, useDb } from "./shared";

export type PeekMode = "side" | "center" | "full";

const KEEP_OPEN_OUTSIDE =
  ".db-pop,.db-dialog,.note-slash-host,[data-radix-popper-content-wrapper],[data-agent-panel],[data-agent-launcher],[data-minimi-chat],.minimi,.shell-sb,.sb-drawer,.sb-edge,.note-bubble,.note-fmt-pop,.note-bm,.note-img-bar,.note-tbl-ui";

export function PeekFrame({
  children,
  actions,
  close,
  name,
  parentName,
  side,
  drawer,
  onBackgrounded,
}: {
  side?: boolean;
  children: ReactNode;
  actions: ReactNode;
  close: () => void;
  name: string;
  parentName?: string;
  drawer?: ReactNode;
  onBackgrounded?: (hidden: boolean) => void;
}) {
  const { peekMode, setPeekMode } = useDb();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [overrideMode, setOverrideMode] = useState<PeekMode | null>(() => (side ? "side" : null));
  const [fallbackMode, setFallbackMode] = useState<PeekMode>(() => {
    if (side) return "side";
    const m = localStorage.getItem("etude.database.peek");
    return m === "center" || m === "full" ? m : "side";
  });
  const mode: PeekMode = overrideMode ?? peekMode ?? fallbackMode;

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const layer = anchor.closest<HTMLElement>("[data-workbench-layer]");
    const host = layer ?? anchor.closest<HTMLElement>("[data-shell-root]");
    setPortalContainer(host);
    if (!layer || !onBackgrounded) return;
    const sync = () => onBackgrounded(layer.classList.contains("is-backgrounded"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(layer, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [onBackgrounded]);

  const chooseMode = (next: PeekMode) => {
    setOverrideMode(next);
    setFallbackMode(next);
    setPeekMode?.(next);
    localStorage.setItem("etude.database.peek", next);
  };

  return (
    <>
      <span ref={anchorRef} hidden aria-hidden />
      <Dialog.Root open modal={false} onOpenChange={(v) => !v && close()}>
        <Dialog.Portal container={portalContainer ?? undefined}>
          {mode !== "full" && <div className="db-scrim" aria-hidden onClick={close} />}
          <Dialog.Content
            className={"db-peek db-" + mode}
            aria-describedby={undefined}
            onEscapeKeyDown={(e) => {
              const active = document.activeElement as HTMLElement | null;
              if (active?.closest("[data-agent-panel], [data-minimi-chat]")) {
                e.preventDefault();
                return;
              }
              const suggestion = document.querySelector(".note-slash-host:not([data-closing])");
              if (suggestion || document.querySelector(".db-pop[data-state=open],.db-dialog[data-state=open]")) e.preventDefault();
              suggestion?.dispatchEvent(new Event("dismiss-suggestion"));
            }}
            onPointerDownOutside={(e) => {
              if (mode === "full" || (e.target as HTMLElement | null)?.closest(KEEP_OPEN_OUTSIDE)) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (mode === "full" || (e.target as HTMLElement | null)?.closest(KEEP_OPEN_OUTSIDE)) e.preventDefault();
            }}
            onFocusOutside={(e) => {
              e.preventDefault();
            }}
          >
            <Dialog.Title className="sr-only">{name}</Dialog.Title>
            <div className="db-ui db-peek-head">
              <div className="db-line db-peek-modes">
                {(
                  [
                    ["side", PanelRight],
                    ["center", Square],
                    ["full", Maximize2],
                  ] as const
                ).map(([key, Icon]) => (
                  <button
                    key={key}
                    aria-pressed={mode === key}
                    title={dt(key)}
                    onClick={() => chooseMode(key)}
                  >
                    <Icon size={16} />
                  </button>
                ))}
              </div>
              {mode === "full" && parentName && (
                <button type="button" className="db-crumb db-peek-parent" onClick={close}>
                  <span className="truncate">{parentName}</span>
                </button>
              )}
              {actions}
              <button title={dt("close")} onClick={close}>
                <X size={19} />
              </button>
            </div>
            <div className="db-peek-body" style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
              <div className="db-peek-scroll">{children}</div>
              {drawer && (
                <aside
                  className="db-peek-drawer"
                  style={{
                    width: "min(320px, 44%)",
                    flex: "none",
                    overflowY: "auto",
                    borderLeft: "var(--line)",
                    padding: "14px",
                    background: "var(--card)",
                  }}
                >
                  {drawer}
                </aside>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
