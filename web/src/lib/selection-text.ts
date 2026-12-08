// Clean text extraction for DOM selections containing KaTeX math, plus Markdown quote-reply helpers for Ask chat.
// KaTeX renders both `.katex-mathml` (MathML + TeX annotation) and `.katex-html` (visual spans), so the browser's
// native copy duplicates and splits inline math across lines (e.g. "v\n0\nv\n0"). Replacing each `.katex` node with
// its TeX annotation keeps copy-paste and quote-replies clean and readable.

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TR",
  "UL",
]);

function closestKatex(node: Node | null): Element | null {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  if (!el) return null;
  return el.closest(".katex-display") ?? el.closest(".katex");
}

/** True when the range intersects or contains any KaTeX node. */
export function rangeHasKatex(range: Range): boolean {
  if (closestKatex(range.startContainer) || closestKatex(range.endContainer)) return true;
  const anc = range.commonAncestorContainer;
  if (anc instanceof Element) {
    if (anc.matches(".katex, .katex-display")) return true;
    const nodes = anc.querySelectorAll(".katex, .katex-display");
    for (const n of nodes) if (range.intersectsNode(n)) return true;
  }
  return false;
}

function texOf(el: Element): string | null {
  const ann = el.querySelector('annotation[encoding="application/x-tex"]');
  const raw = ann?.textContent?.trim();
  return raw ? raw : null;
}

function replaceKatexNodes(root: DocumentFragment | Element) {
  // Handle display math first so we don't double-wrap its inner `.katex` span.
  for (const el of [...root.querySelectorAll(".katex-display")]) {
    const tex = texOf(el);
    if (tex) {
      el.replaceWith(document.createTextNode(`\n$$${tex}$$\n`));
    } else {
      el.querySelector(".katex-mathml")?.remove();
    }
  }
  for (const el of [...root.querySelectorAll(".katex")]) {
    const tex = texOf(el);
    if (tex) {
      el.replaceWith(document.createTextNode(`$${tex}$`));
    } else {
      el.querySelector(".katex-mathml")?.remove();
    }
  }
  // Orphaned MathML fragments if any survived without a `.katex` wrapper.
  for (const el of [...root.querySelectorAll(".katex-mathml")]) {
    const tex = texOf(el);
    if (tex) el.replaceWith(document.createTextNode(`$${tex}$`));
    else el.remove();
  }
}

function serializeNode(node: Node, inPre: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    return inPre ? text : text.replace(/[\r\n\t]+/g, " ");
  }
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return "";
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "BR") return "\n";
    if (tag === "SCRIPT" || tag === "STYLE") return "";
    if (tag === "PRE") {
      const code = el.textContent ?? "";
      return `\n\n${code.replace(/^\n+|\n+$/g, "")}\n\n`;
    }
    const childPre = inPre || tag === "CODE";
    let inner = "";
    for (const c of el.childNodes) inner += serializeNode(c, childPre);
    if (tag === "TD" || tag === "TH") return `${inner.trim()}\t`;
    if (BLOCK_TAGS.has(tag)) {
      const sep = tag === "LI" || tag === "TR" || tag === "DT" || tag === "DD" ? "\n" : "\n\n";
      return `${sep}${inner}${sep}`;
    }
    return inner;
  }
  let out = "";
  for (const c of node.childNodes) out += serializeNode(c, inPre);
  return out;
}

/** Extracts clean plain/Markdown text from a DOM Range, turning KaTeX elements into `$...$` / `$$...$$`. */
export function extractRangeText(range: Range): string {
  const work = range.cloneRange();
  const startK = closestKatex(work.startContainer);
  if (startK) work.setStartBefore(startK);
  const endK = closestKatex(work.endContainer);
  if (endK) work.setEndAfter(endK);

  const frag = work.cloneContents();
  replaceKatexNodes(frag);

  const raw = serializeNode(frag, false);
  return raw
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ ]{2,}/g, " ")
    .trim();
}

/** Formats a quoted excerpt + user query as a standard Markdown blockquote message. */
export function formatQuotedMessage(quote: string, body: string): string {
  const q = quote.trim();
  const b = body.trim();
  if (!q) return b;
  const quoted = q
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  return b ? `${quoted}\n\n${b}` : quoted;
}

/** Splits a user message that begins with a quote block (`> ...` + blank line + body) so the bubble can style it cleanly. */
export function splitQuotedMessage(text: string): { quote: string; body: string } | null {
  if (!text.startsWith(">")) return null;
  const lines = text.split(/\r?\n/);
  let i = 0;
  const quoted: string[] = [];
  while (i < lines.length && lines[i].startsWith(">")) {
    quoted.push(lines[i].replace(/^>[ \t]?/, ""));
    i++;
  }
  if (!quoted.length || i >= lines.length) return null;
  // Require at least one blank line separating the quote from the user's message.
  if (lines[i].trim() !== "") return null;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i >= lines.length) return null;
  const quote = quoted.join("\n").trim();
  const body = lines.slice(i).join("\n").trim();
  return quote && body ? { quote, body } : null;
}
