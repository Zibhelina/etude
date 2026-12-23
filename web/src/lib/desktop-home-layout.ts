export const sectionIds = ["deck", "notes", "agenda", "activity"] as const;
export type SectionId = typeof sectionIds[number];
export const views = {
  deck: ["covers", "list", "summary"],
  notes: ["both", "cards", "list"],
  agenda: ["week", "ring", "month", "schedule"],
  activity: [],
} as const;

type Views = { [K in Exclude<SectionId, "activity">]: typeof views[K][number] };
export type Layout = {
  sections: { id: SectionId; span: 1 | 2; hidden: boolean }[];
  views: Views;
};

export function preset(first: keyof Views, selected?: Views): Layout {
  return {
    sections: [first, ...sectionIds.filter(id => id !== first)].map(id => ({
      id, span: id === first || id === "activity" ? 2 : 1, hidden: id === "activity",
    })),
    views: selected ?? { deck: "covers", notes: "both", agenda: "week" },
  };
}

export const layoutKey = "etude.desktopHome.v1";

function readView<T extends string>(value: unknown, choices: readonly T[]): T {
  return choices.find(choice => choice === value) ?? choices[0];
}

export function readLayout(): Layout {
  const layout = preset("deck");
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) ?? "null");
    if (!saved) return layout;
    layout.views = {
      deck: readView(saved.views?.deck, views.deck),
      notes: readView(saved.views?.notes, views.notes),
      agenda: readView(saved.views?.agenda, views.agenda),
    };
    if (Array.isArray(saved.sections) && saved.sections.length === sectionIds.length &&
        sectionIds.every(id => saved.sections.some((s: Layout["sections"][number]) => s?.id === id))) {
      layout.sections = saved.sections.map(({ id, span, hidden }: Layout["sections"][number]) =>
        ({ id, span: span === 1 ? 1 : 2, hidden: hidden === true }));
    }
  } catch { /* Use defaults when device storage is unavailable. */ }
  return layout;
}

// The studio layout keeps widths in place when moving a section into a new slot.
export function moveSection(layout: Layout, from: SectionId, to: SectionId): Layout {
  const order = layout.sections.filter(s => !s.hidden).map(s => s.id);
  const a = order.indexOf(from), b = order.indexOf(to);
  if (a < 0 || b < 0 || a === b) return layout;
  order.splice(b, 0, ...order.splice(a, 1));
  let i = 0;
  return { ...layout, sections: layout.sections.map(s => s.hidden ? s : { ...s, id: order[i++] }) };
}
