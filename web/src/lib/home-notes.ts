export type HomeRecentItem =
  | {
      kind: "deck";
      id: string;
      name: string;
      leaf: string;
      icon: string | null;
      due: number;
      cards: number;
      progressPct: number;
      estimatedMinutes: number;
      mode?: "study" | "watch";
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "course";
      id: string;
      title: string;
      progressLabel: string;
      progressPct: number;
      updatedAt: string;
    }
  | {
      kind: "page" | "database";
      id: string;
      title: string;
      icon: string | null;
      heading?: string | null;
      excerpt: string;
      mathPreview?: string | null;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "canvas";
      id: string;
      title: string;
      icon: string | null;
      itemCount: number;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "pdf";
      id: string;
      title: string;
      currentPage: number;
      totalPages: number | null;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "chat";
      id: string;
      title: string;
      preview: string;
      createdCardsCount?: number;
      updatedAt: string;
      createdToday?: boolean;
    };

type Preview = Extract<HomeRecentItem, { kind: "page" | "database" | "canvas" | "pdf" }>;
type Pin = { id: string; title: string; kind?: string; updated: string };

export interface HomeNote {
  id: string;
  title: string;
  kind: string;
  updated: string;
  pinned: boolean;
  preview?: Preview;
}

function recentPreviews(items: HomeRecentItem[]) {
  return items.filter((item): item is Preview =>
    item.kind === "page" || item.kind === "database" || item.kind === "canvas" || item.kind === "pdf",
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// Keep room for the dwell-ranked notes even when there are many pins.
export function homeNotes(pins: Pin[], items: HomeRecentItem[], expanded: boolean) {
  const recent = recentPreviews(items);
  const pinnedIds = new Set(pins.map((pin) => pin.id));
  const unpinned = recent.filter((item) => !pinnedIds.has(item.id));
  const visiblePins = expanded ? pins : pins.slice(0, Math.max(0, 4 - unpinned.length));
  const notes: HomeNote[] = visiblePins.map((pin) => {
    const preview = recent.find((item) => item.id === pin.id);
    return {
      id: pin.id, kind: pin.kind ?? "page", title: pin.title || preview?.title || "",
      updated: pin.updated, pinned: true, preview,
    };
  });
  for (const item of unpinned) {
    notes.push({ id: item.id, kind: item.kind, title: item.title, updated: item.updatedAt, pinned: false, preview: item });
  }
  return { notes, hidden: pins.length - visiblePins.length };
}

type SummaryNote = Pin & { kind: Preview["kind"]; icon: string | null };

/** Home ranks at most two recent notes. Fill the remaining places from Notebook's last opened pages. */
export function homeShelfNotes<T extends Pin>(pins: T[], items: HomeRecentItem[], recent: T[], limit = 12) {
  const byId = new Map(recent.map((n) => [n.id, n]));
  const shelf = new Map<string, T | SummaryNote>(pins.map((n) => [n.id, n]));
  for (const preview of recentPreviews(items)) {
    if (shelf.has(preview.id)) continue;
    shelf.set(preview.id, byId.get(preview.id) ?? {
      id: preview.id, title: preview.title, kind: preview.kind, updated: preview.updatedAt,
      icon: preview.kind === "pdf" ? null : preview.icon,
    });
  }
  for (const n of recent) {
    if (!shelf.has(n.id)) shelf.set(n.id, n);
  }
  return [...shelf.values()].slice(0, limit);
}
