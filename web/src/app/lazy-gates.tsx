// Optional parts of the app that load only once something asks for them.
import { memo, Suspense, useEffect, useRef, useState } from "react";
import type { OnboardingTourProps } from "@/components/onboarding-tour";
import { useDock } from "@/lib/agent-dock";
import { LazyDockHost, LazyNoteGraphHost, LazyTour, LazyWinterGreetingHost } from "@/lib/lazy-pages";
import { NOTE_GRAPH_EVENT } from "@/lib/note-graph-event";
import { ONBOARDING_TOUR_OPEN_EVENT, shouldAutoStartOnboardingTour } from "@/lib/onboarding-tour";
import { shouldShowWinterGreeting, WINTER_GREETING_OPEN_EVENT } from "@/lib/winter";

/** Loads the seasonal greeting chunk only when eligible to auto-open, previewed via query, or manually triggered. */
export const LazyWinterGreetingGate = memo(function LazyWinterGreetingGate({
  enabled,
  autoOpen,
  onChanged,
}: {
  enabled: boolean;
  autoOpen: boolean;
  onChanged?: () => void;
}) {
  const launchedOnLandingRef = useRef<boolean | null>(null);
  const [trigger, setTrigger] = useState<"none" | "auto" | "manual">(() => {
    if (!enabled) return "none";
    launchedOnLandingRef.current = autoOpen;
    if (new URLSearchParams(location.search).get("winter-card") === "1") return "auto";
    if (autoOpen && shouldShowWinterGreeting()) return "auto";
    return "none";
  });

  useEffect(() => {
    if (!enabled || trigger !== "none") return;
    if (launchedOnLandingRef.current === null) launchedOnLandingRef.current = autoOpen;
    if (new URLSearchParams(location.search).get("winter-card") === "1" || (launchedOnLandingRef.current && autoOpen && shouldShowWinterGreeting())) {
      setTrigger("auto");
      return;
    }
    const onOpen = () => setTrigger("manual");
    window.addEventListener(WINTER_GREETING_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WINTER_GREETING_OPEN_EVENT, onOpen);
  }, [enabled, autoOpen, trigger]);

  if (trigger === "none") return null;
  return (
    <Suspense fallback={null}>
      <LazyWinterGreetingHost
        enabled={enabled}
        autoOpen={autoOpen}
        initialOpen={trigger === "manual"}
        onChanged={onChanged}
      />
    </Suspense>
  );
});

/** Loads the tour when it's about to start on its own, or when it's asked for. */
export const OnboardingTourGate = memo(function OnboardingTourGate(props: OnboardingTourProps) {
  const { ready, isFreshInstall, phone, path, search, sidebarMode } = props;
  const [trigger, setTrigger] = useState<"none" | "auto" | "manual">("none");
  useEffect(() => {
    if (trigger !== "none" || phone) return;
    if (ready && shouldAutoStartOnboardingTour({ isFreshInstall, phone, path, search, sidebarVisible: sidebarMode !== "none", webdriver: navigator.webdriver === true })) {
      setTrigger("auto");
      return;
    }
    const onOpen = () => setTrigger("manual");
    window.addEventListener(ONBOARDING_TOUR_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(ONBOARDING_TOUR_OPEN_EVENT, onOpen);
  }, [trigger, ready, isFreshInstall, phone, path, search, sidebarMode]);
  return trigger === "none" ? null : <LazyTour {...props} initialOpen={trigger === "manual"} />;
});

/** Mounts NoteGraphHost lazily only after the first NOTE_GRAPH_EVENT is dispatched. */
export const LazyNoteGraphGate = memo(function LazyNoteGraphGate() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (mounted) return;
    const on = () => setMounted(true);
    window.addEventListener(NOTE_GRAPH_EVENT, on);
    return () => window.removeEventListener(NOTE_GRAPH_EVENT, on);
  }, [mounted]);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyNoteGraphHost initialOpen />
    </Suspense>
  );
});

/** Mounts DockHost lazily once Notebook/Etudex is visited or any docked chat becomes active/shown. */
export const LazyDockHostGate = memo(function LazyDockHostGate({
  workbenchActive,
  onChanged,
}: {
  workbenchActive: boolean;
  onChanged(final: boolean): void;
}) {
  const d = useDock();
  const hasActiveDock = d.chats.some((c) => d.shown[c.key] || d.metas[c.key]?.busy);
  const wantsDock = workbenchActive || hasActiveDock;
  const [mounted, setMounted] = useState(wantsDock);
  if (wantsDock && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyDockHost onChanged={onChanged} />
    </Suspense>
  );
});
