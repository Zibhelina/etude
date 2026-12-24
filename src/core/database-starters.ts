import {
  type DatabaseDoc, type DatabaseProperty, type DatabaseStarter, type DatabaseView, DEFAULT_LAYOUTS, option, STARTERS, statuses,
} from "./database-types.ts";
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";

export function emptyDatabase(starter: DatabaseStarter = "blank"): DatabaseDoc {
  const properties: DatabaseProperty[] = [{ id: "title", type: "title", name: "Title" }];
  const status: DatabaseProperty = { id: "status", type: "status", name: "Status", options: statuses() };
  const date = (id: string, name: string): DatabaseProperty => ({ id, type: "date", name });
  const text = (id: string, name: string): DatabaseProperty => ({ id, type: "text", name });
  const choices = (id: string, name: string, labels: string[]): DatabaseProperty => ({
    id, type: "select", name, options: labels.map((label, i) => option(label.toLowerCase(), label, ["green", "gold", "red", "blue"][i])),
  });
  const notes = { ...text("notes", "Notes"), wrap: true };
  switch (starter) {
    case "blank":
      properties.push(status, { id: "tags", name: "Tags", type: "multi_select", options: [] }, date("date", "Date"));
      break;
    case "tasks":
      properties.push(status, choices("priority", "Priority", ["Low", "Medium", "High"]), date("due", "Due date"),
        { id: "progress", type: "number", name: "Progress", format: "percent", display: "bar", max: 100 },
        { id: "estimate", type: "number", name: "Estimate" }, { id: "done", type: "checkbox", name: "Done" }, notes);
      break;
    case "study":
      properties.push(text("course", "Course"), status, date("exam", "Exam date"),
        { id: "mastery", type: "number", name: "Mastery", format: "percent", display: "ring", max: 100 },
        choices("difficulty", "Difficulty", ["Easy", "Moderate", "Hard"]), notes, { id: "resources", name: "Resources", type: "url" });
      break;
    case "reading":
      properties.push(text("author", "Author"), choices("type", "Type", ["Book", "Article", "Video", "Podcast"]), status,
        { id: "rating", type: "number", name: "Rating", format: "integer", max: 5 }, date("finished", "Finished date"),
        { id: "url", type: "url", name: "URL" }, notes);
      break;
    case "habit":
      properties.push(status, choices("category", "Category", ["Trial", "Control"]), { id: "score", name: "Score", type: "number" },
        date("date", "Date"), { id: "baseline", name: "Baseline", type: "number" },
        { id: "delta", name: "Delta", type: "formula", formula: 'if(empty(prop("score")), null, prop("score") - coalesce(prop("baseline"), 0))' }, text("findings", "Findings"));
      break;
    default:
      throw new EtudeError(`choose a database starter: ${STARTERS.join(", ")}`);
  }
  const views: DatabaseView[] = DEFAULT_LAYOUTS.map((layout) => ({
    id: layout, name: layout[0].toUpperCase() + layout.slice(1), layout,
    ...(layout === "board" && { group: { propertyId: status.id } }),
    ...(layout === "gallery" && { preview: "content" }),
    ...(layout === "calendar" || layout === "timeline" ? { dateId: properties.find((p) => p.type === "date")!.id } : {}),
    ...(["board", "gallery", "list", "timeline"].includes(layout) && { hidden: properties.slice(4).map((p) => p.id) }),
  }));
  return { type: "database", version: 1, description: "", properties, rows: [], views, templates: [], activeViewId: views[0].id, nextUniqueId: 1 };
}

export const blankPage = (): DocNode => ({ type: "doc", content: [] });
