// The Excalidraw component itself, in its own chunk so the rest of the app never pays for it.
import { useContext, useEffect, useRef, useState } from "react";
import { Excalidraw, languages, MainMenu } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import type { BoardChange } from "./canvas-board";
import { presenceLabel, presenceStore, reportPresence } from "@/lib/presence";
import { cssZoom, PaneIdCtx } from "@/lib/pane-zoom";
import { tabScroll } from "@/lib/tab-scroll";
import type { SharePerson } from "@/lib/share";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, prefersReducedMotion } from "@/lib/motion-presence";
import { isShellMoving, onShellMotion } from "@/lib/shell-motion";

/** Excalidraw's default white (or nothing) means "the page's background": the board stays see-through. */
const pageBg = (c: unknown) => (!c || c === "#ffffff" || c === "#fff" || c === "#121212" ? "transparent" : String(c));

type Swatch = { stroke: string; fill: string };
type StyleFeed = { swatch?(s: Swatch): void; popup?(): void };

export default function CanvasExcalidraw({ initial, theme, name, embedded, readOnly, onChange, onApi, presenceNote, stateKey }: {
  /** A shared canvas: others' pointers show here (Excalidraw's collaborators) and this one's goes to them. */
  presenceNote?: string;
  /** Session key for restoring pan and zoom across tab switches. */
  stateKey?: string;
  initial: { elements: readonly Record<string, unknown>[]; appState: Record<string, unknown>; files: Record<string, unknown> };
  theme: "light" | "dark";
  name?: string;
  embedded: boolean;
  readOnly?: boolean;
  onChange(c: BoardChange): void;
  onApi?(api: ExcalidrawImperativeAPI): void;
}) {
  const pane = useContext(PaneIdCtx);
  const [savedView] = useState(() => (stateKey ? tabScroll.getCanvas(pane, stateKey) : undefined));
  const { locale } = useI18n();
  const language = languages.find((l) => l.code === locale) ?? languages.find((l) => l.code.startsWith(locale + "-"));
  // The style button listens here, so a new colour re-renders the button and never Excalidraw.
  const feed = useRef<StyleFeed>({});
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const host = useRef<HTMLSpanElement>(null);
  // Excalidraw's detectScroll only listens on window, not on a split pane's own scroll box (.note-pane-box).
  // Refreshing its cached offsetLeft/offsetTop on any ancestor scroll, resize or pointer entry keeps pointer hits aligned,
  // while deferring refreshes until shell motion settles (or debouncing 120ms on resize).
  useEffect(() => {
    const board = host.current?.parentElement;
    if (!board) return;
    let raf = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingAfterMotion = false;
    const runRaf = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        api.current?.refresh?.();
      });
    };
    const syncImmediate = () => {
      if (isShellMoving()) {
        pendingAfterMotion = true;
        return;
      }
      runRaf();
    };
    const syncResized = () => {
      if (isShellMoving()) {
        pendingAfterMotion = true;
        if (resizeTimer !== null) {
          clearTimeout(resizeTimer);
          resizeTimer = null;
        }
        return;
      }
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        if (isShellMoving()) {
          pendingAfterMotion = true;
          return;
        }
        runRaf();
      }, 120);
    };
    const offMotion = onShellMotion((moving) => {
      if (!moving && pendingAfterMotion) {
        pendingAfterMotion = false;
        runRaf();
      }
    });
    const ro = new ResizeObserver(syncResized);
    ro.observe(board);
    window.addEventListener("scroll", syncImmediate, true);
    window.addEventListener("resize", syncResized);
    board.addEventListener("pointerenter", syncImmediate);
    return () => {
      cancelAnimationFrame(raf);
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      offMotion();
      ro.disconnect();
      window.removeEventListener("scroll", syncImmediate, true);
      window.removeEventListener("resize", syncResized);
      board.removeEventListener("pointerenter", syncImmediate);
    };
  }, []);
  // Others on this canvas: their pointer, name and color, as Excalidraw draws collaborators.
  useEffect(() => {
    if (!presenceNote) return;
    const show = (people: SharePerson[]) => {
      const collaborators = new Map<SocketId, Collaborator>();
      for (const p of people)
        if (p.note === presenceNote && p.sel && "x" in p.sel)
          collaborators.set(p.device as SocketId, { pointer: { x: p.sel.x, y: p.sel.y, tool: "pointer" }, username: presenceLabel(p), color: { background: p.color, stroke: p.color }, id: p.accountId });
      api.current?.updateScene({ collaborators });
    };
    show(presenceStore.get());
    return presenceStore.subscribe(show);
  }, [presenceNote]);
  return (
    <>
      <span ref={host} hidden />
      <Excalidraw
        langCode={language?.code}
        initialData={{
          elements: initial.elements as any,
          appState: {
            ...initial.appState,
            viewBackgroundColor: pageBg(initial.appState.viewBackgroundColor),
            theme,
            ...(savedView ? { scrollX: savedView.scrollX, scrollY: savedView.scrollY, zoom: { value: savedView.zoom } } : {}),
          } as any,
          files: initial.files as any,
          scrollToContent: !savedView,
        }}
        theme={theme}
        name={name}
        excalidrawAPI={(a) => ((api.current = a), onApi?.(a))}
        onPointerUpdate={presenceNote ? ({ pointer }) => reportPresence({ note: presenceNote, sel: { x: pointer.x, y: pointer.y } }) : undefined}
        onChange={(elements, appState, files) => {
          if (stateKey && typeof appState.scrollX === "number" && typeof appState.scrollY === "number") {
            const zoomVal = typeof appState.zoom?.value === "number" ? appState.zoom.value : 1;
            tabScroll.saveCanvas(pane, stateKey, { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: zoomVal });
          }
          onChange({ elements: elements as any, appState: appState as any, files: files as any });
          const picked = elements.find((e) => appState.selectedElementIds[e.id] && !e.isDeleted);
          feed.current.swatch?.({ stroke: picked?.strokeColor ?? appState.currentItemStrokeColor, fill: picked?.backgroundColor ?? appState.currentItemBackgroundColor });
          // S, G and the font shortcut open a picker that hangs off the panel, so the panel has to be there.
          if (appState.openPopup && appState.openPopup !== "canvasBackground") feed.current.popup?.();
        }}
        // Keys belong to the board only while you're in it, so the page and the app keep theirs.
        handleKeyboardGlobally={false}
        autoFocus={!embedded}
        detectScroll
        aiEnabled={false}
        viewModeEnabled={readOnly}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false, export: false, saveAsImage: !embedded, clearCanvas: true, changeViewBackgroundColor: true },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
      {!readOnly && <StyleButton feed={feed.current} dark={theme === "dark"} />}
    </>
  );
}

/** Excalidraw's style panel (stroke, background, width, layers…) stays tucked behind this button, which shows the
 *  current colours, so it no longer covers the drawing. It opens on a click or on S/G and closes as soon as you
 *  touch the canvas again. The button sits beside the ☰ menu, or under it when the board is too narrow. */
function StyleButton({ feed, dark }: { feed: StyleFeed; dark: boolean }) {
  const { t } = useI18n();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [sw, setSw] = useState<Swatch>({ stroke: "#1e1e1e", fill: "transparent" });
  const [at, setAt] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const wasOpenRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  feed.swatch = (s) => setSw((o) => (o.stroke === s.stroke && o.fill === s.fill ? o : s));
  feed.popup = () => setOpen(true);

  useEffect(() => {
    const board = ref.current?.parentElement;
    if (!board) return;
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open) {
      wasOpenRef.current = true;
      board.classList.remove("exc-styles-closing");
      board.classList.add("exc-styles-open");
      return;
    }
    board.classList.remove("exc-styles-open");
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    if (prefersReducedMotion()) {
      board.classList.remove("exc-styles-closing");
      return;
    }
    const menuLeft = board.querySelector<HTMLElement>(".excalidraw .App-menu__left");
    const finish = () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      menuLeft?.removeEventListener("animationend", onEnd);
      board.classList.remove("exc-styles-closing");
    };
    const onEnd = (e: AnimationEvent) => {
      if (e.target === menuLeft) finish();
    };
    board.classList.add("exc-styles-closing");
    menuLeft?.addEventListener("animationend", onEnd);
    closeTimerRef.current = setTimeout(finish, EXIT_MS.pop + 32);
    return () => {
      menuLeft?.removeEventListener("animationend", onEnd);
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open]);
  useEffect(() => {
    ref.current?.parentElement?.classList.toggle("exc-style-below", !!at?.below);
  }, [at?.below]);

  useEffect(() => {
    const board = ref.current?.parentElement;
    if (!board) return;
    let frame = 0;
    let pendingAfterMotion = false;
    const placeNow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        const menu = board.querySelector(".App-menu_top .dropdown-menu-button")?.getBoundingClientRect();
        const tools = board.querySelector(".App-menu_top .App-toolbar")?.getBoundingClientRect();
        if (!menu || !menu.width) return setAt(null);
        const b = board.getBoundingClientRect();
        const z = cssZoom(board) || 1;
        board.style.setProperty("--exc-board-h", `${Math.round(b.height / z)}px`);
        const fits = !tools || menu.right + 8 * z + menu.width + 8 * z <= tools.left;
        const next = fits
          ? { x: Math.round((menu.right - b.left) / z + 8), y: Math.round((menu.top - b.top) / z), below: false }
          : { x: Math.round((menu.left - b.left) / z), y: Math.round((menu.bottom - b.top) / z + 8), below: true };
        setAt((o) => (o && o.x === next.x && o.y === next.y && o.below === next.below ? o : next));
      });
    };
    const place = () => {
      if (isShellMoving()) {
        pendingAfterMotion = true;
        return;
      }
      placeNow();
    };
    const offMotion = onShellMotion((moving) => {
      if (!moving && pendingAfterMotion) {
        pendingAfterMotion = false;
        placeNow();
      }
    });
    place();
    const ro = new ResizeObserver(place);
    ro.observe(board);
    // Excalidraw mounts its menus a beat after the board, and the narrow layout moves them.
    const mo = new MutationObserver(place);
    mo.observe(board, { childList: true, subtree: true });
    const close = (e: PointerEvent) => { if ((e.target as Element | null)?.tagName === "CANVAS") setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    board.addEventListener("pointerdown", close, true);
    board.addEventListener("keydown", esc, true);
    return () => {
      cancelAnimationFrame(frame); offMotion(); ro.disconnect(); mo.disconnect();
      board.removeEventListener("pointerdown", close, true); board.removeEventListener("keydown", esc, true);
      board.classList.remove("exc-styles-open", "exc-styles-closing", "exc-style-below");
    };
  }, []);

  const clear = !sw.fill || sw.fill === "transparent";
  return (
    <button
      ref={ref}
      type="button"
      className={"exc-style-btn" + (open ? " is-open" : "")}
      style={at ? { left: at.x, top: at.y } : { visibility: "hidden" }}
      aria-expanded={open}
      aria-label={t("notes.editor.canvas.styleAria")}
      title={t("notes.editor.canvas.styleTitle", { keys: "S, G" })}
      onClick={() => setOpen((o) => !o)}
    >
      {/* Colours as the board draws them: in dark mode Excalidraw inverts its stored colours, so the swatch does too. */}
      <span className={"exc-style-swatch" + (clear ? " is-clear" : "")}>
        <i style={{ borderColor: sw.stroke, background: clear ? "transparent" : sw.fill, filter: dark ? "invert(93%) hue-rotate(180deg)" : undefined }} />
      </span>
    </button>
  );
}
