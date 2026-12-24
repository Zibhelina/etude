import type { MdBuild } from "../markdown-editor";
import { IMAGE, WIKI_HREF } from "./syntax";

/** A table's Markdown with its [[links]] (and ![[pictures]]) as plain Markdown ones, which the table renderer knows. */
export function tableSource(src: string, image: (target: string) => string | null): string {
  return src.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (all, bang: string, inner: string) => {
    // In a table cell the bar between a link's name and its alias is escaped.
    const [target, alias] = inner.split(/\\?\|/).map((x) => x.trim());
    if (!target) return all;
    if (bang) {
      const url = IMAGE.test(target) ? image(target) : null;
      return url ? `![${target}](<${url}>)` : `[${target}](<${WIKI_HREF}${encodeURIComponent(target)}>)`;
    }
    return `[${alias || target}](<${WIKI_HREF}${encodeURIComponent(target)}>)`;
  });
}

/** Where the properties block ends (after its closing ---), or 0 when the file doesn't start with one. */
export function propsEnd(cx: MdBuild, strict = false): number {
  const doc = cx.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== "---") return 0;
  let hasKey = false;
  for (let n = 2; n <= Math.min(doc.lines, 200); n++) {
    const t = doc.line(n).text.trimEnd();
    if (t === "---" || t === "...") return !strict || hasKey ? doc.line(n).to : 0;
    if (strict) {
      if (!t || /^(?:#|>|```|~~~)/.test(t)) return 0;
      if (/^[A-Za-z0-9_ -]+:\s*/.test(t)) hasKey = true;
    }
  }
  return 0;
}

function hasDetails(doc: MdBuild["doc"]) {
  for (const text of doc.iter()) if (/<details/i.test(text)) return true;
  return false;
}

/** Finds top-level `<details>…</details>` blocks outside code fences and frontmatter. */
export function findDetailsBlocks(doc: MdBuild["doc"], afterPos: number): [number, number][] {
  const out: [number, number][] = [];
  // This runs on every edit, and most documents have none.
  if (!hasDetails(doc)) return out;
  let fence: string | null = null;
  let openFrom = -1;
  let depth = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.from < afterPos) continue;
    const text = line.text;
    const fm = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (fm) {
      if (!fence) fence = fm[1][0].repeat(fm[1].length);
      else if (text.trimStart().startsWith(fence[0].repeat(fence.length)) && /^\s*(`{3,}|~{3,})\s*$/.test(text)) fence = null;
      continue;
    }
    if (fence) continue;
    const opens = (text.match(/<details(?:\s[^>]*)?>/gi) ?? []).length;
    const closes = (text.match(/<\/details>/gi) ?? []).length;
    if (depth === 0 && opens > 0 && /^ {0,3}<details(?:\s[^>]*)?>/i.test(text)) {
      openFrom = line.from;
      depth = opens - closes;
      if (depth <= 0) {
        out.push([openFrom, line.to]);
        openFrom = -1;
        depth = 0;
      }
    } else if (depth > 0) {
      depth += opens - closes;
      if (depth <= 0) {
        out.push([openFrom, line.to]);
        openFrom = -1;
        depth = 0;
      }
    }
  }
  return out;
}

/** `key: value` lines as rows; a list under a key joins its items. Anything deeper shows as written. */
export function propRows(lines: string[]): [string, string][] {
  const rows: [string, string][] = [];
  for (const line of lines) {
    const m = /^([A-Za-z0-9_ -]+):\s*(.*)$/.exec(line);
    if (m) rows.push([m[1].trim(), m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]);
    else if (rows.length && /^\s+-\s+/.test(line)) rows[rows.length - 1][1] += `${rows[rows.length - 1][1] ? ", " : ""}${line.replace(/^\s+-\s+/, "").trim()}`;
    else if (rows.length && line.trim()) rows[rows.length - 1][1] += ` ${line.trim()}`;
  }
  return rows;
}
