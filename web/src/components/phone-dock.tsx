// iOS 26 Split Floating Liquid Glass Dock for phones:
// - Left frosted capsule with 4 dedicated 1-word tabs (Home, Decks, Notes, More) and GPU translate3d slider
// - Detached right circular Ask orb (quick tap pushes /ask; 420ms long-press opens prefill-only quick Ask sheet)
// - Opaque-base bottom scroll-edge scrim (114px + safe area) so scrolling text never ghosts behind the glass
// - Strict auto-hide on all nested/editor/study/ask screens and whenever keyboard, drawer, dialog, or sheet is open
import { useEffect, useState } from "react";
import { FileText, Layers, MessageSquarePlus } from "lucide-react";
import { navigate } from "@/lib/router";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { useLongPress } from "@/lib/phone";
import {
  clearOpenedFromMore,
  isPhoneDockVisible,
  openPhoneChat,
  recordPhoneAskCaller,
  setPhoneNavDir,
} from "@/lib/phone-nav";
import {
  PhoneCompanionIcon,
  PhoneFlashcardsIcon,
  PhoneGridIcon,
  PhoneHomeIcon,
  PhoneNotebookIcon,
} from "@/components/phone-icons";
import { ActionSheet, type SheetAction } from "@/components/phone-shell";
import { prefillAskEtude } from "@/lib/agent-events";
import { cn } from "@/lib/utils";

function hasBlockingOverlay(): boolean {
  if (typeof document === "undefined") return false;
  const html = document.documentElement;
  if (html.dataset.keyboard === "open") return true;
  if (html.dataset.phoneDrawer === "open" || html.dataset.phoneDrawer === "dragging") return true;
  const dialogs = document.querySelectorAll('[role="dialog"]:not([data-closing]), [role="alertdialog"]:not([data-closing])');
  return dialogs.length > 0;
}

export function PhoneDock({
  path,
  params,
  updateDot = false,
}: {
  path: string;
  params: URLSearchParams;
  updateDot?: boolean;
}) {
  const { t } = useI18n();
  const [askSheetOpen, setAskSheetOpen] = useState(false);
  const [overlayHidden, setOverlayHidden] = useState<boolean>(hasBlockingOverlay);

  const routeVisible = isPhoneDockVisible(path, params);

  // Track keyboard, PhoneDrawer, Dialog, and ActionSheet overlays so the dock strictly auto-hides.
  useEffect(() => {
    if (!routeVisible) return;
    const sync = () => setOverlayHidden(hasBlockingOverlay());
    sync();

    const htmlObs = new MutationObserver(sync);
    htmlObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-keyboard", "data-phone-drawer"],
    });

    const bodyObs = new MutationObserver(sync);
    bodyObs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["role", "data-closing"],
    });

    return () => {
      htmlObs.disconnect();
      bodyObs.disconnect();
    };
  }, [routeVisible]);

  // Close the Ask quick-action sheet on route changes.
  useEffect(() => {
    setAskSheetOpen(false);
  }, [path]);

  const askLongPress = useLongPress(() => {
    haptic("medium");
    setAskSheetOpen(true);
  }, 420);

  if (!routeVisible) return null;

  const activeIdx =
    path === "/start" ? 0 : path === "/" ? 1 : path === "/notes" ? 2 : path === "/more" ? 3 : 0;

  const goHub = (to: string) => {
    if (path === to) {
      haptic("selection");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    haptic("light");
    clearOpenedFromMore();
    navigate(to);
  };

  const openAskQuick = () => {
    haptic("light");
    recordPhoneAskCaller(path);
    setPhoneNavDir("push");
    navigate("/ask");
  };

  const askActions: SheetAction[][] = [
    [
      {
        label: t("shell.dock.askRecentNote"),
        icon: FileText,
        onClick: () => {
          recordPhoneAskCaller(path);
          setPhoneNavDir("push");
          prefillAskEtude(t("shell.dock.askRecentNote"));
          navigate("/ask");
        },
      },
      {
        label: t("shell.dock.turnNotesIntoCards"),
        icon: Layers,
        onClick: () => {
          recordPhoneAskCaller(path);
          setPhoneNavDir("push");
          prefillAskEtude(t("agent.starter.notesToCards"));
          navigate("/ask");
        },
      },
      {
        label: t("shell.dock.newChat"),
        icon: MessageSquarePlus,
        onClick: () => {
          recordPhoneAskCaller(path);
          setPhoneNavDir("push");
          openPhoneChat(null, { fresh: true });
          navigate("/ask");
        },
      },
    ],
  ];

  const hidden = overlayHidden || askSheetOpen;

  const tabs = [
    {
      id: "home",
      to: "/start",
      label: t("shell.dock.home"),
      icon: (active: boolean) => <PhoneHomeIcon active={active} className="size-[21px] shrink-0" />,
      dot: false,
    },
    {
      id: "decks",
      to: "/",
      label: t("shell.dock.decks"),
      icon: (active: boolean) => <PhoneFlashcardsIcon active={active} className="size-[21px] shrink-0" />,
      dot: false,
    },
    {
      id: "notes",
      to: "/notes",
      label: t("shell.dock.notes"),
      icon: (active: boolean) => <PhoneNotebookIcon active={active} className="size-[21px] shrink-0" />,
      dot: false,
    },
    {
      id: "more",
      to: "/more",
      label: t("shell.dock.more"),
      icon: (active: boolean) => <PhoneGridIcon active={active} className="size-[21px] shrink-0" />,
      dot: updateDot && activeIdx !== 3,
    },
  ] as const;

  return (
    <>
      {!hidden && <div className="m-dock-scrim desktop:hidden" aria-hidden="true" data-phone-dock-scrim />}
      {!hidden && (
        <nav
          aria-label={t("shell.dock.navAria")}
          data-phone-dock
          className="m-dock-wrap desktop:hidden"
        >
          <div className="m-dock-pill m-dock-glass">
            <div
              className="m-dock-slider"
              aria-hidden="true"
              style={{ transform: `translate3d(${activeIdx * 100}%, 0, 0)` }}
            />
            {tabs.map((tab, i) => {
              const active = i === activeIdx;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-dock-tab={tab.id}
                  aria-current={active ? "page" : undefined}
                  onClick={() => goHub(tab.to)}
                  className={cn("m-dock-tab", active && "is-active")}
                >
                  <span className="relative inline-flex items-center justify-center">
                    {tab.icon(active)}
                    {tab.dot && (
                      <span
                        data-update-dot
                        aria-label={t("shell.update.availableAria")}
                        className="absolute -top-0.5 -right-1.5 size-1.5 rounded-full bg-primary"
                      />
                    )}
                  </span>
                  <span className="m-dock-lbl">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-dock-ask
            aria-label={t("shell.dock.askAria")}
            {...askLongPress.handlers}
            onClick={() => {
              if (!askLongPress.held()) openAskQuick();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              haptic("medium");
              setAskSheetOpen(true);
            }}
            className="m-ask-orb m-dock-glass select-none [-webkit-touch-callout:none]"
          >
            <PhoneCompanionIcon className="size-[19px] shrink-0" />
            <span className="m-ask-lbl">{t("shell.dock.askLabel")}</span>
          </button>
        </nav>
      )}

      <ActionSheet
        open={askSheetOpen}
        onClose={() => setAskSheetOpen(false)}
        title={t("shell.dock.askAria")}
        groups={askActions}
      />
    </>
  );
}
