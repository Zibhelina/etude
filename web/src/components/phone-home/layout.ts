

export type PhoneHomeModuleId = "flashcards" | "agenda" | "notebook" | "etudex" | "capture";
export type PhoneHomeModuleSize = "full" | "compact";

export type PhoneHomeFlashcardsView = "carousel" | "list" | "compact";
export type PhoneHomeAgendaView = "week" | "ring" | "month" | "activities";
export type PhoneHomeNotebookView = "cards" | "list" | "expanded";
export type PhoneHomeEtudexView = "bar" | "starters" | "minimal";
export type PhoneHomeCaptureView = "grid" | "pills";

export type PhoneHomeModuleView =
  | PhoneHomeFlashcardsView
  | PhoneHomeAgendaView
  | PhoneHomeNotebookView
  | PhoneHomeEtudexView
  | PhoneHomeCaptureView;

export interface PhoneHomeViewOption<V extends string = string> {
  id: V;
  /** i18n keys for the view name and its one-line hint. */
  label: string;
  hint: string;
}

export const PHONE_HOME_VIEW_OPTIONS: {
  flashcards: readonly PhoneHomeViewOption<PhoneHomeFlashcardsView>[];
  agenda: readonly PhoneHomeViewOption<PhoneHomeAgendaView>[];
  notebook: readonly PhoneHomeViewOption<PhoneHomeNotebookView>[];
  etudex: readonly PhoneHomeViewOption<PhoneHomeEtudexView>[];
  capture: readonly PhoneHomeViewOption<PhoneHomeCaptureView>[];
} = {
  flashcards: [
    { id: "carousel", label: "home.phone.view.carousel", hint: "home.phone.viewHint.carousel" },
    { id: "list", label: "home.phone.view.list", hint: "home.phone.viewHint.deckList" },
    { id: "compact", label: "home.phone.view.summary", hint: "home.phone.viewHint.summary" },
  ],
  agenda: [
    { id: "week", label: "home.phone.view.week", hint: "home.phone.viewHint.week" },
    { id: "ring", label: "home.phone.view.ring", hint: "home.phone.viewHint.ring" },
    { id: "month", label: "home.phone.view.month", hint: "home.phone.viewHint.month" },
    { id: "activities", label: "home.phone.view.activities", hint: "home.phone.viewHint.activities" },
  ],
  notebook: [
    { id: "cards", label: "home.phone.view.cards", hint: "home.phone.viewHint.cards" },
    { id: "list", label: "home.phone.view.list", hint: "home.phone.viewHint.noteList" },
    { id: "expanded", label: "home.phone.view.expanded", hint: "home.phone.viewHint.expanded" },
  ],
  etudex: [
    { id: "bar", label: "home.phone.view.askBar", hint: "home.phone.viewHint.askBar" },
    { id: "starters", label: "home.phone.view.starters", hint: "home.phone.viewHint.starters" },
    { id: "minimal", label: "home.phone.view.minimal", hint: "home.phone.viewHint.minimal" },
  ],
  capture: [
    { id: "grid", label: "home.phone.view.strip", hint: "home.phone.viewHint.strip" },
    { id: "pills", label: "home.phone.view.list", hint: "home.phone.viewHint.captureList" },
  ],
};

export interface PhoneHomeModule {
  id: PhoneHomeModuleId;
  enabled: boolean;
  size: PhoneHomeModuleSize;
  view: PhoneHomeModuleView;
}

const PHONE_HOME_LAYOUT_KEY = "etude.phone.homeModules.v2";

export const DEFAULT_PHONE_HOME_MODULES: PhoneHomeModule[] = [
  { id: "flashcards", enabled: true, size: "full", view: "carousel" },
  { id: "agenda", enabled: true, size: "full", view: "week" },
  { id: "notebook", enabled: true, size: "compact", view: "cards" },
  { id: "etudex", enabled: false, size: "compact", view: "bar" },
  { id: "capture", enabled: false, size: "compact", view: "grid" },
];

export function defaultViewForModule(id: PhoneHomeModuleId, size?: PhoneHomeModuleSize): PhoneHomeModuleView {
  if (id === "flashcards") return size === "compact" ? "compact" : "carousel";
  if (id === "agenda") return size === "compact" ? "activities" : "week";
  if (id === "notebook") return size === "full" ? "expanded" : "cards";
  if (id === "etudex") return size === "full" ? "starters" : "bar";
  return "grid";
}

export function sizeForModuleView(id: PhoneHomeModuleId, view: PhoneHomeModuleView): PhoneHomeModuleSize {
  if (id === "flashcards") return view === "carousel" ? "full" : "compact";
  if (id === "agenda") return view === "activities" ? "compact" : "full";
  if (id === "notebook") return view === "expanded" ? "full" : "compact";
  if (id === "etudex") return view === "starters" ? "full" : "compact";
  return "compact";
}

function normalizeViewForModule(
  id: PhoneHomeModuleId,
  rawView: unknown,
  size: PhoneHomeModuleSize,
): PhoneHomeModuleView {
  const allowed = PHONE_HOME_VIEW_OPTIONS[id] as readonly PhoneHomeViewOption[];
  if (typeof rawView === "string" && allowed.some((o) => o.id === rawView)) {
    return rawView as PhoneHomeModuleView;
  }
  return defaultViewForModule(id, size);
}

export function readPhoneHomeModules(): PhoneHomeModule[] {
  try {
    const raw = localStorage.getItem(PHONE_HOME_LAYOUT_KEY);
    if (!raw) return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
    const validIds = new Set<PhoneHomeModuleId>(DEFAULT_PHONE_HOME_MODULES.map((m) => m.id));
    const seen = new Set<PhoneHomeModuleId>();
    const result: PhoneHomeModule[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { id?: unknown; enabled?: unknown; size?: unknown; view?: unknown };
      const id = rec.id as PhoneHomeModuleId;
      if (!validIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      const rawSize: PhoneHomeModuleSize = rec.size === "full" ? "full" : "compact";
      const view = normalizeViewForModule(id, rec.view, rawSize);
      result.push({
        id,
        enabled: Boolean(rec.enabled),
        view,
        size: sizeForModuleView(id, view),
      });
    }
    for (const fallback of DEFAULT_PHONE_HOME_MODULES) {
      if (!seen.has(fallback.id)) result.push({ ...fallback });
    }
    return result;
  } catch {
    return DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
  }
}

export function writePhoneHomeModules(modules: PhoneHomeModule[]): void {
  try {
    localStorage.setItem(PHONE_HOME_LAYOUT_KEY, JSON.stringify(modules));
  } catch {
    // Ignore storage errors in restricted frames.
  }
}
