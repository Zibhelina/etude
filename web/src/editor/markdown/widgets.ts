import { EditorView, WidgetType } from "@codemirror/view";
import type { Katex } from "../markdown-editor";
import { renderPseudocodeHtml, renderPseudocodeLineHtml, tokenizePseudocodeLine, type PseudoMathRender } from "../pseudocode";
import { safeDecodeURIComponent } from "@/lib/http";
import { t } from "@/lib/i18n";
import { WIKI_HREF } from "./syntax";

export class ChipWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string, readonly attrs: Record<string, string> = {}) {
    super();
  }
  eq(o: ChipWidget) {
    return o.text === this.text && o.cls === this.cls && JSON.stringify(o.attrs) === JSON.stringify(this.attrs);
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    for (const [k, v] of Object.entries(this.attrs)) el.setAttribute(k, v);
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

type CheckState = "todo" | "partial" | "done";

export class CheckWidget extends WidgetType {
  constructor(readonly state: CheckState, readonly at: number) {
    super();
  }
  eq(o: CheckWidget) {
    return o.state === this.state && o.at === this.at;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.state === "done";
    box.indeterminate = this.state === "partial";
    if (this.state === "partial") box.dataset.partial = "true";
    box.className = "cm-md-check";
    box.setAttribute("aria-checked", this.state === "done" ? "true" : this.state === "partial" ? "mixed" : "false");
    box.setAttribute("aria-label", this.state === "done" ? t("notes.editor.markdown.taskDoneAria") : t("notes.editor.markdown.taskTodoAria"));
    box.onmousedown = (e) => e.preventDefault();
    const apply = (togglePartial: boolean) => {
      if (view.state.readOnly) return;
      // The mark may have moved since this box was drawn: find it again from where the box sits.
      const pos = view.posAtDOM(box);
      const text = view.state.doc.sliceString(pos, pos + 3);
      if (/^\[[ xX/]\]$/.test(text)) {
        const next = togglePartial ? (text[1] === "/" ? " " : "/") : text[1] === " " || text[1] === "/" ? "x" : " ";
        view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: next } });
      }
    };
    box.onclick = (e) => {
      e.preventDefault();
      apply(e.altKey);
    };
    box.oncontextmenu = (e) => {
      if (view.state.readOnly) return;
      e.preventDefault();
      apply(true);
    };
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

export class HtmlWidget extends WidgetType {
  constructor(readonly html: string, readonly cls: string) {
    super();
  }
  eq(o: HtmlWidget) {
    return o.html === this.html && o.cls === this.cls;
  }
  toDOM() {
    // The space around the block is padding on an outer box: the editor measures boxes, and can't see margins.
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const el = document.createElement("div");
    el.className = this.cls;
    el.innerHTML = this.html;
    // A link in here would take the whole window to its address: it becomes one the editor follows (a [[link]]
    // arrives as #wiki:name, see tableSource).
    for (const a of el.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      a.removeAttribute("href");
      if (href.startsWith(WIKI_HREF)) a.setAttribute("data-md-wiki", safeDecodeURIComponent(href.slice(WIKI_HREF.length)));
      else a.setAttribute("data-md-href", href);
      a.classList.add("cm-md-link");
    }
    box.appendChild(el);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

export class DetailsWidget extends WidgetType {
  constructor(readonly html: string) {
    super();
  }
  eq(o: DetailsWidget) {
    return o.html === this.html;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const el = document.createElement("div");
    el.className = "cm-md-details prose-etude";
    el.innerHTML = this.html;
    for (const a of el.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      a.removeAttribute("href");
      if (href.startsWith(WIKI_HREF)) a.setAttribute("data-md-wiki", safeDecodeURIComponent(href.slice(WIKI_HREF.length)));
      else a.setAttribute("data-md-href", href);
      a.classList.add("cm-md-link");
    }
    for (const det of el.querySelectorAll("details")) {
      det.addEventListener("toggle", () => view.requestMeasure());
    }
    box.appendChild(el);
    return box;
  }
  ignoreEvent(event: Event) {
    return Boolean((event.target as Element | null)?.closest?.("summary"));
  }
}

function makePseudoMath(katex: Katex): PseudoMathRender {
  return (latex: string) => {
    if (katex.renderToString) {
      try {
        return {
          html: katex.renderToString(latex, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 }),
          error: null,
        };
      } catch (e) {
        return {
          html: katex.renderToString(latex, { displayMode: false, throwOnError: false, strict: "ignore", trust: false }),
          error: (e as Error).message.replace(/^KaTeX parse error: /, ""),
        };
      }
    }
    const span = document.createElement("span");
    try {
      katex.render(latex, span, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 });
      return { html: span.innerHTML, error: null };
    } catch (e) {
      katex.render(latex, span, { displayMode: false, throwOnError: false, strict: "ignore", trust: false });
      return { html: span.innerHTML, error: (e as Error).message.replace(/^KaTeX parse error: /, "") };
    }
  };
}

export class PseudocodeWidget extends WidgetType {
  constructor(readonly code: string, readonly katex: Katex) {
    super();
  }
  eq(o: PseudocodeWidget) {
    return o.code === this.code;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const card = document.createElement("div");
    card.className = "cm-md-pseudo note-pseudo-view";
    const label = document.createElement("span");
    label.className = "cm-md-pseudo-label";
    label.textContent = "Pseudocode";
    card.appendChild(label);
    const body = document.createElement("div");
    body.className = "note-pseudo-rows";
    body.innerHTML = renderPseudocodeHtml(this.code, makePseudoMath(this.katex)).html;
    card.appendChild(body);
    box.appendChild(card);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

export class PseudocodeLiveLineWidget extends WidgetType {
  constructor(readonly lineNum: number, readonly lineText: string, readonly katex: Katex) {
    super();
  }
  eq(o: PseudocodeLiveLineWidget) {
    return o.lineNum === this.lineNum && o.lineText === this.lineText;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block cm-md-pseudo-live-box";
    const bar = document.createElement("div");
    bar.className = "note-pseudo-live";
    const { html, error } = renderPseudocodeLineHtml(tokenizePseudocodeLine(this.lineText), makePseudoMath(this.katex));
    const ln = document.createElement("span");
    ln.className = "note-pseudo-ln";
    ln.textContent = String(this.lineNum);
    const code = document.createElement("span");
    code.className = "note-pseudo-code";
    code.innerHTML = html;
    bar.append(ln, code);
    if (error) {
      const err = document.createElement("span");
      err.className = "note-pseudo-live-err";
      err.textContent = error;
      bar.appendChild(err);
    }
    box.appendChild(bar);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

export class PropsWidget extends WidgetType {
  constructor(readonly rows: [string, string][]) {
    super();
  }
  eq(o: PropsWidget) {
    return JSON.stringify(o.rows) === JSON.stringify(this.rows);
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block cm-md-props-box";
    const el = document.createElement("div");
    el.className = "cm-md-props";
    box.appendChild(el);
    for (const [k, v] of this.rows) {
      const key = document.createElement("span");
      key.className = "cm-md-props-key";
      key.textContent = k;
      const val = document.createElement("span");
      val.className = "cm-md-props-val";
      val.textContent = v;
      el.append(key, val);
    }
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

/** The file's name as the page's title: typed over like a page's, and the file is renamed when it's left. */
export class TitleWidget extends WidgetType {
  constructor(readonly title: string, readonly readOnly: boolean, readonly commit: ((t: string) => void) | undefined) {
    super();
  }
  eq(o: TitleWidget) {
    return o.title === this.title && o.readOnly === this.readOnly;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "cm-md-title-box";
    const el = document.createElement("textarea");
    el.className = "note-title cm-md-title";
    el.rows = 1;
    el.value = this.title;
    el.readOnly = this.readOnly || !this.commit;
    el.spellcheck = false;
    el.setAttribute("aria-label", t("notes.editor.markdown.titleAria"));
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
      view.requestMeasure();
    };
    const done = () => {
      const t = el.value.replace(/[\r\n]+/g, " ").trim();
      if (!t) el.value = this.title;
      else if (t !== this.title) this.commit?.(t);
    };
    el.addEventListener("input", fit);
    el.addEventListener("blur", done);
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || (e.key === "ArrowDown" && el.selectionStart === el.value.length)) {
        e.preventDefault();
        view.focus();
        view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true });
      } else if (e.key === "Escape") {
        el.value = this.title;
        view.focus();
      }
    });
    box.appendChild(el);
    // Its height is only known once it's on the page.
    requestAnimationFrame(fit);
    return box;
  }
  ignoreEvent() {
    return true;
  }
}
