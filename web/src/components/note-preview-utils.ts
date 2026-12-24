// Lightweight note-preview utilities shared across Home, DesktopNotes, HomeShelf, and NoteStart
// without pulling KaTeX, CodeMirror, Tiptap, Excalidraw, or PDF.js into the initial boot bundle.
import { createElement, useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import {
  AppWindow,
  ArrowUpRight,
  Code2,
  Copy,
  Database,
  FileCode2,
  FileText,
  Folder,
  Pin,
  PinOff,
  SquareKanban,
} from "lucide-react";
import { toast } from "sonner";
import { api, type NotePreview, type NoteSummary } from "@/lib/api";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { NoteIcon } from "@/editor/note-icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { canOpenWindows, openNewWindow } from "@/lib/window-store";
import { withBase } from "@/lib/router";
import { usePhone } from "@/lib/phone";

export type PreviewNote = Pick<NoteSummary, "id" | "kind" | "icon" | "title" | "updated" | "opened" | "pinned"> & {
  children?: number;
};

const fallbackIcon = (n: { kind?: string }) => (n.kind === "canvas" ? "🎨" : n.kind === "pdf" ? "📕" : "📄");

export function noteDisplay(n: { title: string; kind?: string }): string {
  return (
    n.title.trim() ||
    (n.kind === "folder"
      ? t("notes.untitled.folder")
      : n.kind === "canvas"
        ? t("notes.untitled.canvas")
        : n.kind === "pdf"
          ? t("notes.untitled.pdf")
          : n.kind === "file"
            ? t("notes.untitled.file")
            : n.kind === "web"
              ? t("notes.untitled.web")
              : n.kind === "database"
                ? t("notes.untitled.database")
                : n.kind === "kanban"
                  ? t("notes.untitled.kanban")
                  : t("notes.untitled.page"))
  );
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return t("notes.time.justNow");
  if (m < 60) return t("notes.time.minutesAgo", { count: m, n: fmtNumber(m) });
  const h = Math.round(m / 60);
  if (h < 24) return t("notes.time.hoursAgo", { count: h, n: fmtNumber(h) });
  const d = Math.round(h / 24);
  if (d === 1) return t("notes.time.yesterday");
  if (d < 30) return t("notes.time.daysAgo", { count: d, n: fmtNumber(d) });
  return fmtDate(ts, {
    month: "short",
    day: "numeric",
    year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

export function KindIcon({ n, size = 18 }: { n: PreviewNote; size?: number }) {
  if (!n.icon && (!n.kind || n.kind === "page" || n.kind === "pdf")) {
    return createElement(FileText, { size: size - 2, strokeWidth: 1.65 });
  }
  if (n.kind === "folder" && !n.icon) {
    return createElement(Folder, { style: { width: size - 2, height: size - 2 } });
  }
  if (n.kind === "file" && !n.icon) {
    return createElement(FileCode2, { style: { width: size - 2, height: size - 2 } });
  }
  if (n.kind === "web" && !n.icon) {
    return createElement(Code2, { style: { width: size - 2, height: size - 2 } });
  }
  if (n.kind === "database" && !n.icon) {
    return createElement(Database, { size: size - 2 });
  }
  if (n.kind === "kanban" && !n.icon) {
    return createElement(SquareKanban, { style: { width: size - 2, height: size - 2 } });
  }
  return createElement(NoteIcon, { icon: n.icon, size, fallback: fallbackIcon(n) });
}

export function useNotePreviews(want: PreviewNote[]) {
  const key = want.map((n) => `${n.id}@${n.updated}`).join(",");
  const [previews, setPreviews] = useState<Map<string, NotePreview>>(new Map());
  useEffect(() => {
    if (!want.length) return;
    let live = true;
    void api.notePreviews(want.map((n) => n.id)).then(
      (ps) => live && setPreviews(new Map(ps.map((p) => [p.id, p]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [key]);
  return previews;
}

export interface NotePreviewCardFrameProps {
  children: ReactNode;
  note: PreviewNote;
  where?: string;
  dragProps?: Pick<HTMLAttributes<HTMLDivElement>, "draggable" | "onDragStart" | "onDragEnd">;
  onOpen(id: string, tab?: "new" | "background"): void;
  onPin(on: boolean): void;
  pinBusy?: boolean;
}

export function NotePreviewCardFrame({
  note,
  where,
  dragProps,
  onOpen,
  onPin,
  pinBusy,
  children,
}: NotePreviewCardFrameProps) {
  const { t: tr } = useI18n();
  const title = noteDisplay(note);
  const pinned = !!note.pinned;
  const phone = usePhone();
  const hint = [title, where, ago(note.opened ?? note.updated)].filter(Boolean).join(" · ");
  const path = withBase(`/notes?id=${encodeURIComponent(note.id)}`);
  const pinLabel = tr(pinned ? "notes.menu.unpin" : "notes.menu.pinToStart");
  const togglePin = () => onPin(!pinned);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(path, location.href).href);
      toast.success(tr("notes.database.copied"));
    } catch {
      toast.error(tr("settings.common.copyFailed"));
    }
  }
  return createElement(
    ContextMenu,
    { modal: false },
    createElement(
      ContextMenuTrigger,
      { asChild: true },
      createElement(
        "div",
        { className: "ns-card", "data-note": note.id, title: hint, ...dragProps },
        children,
        createElement("button", {
          type: "button",
          role: "link",
          className: "ns-open",
          "aria-haspopup": "menu",
          "aria-label": title,
          onClick: (e: React.MouseEvent<HTMLButtonElement>) => onOpen(note.id, e.ctrlKey || e.metaKey ? "new" : undefined),
          onMouseDown: (e: React.MouseEvent<HTMLButtonElement>) => e.button === 1 && e.preventDefault(),
          onAuxClick: (e: React.MouseEvent<HTMLButtonElement>) => e.button === 1 && onOpen(note.id, "background"),
        }),
        createElement(
          "button",
          {
            type: "button",
            className: cn("ns-pin", pinned && "is-on"),
            "aria-label": pinned ? tr("notes.start.unpinAria", { title }) : tr("notes.start.pinAria", { title }),
            "aria-pressed": pinned,
            disabled: pinBusy,
            title: pinLabel,
            onClick: togglePin,
          },
          createElement(Pin, { className: "size-[15px]", fill: pinned ? "currentColor" : "none" }),
        ),
      ),
    ),
    createElement(
      ContextMenuContent,
      {
        "data-ui": "compact-menu",
        "aria-label": title,
        className: "max-w-(--radix-context-menu-content-available-width)",
      } as React.ComponentProps<typeof ContextMenuContent> & { "data-ui": string },
      createElement(ContextMenuItem, { onSelect: () => onOpen(note.id) }, createElement(FileText), tr("notes.common.open")),
      !phone &&
        createElement(
          ContextMenuItem,
          { onSelect: () => onOpen(note.id, "new") },
          createElement(ArrowUpRight),
          tr("notes.menu.openInNewTab"),
        ),
      !phone &&
        canOpenWindows() &&
        createElement(
          ContextMenuItem,
          { onSelect: () => openNewWindow(path) },
          createElement(AppWindow),
          tr("notes.menu.openInNewWindow"),
        ),
      createElement(ContextMenuSeparator),
      createElement(
        ContextMenuItem,
        { disabled: pinBusy, onSelect: togglePin },
        pinned ? createElement(PinOff) : createElement(Pin),
        pinLabel,
      ),
      createElement(ContextMenuItem, { onSelect: () => void copyLink() }, createElement(Copy), tr("notes.database.copyLink")),
    ),
  );
}
