// Pseudocode tokenizer and HTML renderer with inline KaTeX math ($...$) and numbered lines.
// Pure TypeScript with no React/DOM/KaTeX imports so Node unit tests run directly and the
// lightweight card-frame kit bundle doesn't pull in KaTeX.

export const PSEUDOCODE_ALIASES = new Set(["pseudocode", "pseudo", "algo", "algorithm"]);

export function isPseudocode(lang: string | null | undefined): boolean {
  return PSEUDOCODE_ALIASES.has(String(lang ?? "").trim().toLowerCase());
}

export function canonicalLanguage(lang: string | null | undefined): string | null {
  const key = String(lang ?? "").trim().toLowerCase();
  if (!key) return null;
  return PSEUDOCODE_ALIASES.has(key) ? "pseudocode" : key;
}

export type PseudoTokenKind =
  | "text"
  | "keyword"
  | "number"
  | "atom"
  | "string"
  | "function"
  | "operator"
  | "punctuation"
  | "comment"
  | "math";

export interface PseudoToken {
  kind: PseudoTokenKind;
  from: number;
  to: number;
  text: string;
  /** Inner LaTeX without surrounding `$`, set when `kind === "math"`. */
  latex?: string;
  /** True when a math token sits inside a line comment (`// ...` or `▷ ...`). */
  inComment?: boolean;
}

export type PseudoMathRender = (latex: string) => { html: string; error: string | null };

const KEYWORDS = new Set([
  "algorithm", "procedure", "function", "def", "fn", "method", "class", "struct",
  "input", "output", "requires", "ensures", "invariant",
  "for", "each", "all", "in", "while", "repeat", "until", "loop", "do", "done",
  "if", "then", "else", "elif", "elseif", "end", "endif", "endfor", "endwhile",
  "return", "yield", "break", "continue", "goto", "switch", "case", "default",
  "to", "downto", "by", "step", "from", "where", "with",
  "let", "var", "set", "swap", "print", "error", "throw", "assert", "new", "delete",
  "and", "or", "not", "xor", "mod", "div", "is", "of",
]);

const ATOMS = new Set(["true", "false", "nil", "null", "none", "undefined", "infinity", "inf", "infty", "empty"]);

const MULTI_OPS = ["<-", "->", ":=", "<=", ">=", "!=", "==", "<>", ".."];
const SINGLE_OPS = new Set(["←", "→", "↔", "≤", "≥", "≠", "=", "+", "-", "*", "/", "<", ">", "∈", "∉", "∪", "∩", "∞"]);
const PUNCT = new Set([":", ",", ";", ".", "(", ")", "[", "]", "{", "}"]);

function isEscaped(s: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && s[i] === "\\"; i--) slashes++;
  return (slashes & 1) === 1;
}

/** Matches inline `$...$` starting at `start` on a single line. Rejects `$$`, `\$`, and leading/trailing spaces inside `$...$`. */
export function matchInlineMath(line: string, start: number): { end: number; latex: string } | null {
  if (line[start] !== "$" || isEscaped(line, start)) return null;
  if (start + 1 >= line.length) return null;
  const first = line[start + 1];
  if (first === "$" || /\s/.test(first)) return null;
  for (let j = start + 1; j < line.length; j++) {
    const ch = line[j];
    if (ch === "\\" && j + 1 < line.length) {
      j += 1;
      continue;
    }
    if (ch === "$") {
      if (j === start + 1) return null;
      if (/\s/.test(line[j - 1])) return null;
      return { end: j + 1, latex: line.slice(start + 1, j) };
    }
  }
  return null;
}

/** Tokenizes a comment tail (`// ...` or `▷ ...`), keeping inline `$...$` math inside comments. */
function tokenizeComment(line: string, start: number, out: PseudoToken[]) {
  let i = start;
  let segStart = start;
  const flush = (end: number) => {
    if (end > segStart) out.push({ kind: "comment", from: segStart, to: end, text: line.slice(segStart, end) });
  };
  while (i < line.length) {
    if (line[i] === "$") {
      const m = matchInlineMath(line, i);
      if (m) {
        flush(i);
        out.push({ kind: "math", from: i, to: m.end, text: line.slice(i, m.end), latex: m.latex, inComment: true });
        i = m.end;
        segStart = i;
        continue;
      }
    }
    i++;
  }
  flush(line.length);
}

/** Tokenizes one line of pseudocode into contiguous, non-overlapping tokens covering every character. */
export function tokenizePseudocodeLine(line: string): PseudoToken[] {
  const out: PseudoToken[] = [];
  let i = 0;
  const pushText = (from: number, to: number) => {
    if (to <= from) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === "text" && prev.to === from) {
      prev.to = to;
      prev.text += line.slice(from, to);
    } else {
      out.push({ kind: "text", from, to, text: line.slice(from, to) });
    }
  };

  while (i < line.length) {
    const ch = line[i];

    // Whitespace
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /\s/.test(line[j])) j++;
      pushText(i, j);
      i = j;
      continue;
    }

    // Inline math $...$
    if (ch === "$") {
      const m = matchInlineMath(line, i);
      if (m) {
        out.push({ kind: "math", from: i, to: m.end, text: line.slice(i, m.end), latex: m.latex });
        i = m.end;
        continue;
      }
    }

    // Line comments: // ... or CLRS ▷ ...
    if ((ch === "/" && line[i + 1] === "/") || ch === "▷") {
      tokenizeComment(line, i, out);
      break;
    }

    // Quoted strings
    if (ch === "\"" || ch === "'") {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\" && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j += 1;
          break;
        }
        j++;
      }
      out.push({ kind: "string", from: i, to: j, text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[0-9._]/.test(line[j])) j++;
      out.push({ kind: "number", from: i, to: j, text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Words (keywords, atoms, function/procedure calls, identifiers)
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_-]/.test(line[j])) {
        // Don't swallow `-` when it starts `->` or is a standalone operator with spaces, only hyphenated identifiers like `extract-min`.
        if (line[j] === "-" && !/[A-Za-z]/.test(line[j + 1] ?? "")) break;
        j++;
      }
      const word = line.slice(i, j);
      const lower = word.toLowerCase();
      if (KEYWORDS.has(lower)) {
        out.push({ kind: "keyword", from: i, to: j, text: word });
      } else if (ATOMS.has(lower)) {
        out.push({ kind: "atom", from: i, to: j, text: word });
      } else if (line[j] === "(" || (line[j] === "$" && line[j + 1] === "(")) {
        out.push({ kind: "function", from: i, to: j, text: word });
      } else {
        pushText(i, j);
      }
      i = j;
      continue;
    }

    // Multi-character operators
    const two = line.slice(i, i + 2);
    if (MULTI_OPS.includes(two)) {
      out.push({ kind: "operator", from: i, to: i + 2, text: two });
      i += 2;
      continue;
    }

    // Single-character operators
    if (SINGLE_OPS.has(ch)) {
      out.push({ kind: "operator", from: i, to: i + 1, text: ch });
      i += 1;
      continue;
    }

    // Punctuation
    if (PUNCT.has(ch)) {
      out.push({ kind: "punctuation", from: i, to: i + 1, text: ch });
      i += 1;
      continue;
    }

    pushText(i, i + 1);
    i += 1;
  }

  return out;
}

export function tokenizePseudocode(code: string): PseudoToken[][] {
  return code.split("\n").map(tokenizePseudocodeLine);
}

/** CSS classes for syntax highlighting (used both in live ProseMirror decorations and rendered HTML). */
export function pseudoTokenClass(token: PseudoToken): string {
  switch (token.kind) {
    case "keyword":
      return "tok-keyword note-pseudo-kw";
    case "number":
      return "tok-number";
    case "atom":
      return "tok-atom";
    case "string":
      return "tok-string";
    case "function":
      return "tok-function";
    case "operator":
      return "tok-operator";
    case "punctuation":
      return "tok-punctuation";
    case "comment":
      return "tok-comment";
    case "math":
      return token.inComment ? "note-pseudo-math-src tok-comment" : "note-pseudo-math-src";
    default:
      return "";
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
}

/** Renders one tokenized line to inner HTML (without the row wrapper). */
export function renderPseudocodeLineHtml(
  tokens: PseudoToken[],
  renderMath?: PseudoMathRender,
): { html: string; hasMath: boolean; error: string | null } {
  let html = "";
  let hasMath = false;
  let firstError: string | null = null;
  for (const tok of tokens) {
    if (tok.kind === "math" && tok.latex !== undefined && renderMath) {
      hasMath = true;
      const res = renderMath(tok.latex);
      if (res.error && !firstError) firstError = res.error;
      const cls = ["note-pseudo-math", tok.inComment && "is-comment", res.error && "is-error"].filter(Boolean).join(" ");
      const title = res.error ? ` title="${escapeHtml(res.error)}"` : "";
      html += `<span class="${cls}"${title}>${res.html}</span>`;
      continue;
    }
    if (tok.kind === "math") hasMath = true;
    const cls = pseudoTokenClass(tok);
    const esc = escapeHtml(tok.text);
    html += cls ? `<span class="${cls}">${esc}</span>` : esc;
  }
  return { html: html || "\u200b", hasMath, error: firstError };
}

/** Renders a full pseudocode block into numbered rows HTML. */
export function renderPseudocodeHtml(
  code: string,
  renderMath?: PseudoMathRender,
): { html: string; lineCount: number; hasMath: boolean; hasError: boolean } {
  const lines = code.split("\n");
  let html = "";
  let hasMath = false;
  let hasError = false;
  for (let i = 0; i < lines.length; i++) {
    const r = renderPseudocodeLineHtml(tokenizePseudocodeLine(lines[i]), renderMath);
    if (r.hasMath) hasMath = true;
    if (r.error) hasError = true;
    html += `<div class="note-pseudo-row" data-line="${i}"><span class="note-pseudo-ln" aria-hidden="true">${i + 1}</span><span class="note-pseudo-code">${r.html}</span></div>`;
  }
  return { html, lineCount: lines.length, hasMath, hasError };
}
