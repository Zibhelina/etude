import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { chatKey, dock, dockNode, useDock } from "@/lib/agent-dock";
import { ScreenTabContext, screenTabs, screenTitle, useScreenRoutes } from "@/lib/screen-tabs";
import { clearScreenPanePointer, enterScreenPaneScope, ReplaceRouteContext } from "@/lib/router";
import { ScreenView } from "@/components/screen-view";
import { AgentAvatar } from "@/components/agent-avatar";
import { profileFrom, useAgentProfiles } from "@/lib/agent-profiles";
import { suppressScrollbar } from "@/lib/scrollbar";
import { NotebookBack } from "./note-topbar";

/** A screen (Library, Browse, Stats…) in a split Workbench tab: keeps its own route & internal navigation inside this pane. */
export function ScreenPane({ id, drawer, strip, plus }: { id: string; focused?: boolean; drawer?: React.ReactNode; strip: React.ReactNode; plus: React.ReactNode }) {
  const routes = useScreenRoutes();
  const route = routes[id] ?? "/";
  const replaceRoute = useCallback(
    (to: string) => {
      screenTabs.go(id, to);
    },
    [id],
  );
  useEffect(() => () => clearScreenPanePointer(id), [id]);
  const scope = useCallback(() => enterScreenPaneScope(id), [id]);
  const top = (
    <div className="note-topbar">
      {drawer}
      <NotebookBack />
      {strip ?? <span className="ns-tabname"><span className="truncate">{screenTitle(route)}</span></span>}
      {plus}
      <span />
    </div>
  );
  return (
    <ReplaceRouteContext.Provider value={replaceRoute}>
      <div
        data-screen-pane={id}
        className="contents"
        onClickCapture={scope}
        onKeyDownCapture={scope}
        onSubmitCapture={scope}
        onChangeCapture={scope}
      >
        <ScreenTabContext.Provider value={id}>
          <ScreenView route={route} top={top} />
        </ScreenTabContext.Provider>
      </div>
    </ReplaceRouteContext.Provider>
  );
}

/** A chat open as a tab: the pane's top bar, and under it the chat's own box (kept mounted in its pane while
 *  backgrounded so widget iframes never reload and scroll position never jumps on tab switch). */
export function ChatPage({ id, active = true, roomActive = true, drawer, strip, plus, onFocus }: { id: string; active?: boolean; roomActive?: boolean; drawer?: React.ReactNode; strip: React.ReactNode; plus: React.ReactNode; onFocus(): void }) {
  const { t } = useI18n();
  const key = chatKey(id);
  const meta = useDock().metas[key];
  const profiles = useAgentProfiles();
  const pageRef = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const focusPane = useRef(onFocus);
  focusPane.current = onFocus;
  useLayoutEffect(() => {
    const el = host.current!;
    const node = dockNode(key);
    const moved = node.parentElement !== el;
    if (moved) {
      el.appendChild(node);
      // A box that just mounted or moved from another pane starts at its top: back to the newest message.
      const log = node.querySelector<HTMLElement>("[data-agent-scroll]");
      if (log) {
        suppressScrollbar(log);
        log.scrollTop = log.scrollHeight;
      }
    }
    // The chat isn't this pane's child for React, so the pane hears about clicks and focus from the box itself.
    const f = () => focusPane.current();
    el.addEventListener("pointerdown", f, true);
    el.addEventListener("focusin", f);
    return () => {
      el.removeEventListener("pointerdown", f, true);
      el.removeEventListener("focusin", f);
      if (node.parentElement === el) {
        dock.setShown(key, false);
        node.remove();
      }
    };
  }, [key]);
  useLayoutEffect(() => {
    const box = pageRef.current;
    dock.setShown(key, active && roomActive);
    if (!box) return;
    if (active) {
      box.style.height = "";
      box.inert = false;
    } else {
      // In split panes, freeze hidden chats to the pane's visible height (scaled by live pane zoom)
      // so a tall scrollable note in the same pane never stretches them and zoom never overflows past the viewport.
      const multi = !!box.closest(".notes-split.is-multi");
      const paneH = multi ? (box.closest<HTMLElement>(".note-pane-box")?.clientHeight || 0) : 0;
      box.style.height = paneH > 0 ? `calc(${paneH}px / var(--pane-zoom, 1))` : "";
      box.inert = true;
    }
  }, [key, active, roomActive]);
  const slot = useCallback((el: HTMLElement | null) => dock.setSlot(key, active ? el : null), [key, active]);
  return (
    <div ref={pageRef} className={cn("note-canvas-page note-chat-page", !active && "is-hidden")} aria-hidden={!active || undefined}>
      <div className="note-topbar">
        {active ? (
          <>
            {drawer}
            <NotebookBack />
            {strip ?? (
              <span className="ns-tabname">
                <AgentAvatar profile={profileFrom(profiles, meta?.profile || null)} size={16} /> <span className="truncate">{meta?.title || t("notes.tabs.newChat")}</span>
              </span>
            )}
            {plus}
            <span ref={slot} className="note-chat-slot" />
          </>
        ) : null}
      </div>
      <div ref={host} className="note-chat-host" />
    </div>
  );
}
