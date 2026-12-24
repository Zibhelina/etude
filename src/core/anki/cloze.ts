// Anki cloze markers in the built-in cloze syntax: "{{c1::answer::hint}}" becomes "{{answer::hint}}".

export interface ClozeConvertOptions {
  /** An answer of words joined by "/" ("in/into") accepts each word or the whole: "{{in|into|in/into}}". */
  slashAlternatives?: boolean;
}

const OPEN = /\{\{c\s*\d+\s*::/;
const OPEN_AT = /^\{\{c\s*\d+\s*::/;
const SLASHED = /^[\p{L}\p{M}\p{N}_'’]+(?:\/[\p{L}\p{M}\p{N}_'’]+)+$/u;

// Read the way Anki reads them: markers nest, single LaTeX `{...}` pairs stay balanced,
// and the first "::" at the marker's own top level starts the hint.
function walk(src: string, render: (answer: string, hint: string) => string): { text: string; blanks: number } {
  let out = "", i = 0, blanks = 0;
  for (;;) {
    const m = OPEN.exec(src.slice(i));
    if (!m) return { text: out + src.slice(i), blanks };
    const start = i + m.index, from = start + m[0].length;
    const braces = [0];
    let j = from, end = -1, sep = -1;
    while (j < src.length) {
      if (src[j] === "\\" && j + 1 < src.length && (src[j + 1] === "\\" || src[j + 1] === "{" || src[j + 1] === "}")) {
        j += 2;
        continue;
      }
      if (src.startsWith("{{", j)) {
        const nested = OPEN_AT.exec(src.slice(j));
        if (nested) {
          braces.push(0);
          j += nested[0].length;
          continue;
        }
      }
      if (src[j] === "{") {
        braces[braces.length - 1]++;
        j++;
        continue;
      }
      if (src[j] === "}") {
        if (braces[braces.length - 1] > 0) {
          braces[braces.length - 1]--;
          j++;
          continue;
        }
        if (src.startsWith("}}", j)) {
          braces.pop();
          if (braces.length === 0) { end = j; break; }
          j += 2;
          continue;
        }
      }
      if (braces.length === 1 && braces[0] === 0 && sep < 0 && src.startsWith("::", j)) {
        sep = j;
        j += 2;
        continue;
      }
      j++;
    }
    if (end < 0) return { text: out + src.slice(i), blanks };
    // The built-in syntax doesn't nest: a marker inside an answer becomes its answer's text.
    const answer = walk(src.slice(from, sep >= 0 ? sep : end), (a) => a).text;
    out += src.slice(i, start) + render(answer, sep >= 0 ? src.slice(sep + 2, end) : "");
    blanks++;
    i = end + 2;
  }
}

/** Every cloze of the note becomes a blank of the one card the built-in type makes. The rest of the text is left as it is. */
export function ankiClozeToBuiltin(text: string, opts: ClozeConvertOptions = {}): { text: string; blanks: number } {
  return walk(text, (answer, hint) => {
    const bare = answer.trim();
    const ans = opts.slashAlternatives && SLASHED.test(bare) ? [...bare.split("/"), bare].join("|") : answer;
    // A hint is kept even when it repeats the answer: it is often the form to change (a word to decline or conjugate).
    return hint.trim() ? `{{${ans}::${hint}}}` : `{{${ans}}}`;
  });
}

/** Card frame body for imported Anki notetypes: sets `.nightMode`, renders LaTeX/MathJax (including cloze-inside-LaTeX), and wires typed answers. */
export const ANKI_CARD_JS = String.raw`
const faceEl = etude.$("#anki-face");
const night = () => {
  try { if (getComputedStyle(document.documentElement).colorScheme === "dark") faceEl.classList.add("nightMode"); else faceEl.classList.remove("nightMode"); } catch (e) {}
};
const MATH_HAS = /\\[([]|\[\$\$?\]/;
const MATH_RE = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\[\$\]([\s\S]+?)\[\/\$\]|\[\$\$\]([\s\S]+?)\[\/\$\$\]/g;
const encIdx = (i) => { let n = Number(i), s = ""; do { s = String.fromCharCode(65 + (n % 23)) + s; n = Math.floor(n / 23) - 1; } while (n >= 0); return s; };
const decIdx = (s) => { let n = 0; for (let k = 0; k < s.length; k++) n = n * 23 + (s.charCodeAt(k) - 64); return n - 1; };
function renderMath(el, isResult) {
  const full = el.textContent || "";
  if (!MATH_HAS.test(full)) return;
  let tok = "ANKICLOZE";
  while (full.includes(tok)) tok += "Z";
  const clozes = [];
  for (const s of [...el.querySelectorAll("span.cloze")]) {
    if (MATH_HAS.test(s.textContent || "") || !s.parentNode) continue;
    const idx = clozes.push(s) - 1;
    s.parentNode.replaceChild(document.createTextNode(tok + encIdx(idx) + "X"), s);
  }
  if (clozes.length) el.normalize();
  const tokRe = clozes.length ? new RegExp(tok + "([A-W]+)X", "g") : null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const tag = node.parentElement?.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "CODE" || tag === "PRE") continue;
    const text = node.nodeValue || "";
    if (!MATH_HAS.test(text)) continue;
    MATH_RE.lastIndex = 0;
    let last = 0, m, frag = document.createDocumentFragment(), hit = false;
    while ((m = MATH_RE.exec(text))) {
      hit = true;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const display = m[2] != null || m[4] != null;
      let tex = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
      if (tokRe) tex = tex.replace(tokRe, "{\\text{$&}}");
      let html = etude.tex(tex, display);
      if (tokRe) html = html.replace(tokRe, (lit, letters) => {
        const orig = clozes[decIdx(letters)];
        if (!orig) return lit;
        return isResult && !orig.children.length ? '<span class="cloze">' + etude.tex(orig.textContent || "", false) + "</span>" : orig.outerHTML;
      });
      const span = document.createElement("span");
      span.innerHTML = html;
      while (span.firstChild) frag.appendChild(span.firstChild);
      last = m.index + m[0].length;
    }
    if (!hit) continue;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
  }
  if (tokRe) {
    const w2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), rest = [];
    while (w2.nextNode()) if ((w2.currentNode.nodeValue || "").includes(tok)) rest.push(w2.currentNode);
    for (const node of rest) {
      const text = node.nodeValue || "", frag = document.createDocumentFragment();
      let last = 0, m;
      tokRe.lastIndex = 0;
      while ((m = tokRe.exec(text))) {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        frag.appendChild(clozes[decIdx(m[1])] || document.createTextNode(m[0]));
        last = m.index + m[0].length;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      if (node.parentNode) node.parentNode.replaceChild(frag, node);
    }
  }
}
function fillTyped(answer) {
  const wrap = faceEl.querySelector(".anki-typeans");
  if (!wrap) return;
  const typed = typeof answer === "string" ? answer : answer && typeof answer === "object" ? String(answer.typed || "") : "";
  const slot = wrap.querySelector(".anki-typed");
  if (!slot) return;
  slot.textContent = typed;
  const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
  if (typed.trim()) slot.classList.add(norm(typed) === norm(wrap.getAttribute("data-expected") || "") ? "is-correct" : "is-wrong");
}
function show(html, answer, isResult) {
  faceEl.innerHTML = String(html || "");
  night();
  renderMath(faceEl, !!isResult);
  if (answer !== undefined) fillTyped(answer);
}
night();
show(etude.view.html, undefined, false);
if (HAS_TYPE) {
  etude.getAnswer(() => {
    const input = faceEl.querySelector(".anki-type");
    return { typed: input ? input.value : "" };
  });
  const input = faceEl.querySelector(".anki-type");
  if (input) {
    etude.setReady(false);
    input.addEventListener("input", () => etude.setReady(input.value.trim().length > 0));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); etude.submit(); } });
    if (!(window.parent !== window && navigator.userActivation && !navigator.userActivation.hasBeenActive && !document.hasFocus())) input.focus();
  }
}
etude.onResult(({ key, answer }) => show((key || {}).answerHtml, answer, true));
`;
