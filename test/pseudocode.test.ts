import { describe, it } from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import {
  canonicalLanguage,
  isPseudocode,
  matchInlineMath,
  renderPseudocodeHtml,
  tokenizePseudocodeLine,
  type PseudoMathRender,
} from "../web/src/editor/pseudocode.ts";

const katexRender: PseudoMathRender = (latex) => {
  try {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: true, strict: "ignore", trust: false }),
      error: null,
    };
  } catch (e) {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: false, strict: "ignore", trust: false }),
      error: (e as Error).message.replace(/^KaTeX parse error: /, ""),
    };
  }
};

describe("pseudocode language detection", () => {
  it("recognizes pseudocode aliases and canonicalizes them", () => {
    for (const a of ["pseudocode", "pseudo", "algo", "algorithm", "  PSEUDO "]) {
      assert.equal(isPseudocode(a), true);
      assert.equal(canonicalLanguage(a), "pseudocode");
    }
    assert.equal(isPseudocode("python"), false);
    assert.equal(isPseudocode(""), false);
    assert.equal(isPseudocode(null), false);
    assert.equal(canonicalLanguage("Python"), "python");
    assert.equal(canonicalLanguage("   "), null);
  });
});

describe("pseudocode inline math matching", () => {
  it("matches single and multi-token math spans", () => {
    assert.deepEqual(matchInlineMath("for all $u \\in V$:", 8), { end: 17, latex: "u \\in V" });
    assert.deepEqual(matchInlineMath("$G$", 0), { end: 3, latex: "G" });
    assert.deepEqual(matchInlineMath("cost = $\\$5$", 7), { end: 12, latex: "\\$5" });
  });

  it("rejects escaped dollars, double dollars, unclosed dollars, and spaced prices", () => {
    assert.equal(matchInlineMath("\\$x$", 1), null);
    assert.equal(matchInlineMath("$$x$$", 0), null);
    assert.equal(matchInlineMath("$unclosed", 0), null);
    assert.equal(matchInlineMath("price is $5 and $6", 9), null);
    assert.equal(matchInlineMath("$ x $", 0), null);
  });
});

describe("pseudocode tokenizer", () => {
  it("covers every character contiguously with exact offsets", () => {
    const sample = [
      "for all $u \\in V$:",
      "  $\\text{dist}(u) \\leftarrow \\infty$",
      "  prev(u) <- nil",
      "linearize $G$ // takes $O(|V| + |E|)$ time",
      "for each $u \\in V$, in linearized order:",
      "  for all edges $(u, v) \\in E$:",
      "    update$(u, v)$",
    ];
    for (const line of sample) {
      const toks = tokenizePseudocodeLine(line);
      assert.equal(toks.map((t) => t.text).join(""), line);
      let pos = 0;
      for (const tok of toks) {
        assert.equal(tok.from, pos);
        assert.equal(tok.to, pos + tok.text.length);
        assert.equal(line.slice(tok.from, tok.to), tok.text);
        pos = tok.to;
      }
      assert.equal(pos, line.length);
    }
  });

  it("classifies keywords, atoms, functions, math, and comments with embedded math", () => {
    const line1 = tokenizePseudocodeLine("for all $u \\in V$:");
    assert.deepEqual(
      line1.map((t) => [t.kind, t.text]),
      [
        ["keyword", "for"],
        ["text", " "],
        ["keyword", "all"],
        ["text", " "],
        ["math", "$u \\in V$"],
        ["punctuation", ":"],
      ],
    );

    const line2 = tokenizePseudocodeLine("  prev(u) <- nil // $O(1)$");
    assert.deepEqual(
      line2.map((t) => [t.kind, t.text, !!t.inComment]),
      [
        ["text", "  ", false],
        ["function", "prev", false],
        ["punctuation", "(", false],
        ["text", "u", false],
        ["punctuation", ")", false],
        ["text", " ", false],
        ["operator", "<-", false],
        ["text", " ", false],
        ["atom", "nil", false],
        ["text", " ", false],
        ["comment", "// ", false],
        ["math", "$O(1)$", true],
      ],
    );

    const line3 = tokenizePseudocodeLine("    update$(u, v)$");
    assert.equal(line3.find((t) => t.text === "update")?.kind, "function");
    assert.equal(line3.find((t) => t.kind === "math")?.latex, "(u, v)");
  });

  it("supports CLRS triangle comments and does not break on // inside math", () => {
    const clrs = tokenizePseudocodeLine("return $x$ ▷ done in $O(n)$");
    assert.equal(clrs.some((t) => t.kind === "comment" && t.text.includes("▷")), true);
    assert.equal(clrs.filter((t) => t.kind === "math").length, 2);

    const slashInMath = tokenizePseudocodeLine("set $a // b$ to 0");
    assert.equal(slashInMath.some((t) => t.kind === "comment"), false);
    assert.equal(slashInMath.find((t) => t.kind === "math")?.latex, "a // b");
  });
});

describe("pseudocode HTML renderer", () => {
  it("renders numbered rows, KaTeX math, and escapes raw HTML safely", () => {
    const code = "for all $u \\in V$:\n  // <script>alert(1)</script> $O(|V|)$\n  return 0";
    const out = renderPseudocodeHtml(code, katexRender);
    assert.equal(out.lineCount, 3);
    assert.equal(out.hasMath, true);
    assert.equal(out.hasError, false);
    assert.match(out.html, /data-line="0"/);
    assert.match(out.html, /data-line="1"/);
    assert.match(out.html, /data-line="2"/);
    assert.match(out.html, /class="katex"/);
    assert.equal(out.html.includes("<script>"), false);
    assert.equal(out.html.includes("&lt;script&gt;"), true);
  });

  it("reports KaTeX syntax errors without throwing", () => {
    const out = renderPseudocodeHtml("set $\\invalidcmd{$", katexRender);
    assert.equal(out.hasMath, true);
    assert.equal(out.hasError, true);
    assert.match(out.html, /note-pseudo-math is-error/);
  });
});
