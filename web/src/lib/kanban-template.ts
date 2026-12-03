type Template = "basic" | "week" | "empty";
type Translator = (key: string) => string;

/** Names are chosen once when a board is created; later locale changes never rename its columns. */
export function localizedKanbanBoard(template: Template, t: Translator) {
  const names = template === "basic"
    ? ["todo", "doing", "done"]
    : template === "week"
      ? ["monday", "tuesday", "wednesday", "thursday", "friday", "weekend"]
      : [];
  const basicColors = ["grey", "gold", "green"] as const;
  return {
    type: "kanban" as const,
    version: 1 as const,
    columns: names.map((name, i) => ({
      id: (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, "").slice(0, 8),
      name: t(`notes.editor.kanban.column.${name}`),
      color: template === "basic" ? basicColors[i] : i === 5 ? "purple" as const : "blue" as const,
      limit: null,
      done: template === "basic" && i === 2,
      cards: [],
    })),
    cards: {},
    labels: [],
    archived: [],
  };
}
