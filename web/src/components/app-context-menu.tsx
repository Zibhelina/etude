// Etude's radial right-click menu, in place of the browser's: what you'd want at that spot in Etude.
// Supports both quick right-click (hover + click) and hold-flick-release marking gestures across Linux,
// Windows, and macOS. Places with menus of their own (decks, the Notebook's tree, tabs, sidebar, a canvas,
// Minimi) keep theirs, and Shift+right-click still gives the browser's menu.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ClipboardPaste,
  Copy,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  RotateCw,
  Scissors,
  Search,
  Sparkles,
  SquareArrowOutUpRight,
  TextSelect,
} from "lucide-react";
import { RadialMenu, type RadialIconComponent, type RadialMenuItem } from "@/components/radial-menu";
import { runNotesAction } from "@/lib/sidebar-slot";
import { navigate } from "@/lib/router";
import { canOpenWindows, openNewWindow } from "@/lib/window-store";
import { getPluginCommands, type PluginCommand } from "@/lib/plugins";
import { t } from "@/lib/i18n";

export interface EditorContextMenuHelpers {
  mac: boolean;
  k(key: string): string;
  writeClip(text: string, html?: string): Promise<void>;
  readClip(): Promise<{ text: string; html: string | null }>;
  newWindowItem?: RadialMenuItem;
}

export interface AppContextExtraItem {
  label: string;
  shortLabel?: string;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  iconKind?: "show" | "hide" | "sparkles";
  onSelect(): void;
}

type EditorContextMenuProvider = (
  editor: unknown,
  x: number,
  y: number,
  helpers: EditorContextMenuHelpers,
) => RadialMenuItem[];

let editorContextMenuProvider: EditorContextMenuProvider | null = null;

/** Registered lazily when NoteEditor loads so AppContextMenu never pulls TipTap/ProseMirror into startup. */
export function registerEditorContextMenu(provider: EditorContextMenuProvider) {
  editorContextMenuProvider = provider;
}

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const k = (key: string) => (mac ? `⌘${key}` : `Ctrl+${key}`);
type Mode = "open" | "rail" | "none";

const IGNORED_CONTEXT_SELECTOR = [
  ".excalidraw",
  "iframe",
  "[data-point-menu]",
  "[data-radial-menu]",
  "[data-radix-popper-content-wrapper]",
].join(", ");

const LOCAL_CONTEXT_OWNER_SELECTOR = [
  IGNORED_CONTEXT_SELECTOR,
  '[data-slot="context-menu-trigger"]',
  "[data-minimi]",
  "[data-agent-launcher]",
  "[data-agent-speak]",
  "[data-tab-group]",
  'button[aria-label="Voice dictation"]',
  'li[data-type="taskItem"] input[type="checkbox"]',
  ".cm-md-check",
].join(", ");

const HOLD_OPEN_MS = 140;
const HOLD_DRAG_PX = 18;

/** Another Etude window, on the same screen this one shows (the Notebook starts empty there, with a New tab). */
const newWindowItem = (path: string): RadialMenuItem => ({
  id: "new-window",
  label: t("shell.context.newWindow"),
  shortLabel: "Window",
  icon: AppWindow,
  hint: "etudeDesktop" in globalThis ? (mac ? "⌘⇧N" : "Ctrl+Shift+N") : undefined,
  onSelect: () => openNewWindow(path === "/notes" ? "/notes" : path + location.search),
});

/** Presses a shortcut for whoever owns it on this screen (⌘K is a different finder on different pages). */
const press = (key: string) =>
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, ctrlKey: !mac, metaKey: mac, bubbles: true }),
  );

async function writeClip(text: string, html?: string) {
  try {
    if (html && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
    } else await navigator.clipboard.writeText(text);
  } catch {}
}

async function readClip(): Promise<{ text: string; html: string | null }> {
  try {
    const items = await navigator.clipboard.read();
    let html: string | null = null;
    let text = "";
    for (const it of items) {
      if (it.types.includes("text/html")) html = await (await it.getType("text/html")).text();
      if (it.types.includes("text/plain")) text = await (await it.getType("text/plain")).text();
    }
    return { text, html };
  } catch {
    try {
      return { text: await navigator.clipboard.readText(), html: null };
    } catch {
      return { text: "", html: null };
    }
  }
}

function fieldItems(el: HTMLInputElement | HTMLTextAreaElement): RadialMenuItem[] {
  const a = el.selectionStart ?? 0;
  const b = el.selectionEnd ?? 0;
  const picked = el.value.slice(a, b);
  const back = () => (el.focus(), el.setSelectionRange(a, b));
  const ro = el.readOnly || el.disabled;
  // 4 cardinal slices clockwise from 12:00 N: Copy, Paste, Select all, Cut.
  return [
    {
      id: "field-copy",
      label: t("shell.context.copy"),
      shortLabel: "Copy",
      icon: Copy,
      hint: k("C"),
      disabled: !picked,
      onSelect: async () => (await writeClip(picked), back()),
    },
    {
      id: "field-paste",
      label: t("shell.context.paste"),
      shortLabel: "Paste",
      icon: ClipboardPaste,
      hint: k("V"),
      disabled: ro,
      onSelect: async () => {
        const { text } = await readClip();
        back();
        if (text) {
          document.execCommand("insertText", false, el instanceof HTMLInputElement ? text.replace(/\r?\n/g, " ") : text);
        }
      },
    },
    {
      id: "field-select-all",
      label: t("shell.context.selectAll"),
      shortLabel: "Select all",
      icon: TextSelect,
      hint: k("A"),
      onSelect: () => (el.focus(), el.select()),
    },
    {
      id: "field-cut",
      label: t("shell.context.cut"),
      shortLabel: "Cut",
      icon: Scissors,
      hint: k("X"),
      disabled: !picked || ro,
      onSelect: async () => (await writeClip(picked), back(), document.execCommand("delete")),
    },
  ];
}

function buildPluginItems(cmds: PluginCommand[]): RadialMenuItem[] {
  const parsed = cmds.map((cmd) => {
    let group = cmd.pluginName?.trim() || undefined;
    let action = cmd.label.trim();
    const sepIdx = action.indexOf(": ");
    if (sepIdx > 0) {
      const prefix = action.slice(0, sepIdx).trim();
      const rest = action.slice(sepIdx + 2).trim();
      if (!group) {
        group = prefix;
        action = rest || action;
      } else if (prefix.toLowerCase() === group.toLowerCase()) {
        action = rest || action;
      }
    }
    return { cmd, group, action };
  });

  const groupCounts = new Map<string, number>();
  for (const p of parsed) {
    if (!p.group) continue;
    const key = p.group.toLowerCase();
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }

  return parsed.map(({ cmd, group, action }) => {
    const count = group ? (groupCounts.get(group.toLowerCase()) ?? 0) : 0;
    const shortLabel = count === 1 && group ? group : action;
    return {
      id: `plugin-${cmd.pluginId}-${cmd.id}`,
      label: action,
      shortLabel,
      group,
      icon: Puzzle,
      hint: cmd.shortcut,
      onSelect: cmd.run,
    };
  });
}

function extraIcon(kind?: AppContextExtraItem["iconKind"]): RadialIconComponent {
  if (kind === "show") return Eye;
  if (kind === "hide") return EyeOff;
  return Sparkles;
}

function buildExtraItems(items: AppContextExtraItem[]): RadialMenuItem[] {
  return items.map((item, idx) => ({
    id: `extra-${idx}-${item.label}`,
    label: item.label,
    shortLabel: item.shortLabel ?? item.label,
    icon: extraIcon(item.iconKind),
    hint: item.hint,
    disabled: item.disabled,
    danger: item.danger,
    onSelect: item.onSelect,
  }));
}

function makeOverflowSlice(
  overflow: RadialMenuItem[],
  pluginsOnly: boolean,
): RadialMenuItem | null {
  if (overflow.length === 0) return null;
  if (overflow.length === 1) return overflow[0];
  return {
    id: pluginsOnly ? "plugins-sub" : "more-sub",
    label: pluginsOnly ? "Plugins" : "More",
    shortLabel: pluginsOnly ? "Plugins" : "More",
    icon: pluginsOnly ? Puzzle : Ellipsis,
    children: overflow,
  };
}

interface BuiltContext {
  contextLabel: string;
  items: RadialMenuItem[];
}

interface LiveProps {
  path: string;
  sidebar: Mode | null;
  onSidebar(m: Mode): void;
  extra?: (x: number, y: number) => AppContextExtraItem[];
}

function buildRadialContext(el: Element, x: number, y: number, props: LiveProps): BuiltContext | null {
  const { path, sidebar, onSidebar, extra } = props;
  const link = el.closest<HTMLAnchorElement>("a[href]");
  const img = el.closest<HTMLImageElement>("img");
  const pm = el.closest<HTMLElement>(".ProseMirror") as (HTMLElement & { editor?: unknown }) | null;
  const field = el.closest<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), textarea",
  );

  const linkImgItems: RadialMenuItem[] = [];
  if (link && img?.src) {
    const href = link.href;
    const inside = new URL(href, location.href).origin === location.origin;
    linkImgItems.push(
      {
        id: "open-link",
        label: t("shell.context.openLink"),
        shortLabel: "Open link",
        icon: ExternalLink,
        onSelect: () =>
          inside
            ? navigate(new URL(href).pathname + new URL(href).search, { top: true })
            : void window.open(href, "_blank", "noopener"),
      },
      {
        id: "open-link-tab",
        label: t("shell.sidebar.menu.openNewTab"),
        shortLabel: "New tab",
        icon: SquareArrowOutUpRight,
        onSelect: () => void window.open(href, "_blank", "noopener"),
      },
      {
        id: "copy-link",
        label: t("shell.context.copyLinkAddress"),
        shortLabel: "Copy link",
        icon: Link2,
        onSelect: () => void writeClip(href),
      },
      {
        id: "open-image",
        label: t("shell.context.openPictureNewTab"),
        shortLabel: "Open image",
        icon: ImageIcon,
        onSelect: () => void window.open(img.src, "_blank", "noopener"),
      },
      {
        id: "copy-image",
        label: t("shell.context.copyPictureAddress"),
        shortLabel: "Copy image",
        icon: Copy,
        onSelect: () => void writeClip(img.src),
      },
    );
  } else if (link) {
    const href = link.href;
    const inside = new URL(href, location.href).origin === location.origin;
    linkImgItems.push(
      {
        id: "open-link",
        label: t("shell.context.openLink"),
        shortLabel: "Open",
        icon: ExternalLink,
        onSelect: () =>
          inside
            ? navigate(new URL(href).pathname + new URL(href).search, { top: true })
            : void window.open(href, "_blank", "noopener"),
      },
      {
        id: "open-link-tab",
        label: t("shell.sidebar.menu.openNewTab"),
        shortLabel: "New tab",
        icon: SquareArrowOutUpRight,
        onSelect: () => void window.open(href, "_blank", "noopener"),
      },
      {
        id: "copy-link",
        label: t("shell.context.copyLinkAddress"),
        shortLabel: "Copy link",
        icon: Link2,
        onSelect: () => void writeClip(href),
      },
    );
  } else if (img?.src) {
    linkImgItems.push(
      {
        id: "open-image",
        label: t("shell.context.openPictureNewTab"),
        shortLabel: "Open",
        icon: ExternalLink,
        onSelect: () => void window.open(img.src, "_blank", "noopener"),
      },
      {
        id: "copy-image",
        label: t("shell.context.copyPictureAddress"),
        shortLabel: "Copy URL",
        icon: ImageIcon,
        onSelect: () => void writeClip(img.src),
      },
    );
  }

  const winItem = canOpenWindows() ? newWindowItem(path) : undefined;

  // Notebook ProseMirror editor
  if (pm?.editor && pm.isContentEditable && editorContextMenuProvider) {
    const editorItems = editorContextMenuProvider(pm.editor, x, y, {
      mac,
      k,
      writeClip,
      readClip,
      newWindowItem: winItem,
    });
    if (linkImgItems.length > 0 && editorItems.length > 0) {
      const editorSub: RadialMenuItem = {
        id: "editor-sub",
        label: "Editor",
        shortLabel: "Editor",
        icon: FileText,
        children: editorItems,
      };
      const southIndex = Math.floor((linkImgItems.length + 1) / 2);
      return {
        contextLabel: link ? "Link" : "Image",
        items: [...linkImgItems.slice(0, southIndex), editorSub, ...linkImgItems.slice(southIndex)],
      };
    }
    if (editorItems.length > 0) {
      return { contextLabel: "Note", items: editorItems };
    }
  }

  // Text input / textarea
  if (field) {
    const fItems = fieldItems(field);
    if (linkImgItems.length > 0) {
      const textSub: RadialMenuItem = {
        id: "text-sub",
        label: "Text",
        shortLabel: "Text",
        icon: FileText,
        children: fItems,
      };
      const southIndex = Math.floor((linkImgItems.length + 1) / 2);
      return {
        contextLabel: link ? "Link" : "Image",
        items: [...linkImgItems.slice(0, southIndex), textSub, ...linkImgItems.slice(southIndex)],
      };
    }
    return { contextLabel: "Text", items: fItems };
  }

  // Standalone link / image
  if (linkImgItems.length > 0) {
    return { contextLabel: link ? "Link" : "Image", items: linkImgItems };
  }

  // Default / Page context
  const picked = getSelection()?.toString() ?? "";
  const hasPicked = picked.trim().length > 0;

  const findSlice: RadialMenuItem = {
    id: "find",
    label: path === "/notes" ? t("shell.context.findPage") : t("shell.context.findDeck"),
    shortLabel: "Find",
    icon: Search,
    hint: k("K"),
    onSelect: () => press("k"),
  };

  const notesSlice: RadialMenuItem =
    path === "/notes"
      ? {
          id: "new-page",
          label: t("shell.sidebar.notes.newPage"),
          shortLabel: "New page",
          icon: FilePlus2,
          hint: mac ? "⌘⌥N" : "Ctrl+Alt+N",
          onSelect: () => void runNotesAction("new"),
        }
      : {
          id: "open-notes",
          label: t("shell.context.openNotebook"),
          shortLabel: "Notes",
          icon: BookOpen,
          onSelect: () => navigate("/notes", { top: true }),
        };

  const forwardSlice: RadialMenuItem = {
    id: "forward",
    label: t("shell.context.forward"),
    shortLabel: "Forward",
    icon: ArrowRight,
    hint: mac ? "⌘]" : "Alt+→",
    onSelect: () => history.forward(),
  };

  const backSlice: RadialMenuItem = {
    id: "back",
    label: t("shell.context.back"),
    shortLabel: "Back",
    icon: ArrowLeft,
    hint: mac ? "⌘[" : "Alt+←",
    disabled: history.length < 2,
    onSelect: () => history.back(),
  };

  const reloadSlice: RadialMenuItem = {
    id: "reload",
    label: t("shell.context.reload"),
    shortLabel: "Reload",
    icon: RotateCw,
    hint: k("R"),
    onSelect: () => location.reload(),
  };

  const sidebarSlice: RadialMenuItem | null =
    sidebar !== null
      ? {
          id: "sidebar",
          label: sidebar === "none" ? t("shell.context.openSidebar") : t("shell.context.hideSidebar"),
          shortLabel: "Sidebar",
          icon: sidebar === "none" ? PanelLeftOpen : PanelLeftClose,
          hint: k("<"),
          onSelect: () => onSidebar(sidebar === "none" ? "rail" : "none"),
        }
      : null;

  const pluginItems = buildPluginItems(getPluginCommands().filter((c) => c.contextMenu));
  const extraItems = buildExtraItems(extra?.(x, y) ?? []);

  if (hasPicked) {
    const copySlice: RadialMenuItem = {
      id: "page-copy",
      label: t("shell.context.copy"),
      shortLabel: "Copy",
      icon: Copy,
      hint: k("C"),
      onSelect: () => void writeClip(picked),
    };
    const overflowPool = [...(winItem ? [winItem] : []), ...pluginItems, ...extraItems];
    const overflowSlice = makeOverflowSlice(overflowPool, !winItem && extraItems.length === 0 && pluginItems.length > 0);
    const items: RadialMenuItem[] = [copySlice, findSlice, forwardSlice, notesSlice];
    if (overflowSlice) items.push(overflowSlice);
    if (sidebarSlice) items.push(sidebarSlice);
    items.push(backSlice, reloadSlice);
    return { contextLabel: "Page", items };
  }

  const overflowPool = [...pluginItems, ...extraItems];
  const overflowSlice = makeOverflowSlice(overflowPool, extraItems.length === 0 && pluginItems.length > 0);
  const items: RadialMenuItem[] = [findSlice, notesSlice, forwardSlice];
  if (winItem) items.push(winItem);
  if (overflowSlice) items.push(overflowSlice);
  if (sidebarSlice) items.push(sidebarSlice);
  items.push(backSlice, reloadSlice);

  return { contextLabel: "Page", items };
}

interface RadialSession {
  sessionId: number;
  x: number;
  y: number;
  contextLabel: string;
  items: RadialMenuItem[];
  initialRightHeld: boolean;
  openedAt: number;
  initialPointer: { x: number; y: number } | null;
}

export function AppContextMenu({
  path,
  sidebar,
  onSidebar,
  extra,
}: {
  path: string;
  sidebar: Mode | null;
  onSidebar(m: Mode): void;
  extra?: (x: number, y: number) => AppContextExtraItem[];
}) {
  const [menu, setMenu] = useState<RadialSession | null>(null);
  const liveRef = useRef<LiveProps>({ path, sidebar, onSidebar, extra });
  liveRef.current = { path, sidebar, onSidebar, extra };

  const handleClose = useCallback(() => setMenu(null), []);

  useEffect(() => {
    let sessionSeq = 1;
    let pending: {
      target: Element;
      x: number;
      y: number;
      curX: number;
      curY: number;
      startedAt: number;
      timer: number;
    } | null = null;
    let suppressNextContextMenu = false;
    let suppressClearTimer: number | null = null;
    let moveListening = false;
    let upCancelListening = false;

    const detachMove = () => {
      if (!moveListening) return;
      moveListening = false;
      window.removeEventListener("pointermove", onPointerMove, true);
    };

    const detachUpCancel = () => {
      if (!upCancelListening) return;
      upCancelListening = false;
      window.removeEventListener("pointerup", onPointerUpOrCancel, true);
      window.removeEventListener("pointercancel", onPointerUpOrCancel, true);
    };

    const maybeDetachUpCancel = () => {
      if (!pending && !suppressNextContextMenu) detachUpCancel();
    };

    const clearSuppress = () => {
      suppressNextContextMenu = false;
      if (suppressClearTimer !== null) {
        window.clearTimeout(suppressClearTimer);
        suppressClearTimer = null;
      }
      maybeDetachUpCancel();
    };

    const clearPending = () => {
      detachMove();
      if (pending) {
        window.clearTimeout(pending.timer);
        pending = null;
      }
      maybeDetachUpCancel();
    };

    const openFromHold = () => {
      if (!pending) return;
      const p = pending;
      clearPending();
      const built = buildRadialContext(p.target, p.x, p.y, liveRef.current);
      if (!built) return;
      clearSuppress();
      suppressNextContextMenu = true;
      if (!upCancelListening) {
        upCancelListening = true;
        window.addEventListener("pointerup", onPointerUpOrCancel, true);
        window.addEventListener("pointercancel", onPointerUpOrCancel, true);
      }
      setMenu({
        sessionId: sessionSeq++,
        x: p.x,
        y: p.y,
        contextLabel: built.contextLabel,
        items: built.items,
        initialRightHeld: true,
        openedAt: p.startedAt,
        initialPointer: { x: p.curX, y: p.curY },
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 2) return;
      clearPending();
      clearSuppress();
      if (e.shiftKey) {
        setMenu(null);
        return;
      }
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (el.closest("[data-radial-menu]")) return;
      if (el.closest(LOCAL_CONTEXT_OWNER_SELECTOR)) {
        setMenu(null);
        return;
      }
      pending = {
        target: el,
        x: e.clientX,
        y: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        startedAt: performance.now(),
        timer: window.setTimeout(openFromHold, HOLD_OPEN_MS),
      };
      if (!moveListening) {
        moveListening = true;
        window.addEventListener("pointermove", onPointerMove, true);
      }
      if (!upCancelListening) {
        upCancelListening = true;
        window.addEventListener("pointerup", onPointerUpOrCancel, true);
        window.addEventListener("pointercancel", onPointerUpOrCancel, true);
      }
    };

    function onPointerMove(e: PointerEvent) {
      if (!pending) return;
      pending.curX = e.clientX;
      pending.curY = e.clientY;
      if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) >= HOLD_DRAG_PX) {
        openFromHold();
      }
    }

    function onPointerUpOrCancel(e: PointerEvent) {
      if (e.type === "pointerup" && e.button !== 2) return;
      clearPending();
      if (suppressNextContextMenu && suppressClearTimer === null) {
        suppressClearTimer = window.setTimeout(() => {
          suppressClearTimer = null;
          clearSuppress();
        }, 250);
      }
    }

    const onContextMenu = (e: MouseEvent) => {
      if (suppressNextContextMenu) {
        e.preventDefault();
        clearSuppress();
        return;
      }
      clearPending();
      // Someone closer already handled it (a deck row, the Notebook's tree, Minimi), or Shift for the browser's own.
      if (e.defaultPrevented || e.shiftKey) {
        setMenu(null);
        return;
      }
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (el.closest(IGNORED_CONTEXT_SELECTOR)) return;

      const built = buildRadialContext(el, e.clientX, e.clientY, liveRef.current);
      if (!built) {
        setMenu(null);
        return;
      }
      e.preventDefault();
      const rightHeldNow = (e.buttons & 2) !== 0;
      setMenu({
        sessionId: sessionSeq++,
        x: e.clientX,
        y: e.clientY,
        contextLabel: built.contextLabel,
        items: built.items,
        initialRightHeld: rightHeldNow,
        openedAt: performance.now(),
        initialPointer: null,
      });
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    // Bubble phase on the window: menus inside the app (Radix, Minimi) have had their turn and marked the event.
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      clearPending();
      clearSuppress();
      detachMove();
      detachUpCancel();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  return (
    <RadialMenu
      open={Boolean(menu)}
      sessionId={menu?.sessionId ?? 0}
      x={menu?.x ?? 0}
      y={menu?.y ?? 0}
      contextLabel={menu?.contextLabel ?? "Page"}
      items={menu?.items ?? []}
      initialRightHeld={menu?.initialRightHeld ?? false}
      openedAt={menu?.openedAt}
      initialPointer={menu?.initialPointer ?? null}
      onClose={handleClose}
    />
  );
}
