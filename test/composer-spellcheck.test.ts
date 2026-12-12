import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyComposerCorrection, completedSpellText, findComposerCorrection, isCorrectionStillAligned } from "../web/src/lib/composer-spellcheck.ts";

describe("composer bilingual spellcheck (PT + EN)", () => {
  it("restores Portuguese diacritics and cedillas on demand", () => {
    const cases: [string, string][] = [
      ["nao", "não"],
      ["voce", "você"],
      ["tambem", "também"],
      ["acentuacao", "acentuação"],
      ["configuracoes", "configurações"],
      ["lingua", "língua"],
      ["codigo", "código"],
      ["pagina", "página"],
      ["possivel", "possível"],
      ["disponiveis", "disponíveis"],
      ["eficiencia", "eficiência"],
      ["calendario", "calendário"],
      ["automatico", "automático"],
      ["entao", "então"],
      ["ingles", "inglês"],
      ["portugues", "português"],
    ];
    for (const [typed, expected] of cases) {
      const c = findComposerCorrection(typed, typed.length);
      assert.ok(c, `expected suggestion for "${typed}"`);
      assert.equal(c.suggestion, expected, `wrong suggestion for "${typed}"`);
      assert.equal(c.lang, "pt");
    }
  });

  it("fixes mixed Portuguese + English sentences without corrupting English words", () => {
    const mixed1 = "quando to digitando no composer pra corrigir palavras na lingua";
    // "composer" is valid English -> must stay untouched.
    const atComposer = mixed1.indexOf("composer") + "composer".length;
    assert.equal(findComposerCorrection(mixed1, atComposer), null);
    // "lingua" at the end -> língua
    const atLingua = findComposerCorrection(mixed1, mixed1.length);
    assert.equal(atLingua?.suggestion, "língua");

    // "to " in PT context after boundary -> tô
    const atTo = mixed1.indexOf("to ") + 3;
    assert.equal(findComposerCorrection(mixed1, atTo)?.suggestion, "tô");

    // "to " in English context -> untouched!
    const enSentence = "I want to fix this tab right now";
    const enTo = enSentence.indexOf("to ") + 3;
    assert.equal(findComposerCorrection(enSentence, enTo), null);

    // "ate " in English vs Portuguese
    const enAte = "I ate lunch earlier";
    assert.equal(findComposerCorrection(enAte, enAte.indexOf("ate ") + 4), null);
    const ptAte = "vou ficar aqui ate amanha";
    assert.equal(findComposerCorrection(ptAte, ptAte.indexOf("ate ") + 4)?.suggestion, "até");

    // "so " in English vs Portuguese
    const enSo = "so we should fix that";
    assert.equal(findComposerCorrection(enSo, 3), null);
    const ptSo = "quero so testar isso";
    assert.equal(findComposerCorrection(ptSo, ptSo.indexOf("so ") + 3)?.suggestion, "só");

    // "video" in English vs Portuguese
    const enVid = "watch this video please";
    assert.equal(findComposerCorrection(enVid, enVid.indexOf("video") + 5), null);
    const ptVid = "assiste esse video agora";
    assert.equal(findComposerCorrection(ptVid, ptVid.indexOf("video") + 5)?.suggestion, "vídeo");

    // English words ending in -avel/-ivel/-ario etc. never mangled
    for (const w of ["travel", "level", "novel", "camera", "area", "whenever", "scroll", "sidebar"]) {
      const s = `please check ${w} `;
      assert.equal(findComposerCorrection(s, s.length), null, `should not alter English word "${w}"`);
    }
  });

  it("handles phrase-gated Portuguese homographs e -> é and esta -> está only after boundary", () => {
    assert.equal(findComposerCorrection("isso e", 6), null, "do not flash mid-word before space");
    assert.equal(findComposerCorrection("isso e ", 7)?.suggestion, "é");
    assert.equal(findComposerCorrection("voce e eu ", 7), null);
    assert.equal(findComposerCorrection("nao esta ", 9)?.suggestion, "está");
  });

  it("fixes English typos and contractions and preserves casing", () => {
    assert.equal(findComposerCorrection("I dont know", 6)?.suggestion, "don't");
    assert.equal(findComposerCorrection("odeio digitar acentuação in this composer dont", 46)?.suggestion, "don't");
    assert.equal(findComposerCorrection("Dont forget", 4)?.suggestion, "Don't");
    assert.equal(findComposerCorrection("recieve", 7)?.suggestion, "receive");
    assert.equal(findComposerCorrection("DEFINATELY", 10)?.suggestion, "DEFINITELY");
    assert.equal(findComposerCorrection("Nao", 3)?.suggestion, "Não");
    assert.equal(findComposerCorrection("NAO", 3)?.suggestion, "NÃO");
  });

  it("fixes distance-1 transpositions in both languages", () => {
    assert.equal(findComposerCorrection("fomr", 4)?.suggestion, "form");
    assert.equal(findComposerCorrection("poruqe", 6)?.suggestion, "porque");
    assert.equal(findComposerCorrection("quando qunado", 13)?.suggestion, "quando");
  });

  it("skips code spans, fenced blocks, URLs, paths, slash commands, and dismissed words", () => {
    assert.equal(findComposerCorrection("run `nao`", 8), null);
    assert.equal(findComposerCorrection("```\nnao", 7), null);
    assert.equal(findComposerCorrection("/nao", 4), null);
    assert.equal(findComposerCorrection("https://example.com/nao", 23), null);
    assert.equal(findComposerCorrection("src/nao", 7), null);
    assert.equal(findComposerCorrection("myNao", 5), null);
    assert.equal(findComposerCorrection("nao", 3, new Set(["nao"])), null);
  });

  it("applies replacement cleanly with and without trailing space", () => {
    const s1 = "digitando acentuacao";
    const c1 = findComposerCorrection(s1, s1.length)!;
    assert.deepEqual(applyComposerCorrection(s1, s1.length, c1), {
      text: "digitando acentuação",
      caret: "digitando acentuação".length,
    });

    const s2 = "digitando acentuacao ";
    const c2 = findComposerCorrection(s2, s2.length)!;
    assert.deepEqual(applyComposerCorrection(s2, s2.length, c2), {
      text: "digitando acentuação ",
      caret: "digitando acentuação ".length,
    });
  });

  it("keeps the completed word through one following word and preserves the insertion point", () => {
    const prefix = "fix the functon, ";
    const hit = findComposerCorrection(prefix, prefix.length)!;
    assert.equal(hit.suggestion, "function");
    for (const suffix of ["", "p", "pl", "please"]) {
      const text = prefix + suffix;
      const completed = completedSpellText(text, text.length);
      assert.equal(completed, prefix);
      assert.ok(isCorrectionStillAligned(hit, completed, completed.length));
      const expected = "fix the function, " + suffix;
      assert.deepEqual(applyComposerCorrection(text, text.length, hit), { text: expected, caret: expected.length });
    }
    assert.equal(completedSpellText(prefix + "please", prefix.length - 4), "");
    assert.equal(completedSpellText("teh\nnext", 8), "");
    const next = prefix + "please ";
    assert.equal(isCorrectionStillAligned(hit, next, next.length), false);
  });

  it("shares punctuation, earlier edits and stale-token guards with the worker", () => {
    for (const [typed, want] of [["voce", "você"], ["fucionando", "funcionando"], ["programing", "programming"]]) {
      for (const suffix of ["", " ", ", ", ".  ", "!?", "… ", ") "]) {
        const text = typed + suffix;
        const hit = findComposerCorrection(text, text.length)!;
        assert.equal(hit?.suggestion, want, text);
        assert.ok(isCorrectionStillAligned(hit, text, text.length));
        assert.deepEqual(applyComposerCorrection(text, text.length, hit), { text: want + suffix, caret: want.length + suffix.length });
      }
    }
    const earlier = "a functon here";
    const hit = findComposerCorrection(earlier, 5)!;
    assert.deepEqual(applyComposerCorrection(earlier, 5, hit), { text: "a function here", caret: 10 });
    for (const text of ["a function", "a functons", "a functon.ts", "a functon_id", "a functon2", "a functon-name", "@/functon"]) {
      assert.equal(isCorrectionStillAligned(hit, text, 5), false, text);
      assert.equal(findComposerCorrection(text, 5), null, text);
    }
    const quoted = "say 'teh' ";
    const qHit = findComposerCorrection(quoted, quoted.length)!;
    assert.equal(qHit?.suggestion, "the");
    assert.ok(isCorrectionStillAligned(qHit, quoted, quoted.length));
    assert.deepEqual(applyComposerCorrection(quoted, quoted.length, qHit), { text: "say 'the' ", caret: 10 });
  });
});
