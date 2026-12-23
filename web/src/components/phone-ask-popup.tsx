// Shared mobile Ask Etude bottom sheet ("What are we working on?"):
// opened by the top-right Oru button on every phone screen (Home, Decks, Notebook, Agenda, Market, Settings, Deck Detail).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ChevronRight, History, Mic, Plus } from "lucide-react";
import { agentApi } from "@/lib/agent";
import { prefillAskEtude } from "@/lib/agent-events";
import { api } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import type { HomeDeckRow } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { markOpenedFromHub, PHONE_ASK_POPUP_EVENT, setPhoneNavDir, type PhoneAskPopupDetail } from "@/lib/phone-nav";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { askOriginFrom, type AskOrigin } from "./phone-ask-context";
import { PhoneAskStarters, requestPhoneAskTool, shortModelName, type PhoneAskTool } from "./phone-ask-starters";
import { useSheetDetent } from "./phone-shell";

/** iPhone bottom sheet for quick Ask Etude access from any mobile screen. */
export function AskEtudeSheet({
  topDeck,
  origin,
  initialDraft = "",
  open,
  onClose,
  onLaunchPrompt,
}: {
  open: boolean;
  onClose(): void;
  topDeck?: HomeDeckRow | null;
  origin?: AskOrigin | null;
  initialDraft?: string;
  onLaunchPrompt(prompt: string): void;
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose, expandable: false });
  const [modelLabel, setModelLabel] = useState<string | null>(null);
  const modelsLoading = modelLabel === null;
  useEffect(() => {
    if (!open) return;
    let current = true;
    setModelLabel(null);
    void agentApi.models().then(
      ({ default: ref, groups }) => {
        if (!current) return;
        const models = groups.flatMap((group) => group.models);
        const model = ref ? models.find((entry) => entry.ref === ref) : models[0];
        const name = model?.name || ref || model?.ref;
        setModelLabel(name ? shortModelName(name) : "");
      },
      () => {
        if (current) setModelLabel("");
      },
    );
    return () => {
      current = false;
    };
  }, [open]);

  const [draft, setDraft] = useState(initialDraft);
  useEffect(() => {
    if (open) setDraft(initialDraft);
  }, [open, initialDraft]);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  const submit = (prompt: string, tool?: PhoneAskTool) => {
    requestPhoneAskTool(tool);
    const clean = prompt.trim();
    setDraft("");
    onClose();
    onLaunchPrompt(clean);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("shell.dock.askAria")}
      data-phone-ask-popup
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet home-ask-sheet absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-5 pb-[max(34px,env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <header className="home-cust-bar shrink-0">
          <div className="-ml-1.5 flex items-center gap-1">
            <button
              type="button"
              className="inline-flex size-9 items-center justify-center rounded-[var(--et-r-control)] text-foreground/75"
              aria-label={t("shell.phone.chatHistoryAria")}
              onClick={() => {
                haptic("light");
                submit("", "history");
              }}
            >
              <History className="size-[19px]" strokeWidth={1.85} />
            </button>
            <button
              type="button"
              className="inline-flex size-9 items-center justify-center rounded-[var(--et-r-control)] text-foreground/75"
              aria-label={t("shell.dock.newChat")}
              onClick={() => {
                haptic("light");
                setDraft("");
                inputRef.current?.focus();
              }}
            >
              <Plus className="size-[19px]" strokeWidth={1.85} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => submit(draft, "model")}
            className="inline-flex h-9 max-w-full min-w-0 justify-self-center items-center justify-center gap-1 rounded-[var(--et-r-control)] px-2.5 text-[15.5px] font-[600] tracking-[-0.02em] text-foreground hover:bg-[var(--phone-wash)] active:bg-[var(--phone-wash)]"
          >
            <span className={cn("truncate", modelsLoading && "text-muted-foreground")} aria-live="polite">
              {modelsLoading ? t("decks.common.loading") : modelLabel || t("home.phone.selectModel")}
            </span>
            <ChevronRight className="size-[14px] shrink-0 rotate-90 text-muted-foreground" strokeWidth={2} />
          </button>
          <button
            type="button"
            className="home-cust-btn"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          >
            {t("decks.common.done")}
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-0.5 pt-1 pb-2.5">
          <div className="mt-auto pb-1.5">
            <div className="mb-3.5 ml-1 text-muted-foreground" aria-hidden="true">
              <Logo className="size-11 text-current" />
            </div>
            <h3 className="mb-2 px-1.5 text-[18px] leading-[1.3] font-[600] tracking-[-0.028em] text-foreground">
              {t("home.phone.askHeading")}
            </h3>
            <div data-ask-starters data-no-swipe className="flex flex-col">
              <PhoneAskStarters topDeck={topDeck} origin={origin} onPick={submit} />
            </div>
          </div>
        </div>

        <form
          className="-mx-1 mt-1 mb-0.5 shrink-0 rounded-[var(--et-r-lg)] border bg-card pt-3 pr-2.5 pb-2 pl-[15px] focus-within:border-foreground/25"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) submit(draft);
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("home.phone.askPlaceholder")}
            aria-label={t("home.phone.askPlaceholder")}
            autoComplete="off"
            className="block w-full text-[16px] leading-[1.42] text-foreground placeholder:text-muted-foreground"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="-ml-1 flex min-w-0 items-center gap-1">
              <button
                type="button"
                className="grid size-9 shrink-0 place-items-center text-foreground/75"
                aria-label={t("agent.composer.attachAria")}
                onClick={() => submit(draft, "attach")}
              >
                <Plus className="size-[21px]" strokeWidth={1.9} />
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                className="grid size-9 shrink-0 place-items-center text-foreground/75"
                aria-label={t("home.phone.voiceAria")}
                onClick={() => submit(draft, "voice")}
              >
                <Mic className="size-[19px]" strokeWidth={1.85} />
              </button>
              <button
                type="submit"
                aria-label={t("agent.composer.sendAria")}
                disabled={!draft.trim()}
                className="home-p-send ml-1 grid size-9 place-items-center rounded-full bg-primary text-primary-foreground"
              >
                <ArrowUp className="size-[18px]" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** Global phone host listening for openPhoneAskPopup() so every page opens the same Ask Etude card. */
export function PhoneAskPopupHost({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const [initialDraft, setInitialDraft] = useState("");
  const [origin, setOrigin] = useState<AskOrigin | null>(null);

  useEffect(() => {
    const onPopup = (e: Event) => {
      const detail = (e as CustomEvent<PhoneAskPopupDetail | undefined>).detail;
      if (!detail?.open) {
        setOpen(false);
        return;
      }
      setInitialDraft(detail.prefill ?? "");
      const detected = typeof location !== "undefined" ? askOriginFrom(location.href) : null;
      setOrigin(detected);
      setOpen(true);
    };
    window.addEventListener(PHONE_ASK_POPUP_EVENT, onPopup);
    return () => window.removeEventListener(PHONE_ASK_POPUP_EVENT, onPopup);
  }, []);

  // Resolve note title when opened from a Notebook page so starters use its actual title.
  useEffect(() => {
    if (!open || origin?.kind !== "note" || origin.title) return;
    const ctl = new AbortController();
    void api.note(origin.ref, { signal: ctl.signal }).then(
      (note) => {
        const title = note.title.trim();
        if (title) setOrigin((cur) => (cur && cur.kind === "note" && cur.ref === origin.ref ? { ...cur, title } : cur));
      },
      () => {},
    );
    return () => ctl.abort();
  }, [open, origin]);

  // Close popup automatically on route transitions.
  useEffect(() => {
    setOpen(false);
  }, [path]);

  return (
    <AskEtudeSheet
      open={open}
      origin={origin}
      initialDraft={initialDraft}
      onClose={() => setOpen(false)}
      onLaunchPrompt={(prompt) => {
        prefillAskEtude(prompt);
        if (path !== "/ask") {
          const hub = path === "/start" || path === "/" || path === "/notes" || path === "/more" ? path : "/start";
          markOpenedFromHub(hub);
          setPhoneNavDir("push");
          navigate("/ask");
        }
      }}
    />
  );
}
