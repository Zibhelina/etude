import { markdownBlocks, type DocNode, type MdContext } from "./notes-md.ts";
import { rowTitle, type DatabaseDoc, type DatabaseRow } from "./database.ts";
import { mediaType } from "./media.ts";
import { checkDoc } from "./notes.ts";
import { EtudeError } from "./errors.ts";

export function heading(text: string) {
  return /^#[ \t]+([^\n]+)/.exec(text.trimStart())?.[1].trim();
}

export function rowBody(text: string, database: DatabaseDoc, row: DatabaseRow) {
  const title = heading(text);
  const name = rowTitle(database, row).trim() || "Untitled";
  if (title && title !== name && !(title.length >= 40 && name.startsWith(title))) return text;
  const source = text.trimStart().replace(/^#[ \t]+[^\n]*\n?/, "").trimStart();
  const lines = source.split("\n");
  let i = 0;
  for (const line of lines) {
    const prop = database.properties.find((p) => line.startsWith(p.name + ":"));
    if (!prop) break;
    // "Notes: ..." may be the writer's opening sentence, even if there's a Notes column.
    const value = line.slice(prop.name.length + 1).trim();
    if (prop.type === "text" && value !== String(row.props[prop.id] ?? "").trim()) break;
    i++;
  }
  return lines.slice(i).join("\n").trimStart();
}

interface Section {
  type: "doc" | "aside" | "details";
  open?: boolean;
  summary?: string;
  content: DocNode[];
}

function wrap(section: Section, context: MdContext): DocNode {
  const { content } = section;
  if (!content.length) content.push({ type: "paragraph" });
  if (section.type === "aside") {
    const first = content[0].type === "paragraph" ? content[0].content?.[0] : undefined;
    const icon = /^(\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200d\p{Extended_Pictographic})*|\p{Regional_Indicator}{2})/u.exec(first?.text ?? "")?.[1];
    if (icon && first?.text) {
      first.text = first.text.slice(icon.length).trimStart();
      if (!first.text) content[0].content!.shift();
      if (!content[0].content?.length && content.length > 1) content.shift();
    }
    return { type: "callout", attrs: { kind: "note", ...(icon && { icon }) }, content };
  }
  const title = markdownBlocks(section.summary ?? "", context)[0];
  return { type: "details", attrs: { open: !!section.open }, content: [
    { type: "detailsSummary", content: title?.type === "paragraph" || title?.type === "heading" ? title.content : [] },
    { type: "detailsContent", content },
  ] };
}

// Notion wraps Markdown in HTML containers. Parse only those wrappers, leaving fenced code literal.
export function notionDoc(source: string, context: MdContext) {
  const doc: Section = { type: "doc", content: [] };
  const stack = [doc];
  let start = 0, fence = "";
  const flush = (end: number) => {
    if (end > start) stack.at(-1)!.content.push(...markdownBlocks(source.slice(start, end), context));
  };
  const tags = /^ {0,3}(`{3,}|~{3,})[^\n]*|^ {0,3}<(aside|details)\b([^>]*)>|<\/(aside|details)>|<summary\b[^>]*>([\s\S]*?)<\/summary>/gim;
  for (const match of source.matchAll(tags)) {
    if (match[1]) {
      if (!fence) fence = match[1];
      else if (match[1].startsWith(fence) && match[0].trim() === match[1]) fence = "";
      continue;
    }
    if (fence) continue;
    const section = stack.at(-1)!;
    if (match[2]) {
      if (stack.length >= 64) throw new EtudeError("Notion page contains too many nested toggles");
      flush(match.index);
      stack.push({ type: match[2].toLowerCase() === "aside" ? "aside" : "details", open: /\bopen\b/i.test(match[3]), content: [] });
    } else if (match[4]?.toLowerCase() === section.type) {
      flush(match.index);
      stack.pop();
      stack.at(-1)!.content.push(wrap(section, context));
    } else if (match[5] !== undefined && section.type === "details") {
      flush(match.index);
      section.summary = match[5].trim();
    } else continue;
    start = match.index + match[0].length;
  }
  flush(source.length);
  while (stack.length > 1) {
    const last = stack.pop()!;
    stack.at(-1)!.content.push(wrap(last, context));
  }
  // A CSV link within prose stays inline. Only a whole paragraph can become a live table.
  function embeds(node: DocNode): DocNode {
    const single = node.type === "paragraph" && node.content?.length === 1 ? node.content[0] : null;
    const href = single?.marks?.find((mark) => mark.type === "link")?.attrs?.href;
    if (typeof href === "string" && href.startsWith("/media/files/")) {
      const kind = mediaType(href)?.kind;
      if (kind === "document") return { type: "notePdf", attrs: { src: href, name: single?.text } };
      if (kind === "video" || kind === "audio") return { type: "noteVideo", attrs: { src: href } };
    }
    if (single?.type === "noteLink" && single.attrs?.csv) {
      const { id, title } = single.attrs;
      return { type: "databaseEmbed", attrs: { id, title } };
    }
    if (node.attrs?.csv) delete node.attrs.csv;
    if (node.content) node.content = node.content.map(embeds);
    if (["listItem", "taskItem"].includes(node.type) && node.content?.[0]?.type !== "paragraph") node.content?.unshift({ type: "paragraph" });
    return node;
  }
  return checkDoc(embeds(doc));
}
