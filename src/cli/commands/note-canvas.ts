// etude note canvas …: the elements on a drawing.
import { readFileSync } from "node:fs";
import { command, CliError, type CliValues, type Ctx, type FlagsOf } from "../registry.ts";
import { parseJson } from "../input.ts";
import { resolveNote } from "../../core/note-operations.ts";
import { addElement, applyCanvasOps, deleteElements, editElement, imageSize, listElements, type CanvasBatchOp, type ElementSpec, type ElementPatch } from "../../core/canvas-edit.ts";
import { saveNote } from "./note-shared.ts";

// ---------------------------------------------------------------- canvas elements

const canvasOf = (ctx: Ctx<{ canvas: string }>, ref = ctx.args.canvas) => {
  const n = resolveNote(ctx.e, ref);
  if (n.kind !== "canvas") throw new CliError(`"${n.title}" is a ${n.kind}, not a canvas`);
  return n;
};

const elementFlags = [
  { name: "x", type: "number", description: "Left edge (canvas units; the canvas grows to fit).", placeholder: "N" },
  { name: "y", type: "number", description: "Top edge.", placeholder: "N" },
  { name: "width", type: "number", description: "Width.", placeholder: "N" },
  { name: "height", type: "number", description: "Height.", placeholder: "N" },
  { name: "text", type: "string", description: "A text element's words, or the label inside a shape or on an arrow (a frame's name). `-` reads stdin." },
  { name: "color", type: "string", description: "Line and text colour: #rrggbb or black, gray, red, pink, grape, violet, indigo, blue, cyan, teal, green, lime, yellow, orange." },
  { name: "background", type: "string", description: "Fill: #rrggbb, transparent, or a name (the toolbar's light shade of it)." },
  { name: "fill", type: "string", description: "solid, hachure, cross-hatch or zigzag." },
  { name: "stroke-width", type: "number", description: "Line width (1 thin, 2, 4 bold).", placeholder: "N" },
  { name: "stroke-style", type: "string", description: "solid, dashed or dotted." },
  { name: "roughness", type: "number", description: "0 clean lines, 1 hand-drawn, 2 sketchy.", placeholder: "N" },
  { name: "opacity", type: "number", description: "0 to 100.", placeholder: "N" },
  { name: "font-size", type: "number", description: "Text size (20 by default).", placeholder: "N" },
  { name: "font", type: "string", description: "hand, normal or code." },
  { name: "align", type: "string", description: "left, center or right." },
  { name: "from", type: "string", description: "Arrows and lines: start at this element (it follows when the element moves).", placeholder: "ID" },
  { name: "to", type: "string", description: "Arrows and lines: end at this element.", placeholder: "ID" },
  { name: "points", type: "string", description: "Arrows and lines: the points it runs through, relative to x,y, as JSON ([[0,0],[120,40],[200,0]]).", placeholder: "JSON" },
  { name: "head", type: "string", description: "Arrows: arrow, triangle, dot, bar, or none." },
  { name: "link", type: "string", description: "A link it opens (a URL)." },
  { name: "frame", type: "string", description: "Put it inside this frame (id); empty to take it out.", placeholder: "ID" },
] as const;

function specOf(ctx: Ctx<CliValues, FlagsOf<typeof elementFlags>>): ElementSpec {
  const f = ctx.flags;
  const text = f.text === "-" ? ctx.stdin() : f.text;
  const raw: unknown = f.points !== undefined ? parseJson(f.points, "--points") : undefined;
  const pair = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (raw !== undefined && (!Array.isArray(raw) || !raw.every(pair))) throw new CliError("points is a list of [x, y] pairs, two or more", "validation");
  const points: ElementSpec["points"] = raw;
  return {
    x: f.x, y: f.y, width: f.width, height: f.height, text, color: f.color, background: f.background, fill: f.fill as ElementSpec["fill"], strokeWidth: f["stroke-width"], strokeStyle: f["stroke-style"] as ElementSpec["strokeStyle"],
    roughness: f.roughness, opacity: f.opacity, fontSize: f["font-size"], font: f.font, align: f.align as ElementSpec["align"], from: f.from, to: f.to, points, head: f.head, link: f.link, frame: f.frame,
  };
}
function clean<T extends object>(o: T): T {
  for (const key in o) if (o[key] === undefined) delete o[key];
  return o;
}

export function registerNoteCanvas() {
  command({
    name: "note canvas",
    summary: "Every element on a canvas, back to front: id, type, box (x, y, width, height), its words (or its label), what an arrow connects, colours.",
    args: [{ name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true }],
    examples: ['etude note canvas "Study loop · canvas"'],
    output: "array of { id, type, x, y, width, height, text?, from?, to?, color?, background?, frame?, link? }",
    run: (ctx) => listElements(canvasOf(ctx).scene!),
  });

  command({
    name: "note canvas add",
    summary: "Draw on a canvas: a rectangle, ellipse, diamond, text, arrow, line, picture or frame. Shapes take a label with --text; arrows connect two elements with --from and --to.",
    args: [
      { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
      { name: "type", description: "rectangle, ellipse, diamond, text, arrow, line, image or frame.", required: true },
    ],
    flags: [...elementFlags, { name: "file", type: "string", description: "A picture (image): this file, copied into the collection's media.", placeholder: "PATH" }],
    writes: true,
    dryRun: true,
    examples: ['etude note canvas add Board rectangle --x 0 --y 0 --text "Encode" --background blue', 'etude note canvas add Board arrow --from k3Fh2 --to Qp81a --text "retrieve"', 'etude note canvas add Board text --x 0 --y -60 --text "The study loop" --font-size 28', "etude note canvas add Board image --file diagram.png --x 300 --y 0"],
    output: "{ id, label?, element } (element: the new one, as `note canvas list` shows it)",
    run(ctx) {
      const n = canvasOf(ctx);
      const spec = specOf(ctx);
      if (ctx.flags.file !== undefined) {
        if (ctx.args.type !== "image") throw new CliError("--file is for a picture (type image)");
        const m = ctx.e.importMedia(ctx.flags.file, { dryRun: ctx.dry });
        if (m.kind !== "image") throw new CliError(`${ctx.flags.file} isn't a picture`);
        let size = null;
        try {
          size = imageSize(readFileSync(ctx.flags.file.replace(/^~(?=\/)/, process.env.HOME ?? "~")));
        } catch {}
        spec.image = { media: m.file, mimeType: m.mime, ...(size ?? {}) };
      }
      const r = addElement(n.scene!, ctx.args.type, clean(spec));
      const saved = saveNote(ctx, n, { scene: r.scene });
      return { id: r.id, ...(r.label ? { label: r.label } : {}), element: listElements(saved.scene!).find((e) => e.id === r.id) };
    },
  });

  command({
    name: "note canvas edit",
    summary: "Change an element: its words, colours, size, place (--x/--y, or --dx/--dy to nudge), ends (arrows), or bring it to the front or send it to the back. A shape's label and the arrows tied to it follow.",
    args: [
      { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
      { name: "element", description: "The element's id (or its first 4+ characters), from `note canvas list`.", required: true },
    ],
    flags: [...elementFlags, { name: "dx", type: "number", description: "Move it right by this much (negative: left).", placeholder: "N" }, { name: "dy", type: "number", description: "Move it down by this much.", placeholder: "N" }, { name: "front", type: "boolean", description: "Bring it in front of everything." }, { name: "back", type: "boolean", description: "Send it behind everything." }],
    writes: true,
    dryRun: true,
    examples: ['etude note canvas edit Board k3Fh2 --text "Encode (week 1)"', "etude note canvas edit Board k3Fh2 --dx 120 --background green", "etude note canvas edit Board Qp81a --front"],
    output: "{ id, element }",
    run(ctx) {
      const n = canvasOf(ctx);
      if (ctx.flags.front && ctx.flags.back) throw new CliError("--front or --back, not both");
      const patch = clean<ElementPatch>({ ...specOf(ctx), dx: ctx.flags.dx, dy: ctx.flags.dy, order: ctx.flags.front ? "front" : ctx.flags.back ? "back" : undefined });
      if (!Object.keys(patch).length) throw new CliError("nothing to change: give --text, --x, --dx, --color, --background, --front … (see --help)");
      const r = editElement(n.scene!, ctx.args.element, patch);
      const saved = saveNote(ctx, n, { scene: r.scene });
      return { id: r.id, element: listElements(saved.scene!).find((e) => e.id === r.id) };
    },
  });

  command({
    name: "note canvas delete",
    summary: "Remove elements from a canvas, with their labels; arrows that pointed at them stay, let go.",
    args: [
      { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
      { name: "elements", description: "Element ids (or their first 4+ characters).", required: true, variadic: true },
    ],
    writes: true,
    dryRun: true,
    examples: ["etude note canvas delete Board k3Fh2 Qp81a"],
    output: "{ removed: [ids] }",
    run(ctx) {
      const n = canvasOf(ctx);
      const r = deleteElements(n.scene!, ctx.args.elements);
      saveNote(ctx, n, { scene: r.scene });
      return { removed: r.removed };
    },
  });

  command({
    name: "note canvas batch",
    summary: "Apply a JSON list of add, edit and delete operations to a canvas in one save (`as` on add sets a local alias usable in from/to/element).",
    args: [{ name: "canvas", description: "The canvas: id (or its start), exact title, or path (collection or fs:).", required: true }],
    flags: [{ name: "ops", type: "string", description: "JSON array of { action: 'add' | 'edit' | 'delete', ... }. `-` reads stdin.", placeholder: "JSON" }],
    writes: true,
    dryRun: true,
    examples: ['etude note canvas batch Board --ops \'[{"action":"add","type":"ellipse","as":"a","x":0,"y":0,"text":"A"},{"action":"add","type":"ellipse","as":"b","x":200,"y":0,"text":"B"},{"action":"add","type":"line","from":"a","to":"b"}]\''],
    output: "{ results, elements }",
    run(ctx) {
      const n = canvasOf(ctx);
      const raw = ctx.flags.ops === "-" ? ctx.stdin() : ctx.flags.ops;
      if (raw === undefined) throw new CliError("give --ops (JSON array, or `-` for stdin)");
      const ops = parseJson<CanvasBatchOp[]>(raw, "--ops");
      const r = applyCanvasOps(n.scene!, ops);
      const saved = saveNote(ctx, n, { scene: r.scene });
      return { results: r.results, elements: listElements(saved.scene!) };
    },
  });
}
