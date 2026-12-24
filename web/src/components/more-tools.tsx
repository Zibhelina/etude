import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, CircleHelp, ExternalLink, Loader2, MessagesSquare, Play, SlidersHorizontal, Terminal, Upload } from "lucide-react";
import { NotesIcon, screenIcon } from "@/components/nav-icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { openOutside } from "@/lib/account";
import { announceDataChange } from "@/lib/agent-events";
import { api } from "@/lib/api";
import { DISCORD_INVITE } from "@/lib/community";
import { isPhone } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { LazyGoldenTicket as GoldenTicket, preloadGoldenTicket } from "@/lib/lazy-pages";
import { canShowPurchases } from "@/lib/platform";
import { navigate } from "@/lib/router";
import { moreRoutes } from "@/lib/shell-navigation";
import { SIDEBAR_ITEM_BY_ROUTE, type SidebarRoute } from "@/lib/sidebar-prefs";
import { useImportPicker } from "@/pages/deck-helpers";
import "./more-tools.css";

/** Same first level in the sidebar menu and on /more. The host owns navigation and focus. */
export function useMoreTools(hidden: readonly SidebarRoute[], go: (route: SidebarRoute) => void) {
  const { t } = useI18n();
  const [help, setHelp] = useState(false);
  const invoker = useRef<HTMLButtonElement>(null);
  const pick = useImportPicker(announceDataChange);
  const tools = moreRoutes(hidden).map((route) => {
    const { label, labelKey } = SIDEBAR_ITEM_BY_ROUTE[route];
    return {
      id: route,
      label: labelKey ? t(labelKey) : label,
      hint: route === "/agents" ? t("shell.more.assistant") : null,
      icon: route === "/notes" ? <NotesIcon className="size-5" /> : screenIcon(route, "size-5"),
      select: () => go(route),
    };
  });
  const actions = [
    { id: "import", label: t("decks.common.import"), icon: <Upload />, select: pick },
    { id: "customize", label: t("shell.more.customize"), icon: <SlidersHorizontal />, select: () => navigate("/settings#navigation", { top: true }) },
    { id: "help", label: t("shell.more.help"), icon: <CircleHelp />, select: () => setHelp(true) },
  ].filter((action) => !isPhone() || action.id !== "customize");
  const dialog = help && <HelpDialog close={() => setHelp(false)} restore={() => invoker.current?.focus()} />;
  return { tools, actions, invoker, help, dialog };
}

const resources = [
  { label: "shell.more.docs", icon: BookOpen, url: "https://etude.study/docs/" },
  { label: "shell.more.cli", icon: Terminal, url: "https://etude.study/docs/cli" },
];

function HelpDialog({ close, restore }: { close(): void; restore(): void }) {
  const { t } = useI18n();
  const [view, setView] = useState<"menu" | "tour" | "community">("menu");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const name = "Etude Showcase";
      const decks = await api.decks(true);
      const existing = decks.find((d) => d.name === name);
      if (existing) {
        if (existing.archived || existing.mode !== "watch" || existing.presetId !== "showcase") return setError(t("shell.more.tourConflict"));
      } else {
        // Pack import is an upsert. Never silently replace a renamed deck's cards, preset or custom types.
        const presets = await api.presets();
        if (presets.some((p) => p.id === "showcase")) return setError(t("shell.more.tourConflict"));
        const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
        const preview = await api.importPack(pack, true);
        if (preview.items.updated || preview.items.unchanged || preview.types.updated) return setError(t("shell.more.tourConflict"));
        await api.importPack(pack);
        announceDataChange();
      }
      close();
      navigate(`/watch?deck=${encodeURIComponent(name)}`, { top: true });
    } catch {
      setError(t("shell.more.tourFailed"));
    } finally {
      setBusy(false);
    }
  };
  const showTicket = canShowPurchases();
  useEffect(() => {
    if (showTicket) preloadGoldenTicket();
  }, [showTicket]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent
        className={view === "community" ? "sm:max-w-[568px]" : "sm:max-w-md"}
        showCloseButton={!busy}
        onCloseAutoFocus={(e) => { e.preventDefault(); restore(); }}
        {...(view !== "tour" && { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {view === "community" && (
              <button type="button" className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setView("menu")} aria-label={t("shell.more.help")}>
                <ChevronLeft className="size-4" />
              </button>
            )}
            {t(view === "tour" ? "shell.more.tour" : view === "community" ? "shell.more.community" : "shell.more.help")}
          </DialogTitle>
        </DialogHeader>
        {view === "tour" ? (
          <>
            <DialogDescription>{t("shell.more.tourDisclosure")}</DialogDescription>
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
            <DialogFooter>
              <Button autoFocus className="min-h-11" variant="ghost" disabled={busy} onClick={close}>{t("decks.common.cancel")}</Button>
              <Button className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={start}>
                {busy && <Loader2 className="animate-spin" />}{t("shell.more.tourConfirm")}
              </Button>
            </DialogFooter>
          </>
        ) : view === "community" ? (
          <div className="flex justify-center pt-1 pb-2">
            <GoldenTicket onOpen={() => openOutside(DISCORD_INVITE)} />
          </div>
        ) : (
          <div>
            <button className="more-row" onClick={() => setView("tour")}><Play />{t("shell.more.tour")}</button>
            {resources.map(({ label, icon: Icon, url }) => (
              <button key={label} className="more-row" onClick={() => openOutside(url)}>
                <Icon />{t(label)}<ExternalLink className="ml-auto" />
              </button>
            ))}
            <button className="more-row" onClick={() => (showTicket ? setView("community") : openOutside(DISCORD_INVITE))}>
              <MessagesSquare />{t("shell.more.community")}{!showTicket && <ExternalLink className="ml-auto" />}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
