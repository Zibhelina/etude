import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SpellEngine,
  damerauLevenshtein,
  foldForLocale,
  parseSpellDict,
} from "../web/src/lib/spell-engine.ts";
import {
  IME_SPELL_LOCALES,
  LATIN_SPELL_LOCALES,
  SPELL_LOCALE_MODE,
  SUPPORTED_SPELL_LOCALES,
  addIgnoredWord,
  addSpellLanguage,
  effectiveSpellLanguages,
  getSpellPrefs,
  removeIgnoredWord,
  removeSpellLanguage,
  resolveAutoSpellLanguages,
  setSpellAuto,
  setSpellEnabled,
  setSpellSubToggle,
} from "../web/src/lib/spell-prefs.ts";

const EN_DICT = `
# etude-dict v1 en
[words]
the\t76
to\t74
and\t73
this\t69
that\t68
want\t64
watch\t58
please\t57
turn\t56
on\t70
no\t66
a\t75
so\t65
fix\t55
lunch\t52
ate\t49
earlier\t51
right\t60
now\t62
true\t57
video\t58
audio\t52
area\t56
camera\t54
radio\t53
cafe\t47
cam\t42
composer\t48
travel\t54
level\t56
form\t58
receive\t54
definitely\t52
remember\t58
separate\t53
development\t55
environment\t54
rareword\t32
band\t52
bank\t50

[contractions]
dont\tdon't
cant\tcan't
wont\twon't
im\tI'm
ive\tI've

[typos]
teh\tthe
recieve\treceive
definately\tdefinitely
`;

const PT_DICT = `
# etude-dict v1 pt-BR
[words]
não\t72
você\t68
também\t64
então\t63
acentuação\t46
língua\t55
código\t54
página\t56
quando\t64
porque\t63
digitando\t45
corrigir\t48
palavras\t52
assiste\t47
agora\t63
quero\t59
ficar\t56
aqui\t62
amanhã\t57
testar\t49
isso\t65
esse\t63
essa\t62
eu\t69
o\t76
a\t75
um\t71
uma\t70
no\t68
na\t67
do\t71
da\t70
pra\t61
vou\t60
espaço\t55
vídeo\t57
áudio\t50
área\t56
café\t54
e\t75
é\t73
esta\t58
está\t65
avó\t45
avô\t44
público\t56
configuração\t50

[typos]
excessao\texceção

[homographs]
e\té\tisso,ele,ela,aqui,que,nao,não
esta\testá\tnao,não,ele,ela,isso,aqui,como
to\ttô\t*
ta\ttá\t*
so\tsó\t*
ate\taté\t*
ja\tjá\t*
la\tlá\t*
ne\tné\t*
`;

const ES_DICT = `
# etude-dict v1 es
[words]
español\t60
el\t76
la\t75
un\t71
una\t70
este\t63
esta\t62
quiero\t58
hablar\t56
vídeo\t55
café\t54
también\t64
`;

const FR_DICT = `
# etude-dict v1 fr
[words]
français\t61
cœur\t55
être\t68
le\t76
la\t75
un\t71
une\t70
ce\t67
cette\t64
café\t56
bonjour\t58

[contractions]
cest\tc'est
jai\tj'ai
`;

const DE_DICT = `
# etude-dict v1 de
[words]
über\t66
Straße\t56
Änderung\t54
änderung\t40
können\t64
für\t68
neue\t59
feuer\t50
Wohnung\t55
Entwicklung\t54
`;

const PL_DICT = `
# etude-dict v1 pl
[words]
człowiek\t59
Łódź\t51
dziękuję\t54
`;

const TR_DICT = `
# etude-dict v1 tr
[words]
çok\t66
değil\t63
ışık\t54
İstanbul\t59
`;

const VI_DICT = `
# etude-dict v1 vi
[words]
tiếng\t58
Việt\t60
bạn\t55
bản\t51
bán\t50
cảm\t54
ơn\t54
không\t66
khống\t42

[phrases]
tieng viet\ttiếng Việt
cam on\tcảm ơn
`;

const RU_DICT = `
# etude-dict v1 ru
[words]
ёлка\t49
мой\t64
мои\t60
привет\t58
`;

const UK_DICT = `
# etude-dict v1 uk
[words]
їжак\t44
історія\t56
привіт\t58
`;

const HI_DICT = `
# etude-dict v1 hi
[words]
किताब\t55
हिन्दी\t58
नमस्ते\t56
उपयोगिता\t54
`;

function createFullEngine(): SpellEngine {
  const engine = new SpellEngine();
  engine.loadPack(parseSpellDict("en", "plain", EN_DICT));
  engine.loadPack(parseSpellDict("pt-BR", "latin-fold", PT_DICT));
  engine.loadPack(parseSpellDict("es", "latin-fold", ES_DICT));
  engine.loadPack(parseSpellDict("fr", "latin-fold", FR_DICT));
  engine.loadPack(parseSpellDict("de", "latin-fold", DE_DICT));
  engine.loadPack(parseSpellDict("pl", "latin-fold", PL_DICT));
  engine.loadPack(parseSpellDict("tr", "latin-fold", TR_DICT));
  engine.loadPack(parseSpellDict("vi", "vi-conservative", VI_DICT));
  engine.loadPack(parseSpellDict("ru", "cyrillic-yo", RU_DICT));
  engine.loadPack(parseSpellDict("uk", "cyrillic", UK_DICT));
  engine.loadPack(parseSpellDict("hi", "indic", HI_DICT));
  return engine;
}

describe("parseSpellDict", () => {
  it("parses words, contractions, phrases, typos, and homographs including CRLF and comments", () => {
    const raw = [
      "# etude-dict v1 pt-BR",
      "",
      "[words]",
      "não\t72",
      "Änderung\t54",
      "# comment inside section",
      "[contractions]",
      "cest\tc'est",
      "[phrases]",
      "tieng   viet\ttiếng Việt",
      "[typos]",
      "excessao\texceção",
      "[homographs]",
      "e\té\tisso, ele , ela",
      "to\ttô\t*",
      "[unknown_future_section]",
      "ignored\trow",
    ].join("\r\n");

    const parsed = parseSpellDict("pt-BR", "latin-fold", raw);
    assert.equal(parsed.locale, "pt-BR");
    assert.equal(parsed.mode, "latin-fold");
    assert.deepEqual(parsed.words, [
      { word: "não", zipf: 72 },
      { word: "Änderung", zipf: 54 },
    ]);
    assert.equal(parsed.contractions.get("cest"), "c'est");
    assert.equal(parsed.phrases.get("tieng viet"), "tiếng Việt");
    assert.equal(parsed.typos.get("excessao"), "exceção");
    const eRules = parsed.homographs.get("e");
    assert.ok(eRules && eRules.length === 1);
    assert.equal(eRules[0].replacement, "é");
    assert.equal(eRules[0].wildcard, false);
    assert.deepEqual([...eRules[0].triggers].sort(), ["ela", "ele", "isso"]);
    const toRules = parsed.homographs.get("to");
    assert.ok(toRules && toRules[0].wildcard === true);
  });
});

describe("foldForLocale Unicode safety", () => {
  it("folds non-NFD Latin characters safely across languages", () => {
    // Polish ł -> l
    assert.equal(foldForLocale("człowiek", "latin-fold", "pl"), "czlowiek");
    assert.equal(foldForLocale("Łódź", "latin-fold", "pl"), "lodz");
    // Vietnamese đ -> d
    assert.equal(foldForLocale("đi", "vi-conservative", "vi"), "di");
    assert.equal(foldForLocale("Đà", "vi-conservative", "vi"), "da");
    assert.equal(foldForLocale("tiếng", "vi-conservative", "vi"), "tieng");
    // Turkish ı -> i, İ -> i, I -> i
    assert.equal(foldForLocale("ışık", "latin-fold", "tr"), "isik");
    assert.equal(foldForLocale("İstanbul", "latin-fold", "tr"), "istanbul");
    assert.equal(foldForLocale("Işık", "latin-fold", "tr"), "isik");
    assert.equal(foldForLocale("değil", "latin-fold", "tr"), "degil");
    // German ß -> ss
    assert.equal(foldForLocale("Straße", "latin-fold", "de"), "strasse");
    assert.equal(foldForLocale("GROẞ", "latin-fold", "de"), "gross");
    // French œ -> oe, æ -> ae
    assert.equal(foldForLocale("cœur", "latin-fold", "fr"), "coeur");
    assert.equal(foldForLocale("Cœur", "latin-fold", "fr"), "coeur");
    assert.equal(foldForLocale("æquo", "latin-fold", "fr"), "aequo");
    // Dutch ĳ -> ij
    assert.equal(foldForLocale("ĳs", "latin-fold", "nl"), "ijs");
    assert.equal(foldForLocale("Ĳssel", "latin-fold", "nl"), "ijssel");
  });

  it("folds ONLY ё -> е for Russian while preserving й, and never strips Ukrainian or Hindi", () => {
    assert.equal(foldForLocale("ёлка", "cyrillic-yo", "ru"), "елка");
    assert.equal(foldForLocale("Ёлка", "cyrillic-yo", "ru"), "елка");
    // Preserves й distinct from и (even when supplied in NFD!)
    assert.equal(foldForLocale("мой", "cyrillic-yo", "ru"), "мой");
    assert.equal(foldForLocale("мои\u0306", "cyrillic-yo", "ru"), "мой");
    assert.equal(foldForLocale("е\u0308лка", "cyrillic-yo", "ru"), "елка");
    // Never strips combining marks on Ukrainian, Hindi, plain, or IME locales
    assert.equal(foldForLocale("їжак", "cyrillic", "uk"), null);
    assert.equal(foldForLocale("किताब", "indic", "hi"), null);
    assert.equal(foldForLocale("हिन्दी", "indic", "hi"), null);
    assert.equal(foldForLocale("cafe", "plain", "en"), null);
    assert.equal(foldForLocale("bahasa", "plain", "id"), null);
    assert.equal(foldForLocale("日本語", "ime", "ja"), null);
  });
});

describe("SpellEngine multilingual suggestions & code-switching", () => {
  const engine = createFullEngine();

  it("handles mixed pt-BR + en sentences with zero false positives on valid words", () => {
    const langs = ["pt-BR", "en"] as const;
    const mixed = "quando to digitando acentuacao no composer dont travel level";

    // Valid English words stay completely untouched
    for (const w of ["composer", "travel", "level"]) {
      const end = mixed.indexOf(w) + w.length;
      assert.equal(engine.suggest(mixed, end, { languages: langs }), null, `should not alter "${w}"`);
    }

    // Portuguese diacritic restored mid-sentence
    const atAcent = mixed.indexOf("acentuacao") + "acentuacao".length;
    const cAcent = engine.suggest(mixed, atAcent, { languages: langs });
    assert.equal(cAcent?.suggestion, "acentuação");
    assert.equal(cAcent?.lang, "pt-BR");
    assert.equal(cAcent?.kind, "diacritic");

    // English contraction restored inside mixed sentence
    const atDont = mixed.indexOf("dont") + "dont".length;
    const cDont = engine.suggest(mixed, atDont, { languages: langs });
    assert.equal(cDont?.suggestion, "don't");
    assert.equal(cDont?.lang, "en");
    assert.equal(cDont?.kind, "contraction");

    // Curated Portuguese typo
    assert.equal(engine.suggest("excessao", 8, { languages: langs })?.suggestion, "exceção");

    // Context-gated homographs: "to " / "ate " / "so "
    const atPtTo = mixed.indexOf("to ") + 3;
    assert.equal(engine.suggest(mixed, atPtTo, { languages: langs })?.suggestion, "tô");
    const enTo = "I want to fix this right now";
    assert.equal(engine.suggest(enTo, enTo.indexOf("to ") + 3, { languages: langs }), null);

    const enAte = "I ate lunch earlier";
    assert.equal(engine.suggest(enAte, enAte.indexOf("ate ") + 4, { languages: langs }), null);
    const ptAte = "vou ficar aqui ate amanhã";
    assert.equal(engine.suggest(ptAte, ptAte.indexOf("ate ") + 4, { languages: langs })?.suggestion, "até");

    // Phrase-gated "e -> é" requires trailing boundary and no sentence break
    assert.equal(engine.suggest("isso e", 6, { languages: langs }), null);
    assert.equal(engine.suggest("isso e ", 7, { languages: langs })?.suggestion, "é");
    assert.equal(engine.suggest("isso. e ", 8, { languages: langs }), null);
    assert.equal(engine.suggest("você e eu ", 7, { languages: langs }), null);

    // Cognate exception: "video" untouched in English, restored in strong PT context after determiner
    const enVid = "watch this video please";
    assert.equal(engine.suggest(enVid, enVid.indexOf("video") + 5, { languages: langs }), null);
    const ptVid = "assiste esse video agora";
    assert.equal(engine.suggest(ptVid, ptVid.indexOf("video") + 5, { languages: langs })?.suggestion, "vídeo");
    assert.equal(engine.suggest("no video", 8, { languages: langs }), null);

    // Conservative pt-BR fallback suffix rule for rare >=7-char words beyond dictionary
    assert.equal(engine.suggest("deserializacao", 14, { languages: langs })?.suggestion, "deserialização");
    assert.equal(engine.suggest("configuracoes", 13, { languages: langs })?.suggestion, "configurações");
    assert.equal(engine.suggest("unravel", 7, { languages: ["pt-BR"] }), null);
  });

  it("restores accents, ligatures, and contractions in es, fr, de, pl, tr, vi, and ru", () => {
    // Spanish
    assert.equal(engine.suggest("espanol", 7, { languages: ["es", "en"] })?.suggestion, "español");
    // French
    assert.equal(engine.suggest("francais", 8, { languages: ["fr", "en"] })?.suggestion, "français");
    assert.equal(engine.suggest("coeur", 5, { languages: ["fr", "en"] })?.suggestion, "cœur");
    const cFr = engine.suggest("cest", 4, { languages: ["fr", "en"] });
    assert.equal(cFr?.suggestion, "c'est");
    assert.equal(cFr?.kind, "contraction");
    // German (including canonical noun capitalization & deduplicating änderung/Änderung + digraphs)
    assert.equal(engine.suggest("uber", 4, { languages: ["de", "en"] })?.suggestion, "über");
    assert.equal(engine.suggest("strasse", 7, { languages: ["de", "en"] })?.suggestion, "Straße");
    assert.equal(engine.suggest("anderung", 8, { languages: ["de", "en"] })?.suggestion, "Änderung");
    assert.equal(engine.suggest("ueber", 5, { languages: ["de", "en"] })?.suggestion, "über");
    assert.equal(engine.suggest("aenderung", 9, { languages: ["de", "en"] })?.suggestion, "Änderung");
    // Valid English/German words containing ue/eu stay untouched
    assert.equal(engine.suggest("true", 4, { languages: ["de", "en"] }), null);
    assert.equal(engine.suggest("neue", 4, { languages: ["de", "en"] }), null);
    assert.equal(engine.suggest("feuer", 5, { languages: ["de", "en"] }), null);
    // Polish
    assert.equal(engine.suggest("czlowiek", 8, { languages: ["pl", "en"] })?.suggestion, "człowiek");
    // Turkish
    assert.equal(engine.suggest("cok", 3, { languages: ["tr", "en"] })?.suggestion, "çok");
    assert.equal(engine.suggest("degil", 5, { languages: ["tr", "en"] })?.suggestion, "değil");
    assert.equal(engine.suggest("isik", 4, { languages: ["tr", "en"] })?.suggestion, "ışık");
    assert.equal(engine.suggest("Işık", 4, { languages: ["tr", "en"] }), null);
    assert.equal(engine.suggest("DEGIL", 5, { languages: ["tr", "en"] })?.suggestion, "DEĞİL");
    // Vietnamese: phrase lookback + conservative 12x monosyllable ratio
    const viPhrase = engine.suggest("tieng viet", 10, { languages: ["vi", "en"] });
    assert.equal(viPhrase?.suggestion, "tiếng Việt");
    assert.equal(viPhrase?.start, 0);
    assert.equal(viPhrase?.end, 10);
    assert.equal(engine.suggest("cam on", 6, { languages: ["vi", "en"] })?.suggestion, "cảm ơn");
    // English context blocks Vietnamese phrase when both tokens are valid English words
    assert.equal(engine.suggest("please turn the cam on", 22, { languages: ["vi", "en"] }), null);
    // Low-ratio Vietnamese monosyllable suppressed (bạn 55 vs bản 51 -> ~2.5x < 12x)
    assert.equal(engine.suggest("ban", 3, { languages: ["vi", "en"] }), null);
    // High-ratio Vietnamese word restored (không 66 vs khống 42 -> 251x >= 12x)
    assert.equal(engine.suggest("khong", 5, { languages: ["vi", "en"] })?.suggestion, "không");
    // Russian: ёлка restored while мой stays untouched
    assert.equal(engine.suggest("елка", 4, { languages: ["ru", "en"] })?.suggestion, "ёлка");
    assert.equal(engine.suggest("Елка", 4, { languages: ["ru", "en"] })?.suggestion, "Ёлка");
    assert.equal(engine.suggest("мой", 3, { languages: ["ru", "en"] }), null);
    // Ukrainian & Hindi valid words untouched (zero combining-mark corruption)
    assert.equal(engine.suggest("їжак", 4, { languages: ["uk"] }), null);
    assert.equal(engine.suggest("किताब", 5, { languages: ["hi"] }), null);
    assert.equal(engine.suggest("हिन्दी", 6, { languages: ["hi"] }), null);
  });

  it("suppresses near-tied accented homographs (avó vs avô)", () => {
    // avó (45) vs avô (44) -> ratio 10^0.1 ~= 1.26 < 4.0
    assert.equal(engine.suggest("avo", 3, { languages: ["pt-BR"] }), null);
  });

  it("respects accents and typos sub-toggles", () => {
    const langs = ["pt-BR", "en"] as const;
    assert.equal(engine.suggest("acentuacao", 10, { languages: langs, accents: false, typos: true }), null);
    assert.equal(engine.suggest("dont", 4, { languages: langs, accents: false, typos: true })?.suggestion, "don't");
    assert.equal(engine.suggest("recieve", 7, { languages: langs, accents: false, typos: true })?.suggestion, "receive");

    assert.equal(engine.suggest("acentuacao", 10, { languages: langs, accents: true, typos: false })?.suggestion, "acentuação");
    assert.equal(engine.suggest("dont", 4, { languages: langs, accents: true, typos: false }), null);
    assert.equal(engine.suggest("recieve", 7, { languages: langs, accents: true, typos: false }), null);
    assert.equal(engine.suggest("fomr", 4, { languages: langs, accents: true, typos: false }), null);

    assert.equal(engine.suggest("acentuacao", 10, { languages: langs, accents: false, typos: false }), null);
  });

  it("suppresses ignored personal dictionary words and dismissed tokens", () => {
    const langs = ["pt-BR", "en", "vi"] as const;
    assert.equal(engine.suggest("acentuacao", 10, { languages: langs, ignored: new Set(["acentuacao"]) }), null);
    assert.equal(engine.suggest("Acentuacao", 10, { languages: langs, ignored: new Set(["acentuacao"]) }), null);
    assert.equal(engine.suggest("dont", 4, { languages: langs, dismissed: new Set(["dont"]) }), null);
    assert.equal(engine.suggest("tieng viet", 10, { languages: langs, ignored: new Set(["tieng viet"]) }), null);
    assert.equal(engine.suggest("tieng viet", 10, { languages: langs, dismissed: new Set(["tieng viet"]) }), null);
    const tailOnly = engine.suggest("tieng viet", 10, { languages: langs, ignored: new Set(["tieng"]) });
    assert.notEqual(tailOnly?.suggestion, "tiếng Việt");
  });

  it("skips code blocks, backticks, slash commands, URLs, emails, paths, mentions, acronyms, and slang", () => {
    const langs = ["pt-BR", "en"] as const;
    assert.equal(engine.suggest("run `acentuacao`", 15, { languages: langs }), null);
    assert.equal(engine.suggest("```\nacentuacao", 14, { languages: langs }), null);
    assert.equal(engine.suggest("/acentuacao", 11, { languages: langs }), null);
    assert.equal(engine.suggest("https://example.com/acentuacao", 30, { languages: langs }), null);
    assert.equal(engine.suggest("acentuacao@example.com", 10, { languages: langs }), null);
    assert.equal(engine.suggest("src/acentuacao", 14, { languages: langs }), null);
    assert.equal(engine.suggest("@acentuacao", 11, { languages: langs }), null);
    assert.equal(engine.suggest("#acentuacao", 11, { languages: langs }), null);
    assert.equal(engine.suggest("myAcentuacao", 12, { languages: langs }), null);
    assert.equal(engine.suggest("acentuacao2", 10, { languages: langs }), null);
    assert.equal(engine.suggest("foo_acentuacao", 14, { languages: langs }), null);
    assert.equal(engine.suggest("don't", 5, { languages: langs }), null);
    // Short ALL-CAPS acronyms (<= 4 chars) skipped
    for (const ac of ["AI", "API", "URL", "SQL", "CPU", "NAO", "UBER"]) {
      assert.equal(engine.suggest(ac, ac.length, { languages: ["pt-BR", "en", "de"] }), null);
    }
    // Casual chat slang allowlist skipped
    for (const s of ["ok", "lol", "idk", "btw", "vc", "tbm", "pq", "blz", "vlw", "kkk"]) {
      assert.equal(engine.suggest(s, s.length, { languages: langs }), null);
    }
  });

  it("performs SymSpell distance-1/2 typo correction, skips ambiguous ties, and skips mid-sentence proper nouns", () => {
    const langs = ["en", "pt-BR"] as const;
    // Distance-1 adjacent transposition works anytime at length >= 4
    assert.equal(engine.suggest("fomr", 4, { languages: langs })?.suggestion, "form");
    assert.equal(engine.suggest("poruqe", 6, { languages: langs })?.suggestion, "porque");
    // Unaccented transposition in latin-fold recovers accented word
    assert.equal(engine.suggest("espcao", 6, { languages: langs })?.suggestion, "espaço");
    // Dead-end non-prefix typos suggest on pause without waiting for Space, while valid prefixes stay quiet
    assert.equal(engine.suggest("seperate", 8, { languages: langs })?.suggestion, "separate");
    assert.equal(engine.suggest("seperate ", 9, { languages: langs })?.suggestion, "separate");
    // A missing internal letter in a frequent long word is safe before a space. An unfinished prefix isn't.
    assert.equal(engine.suggest("enviroment", 10, { languages: langs })?.suggestion, "environment");
    assert.equal(engine.suggest("environmen", 10, { languages: langs }), null);
    // Distance-2 works on dead-end prefixes (length >= 6, high zipf >= 42) and after boundary
    assert.equal(engine.suggest("envronmnt", 9, { languages: langs })?.suggestion, "environment");
    assert.equal(engine.suggest("envronmnt ", 10, { languages: langs })?.suggestion, "environment");
    assert.equal(engine.suggest("develpment ", 11, { languages: langs })?.suggestion, "development");
    // Trailing keysmash on a frequent base word is stripped cleanly without mangling derived words
    assert.equal(engine.suggest("environmentdkj", 14, { languages: langs })?.suggestion, "environment");
    assert.equal(engine.suggest("environmentdkj ", 15, { languages: langs })?.suggestion, "environment");
    assert.equal(engine.suggest("environmenting ", 15, { languages: langs }), null);
    assert.equal(engine.suggest("Gud ", 4, { languages: langs })?.suggestion, "Good");
    // Low-zipf word (rareword zipf=32 < 42) must NOT trigger distance-2 correction
    assert.equal(engine.suggest("rxrewxrd ", 9, { languages: langs }), null);
    // Ambiguous distance-1 tie (band 52 vs bank 50 -> gap 2 < 6) suppressed
    assert.equal(engine.suggest("banz ", 5, { languages: langs }), null);
    // Mid-sentence capitalized proper noun skipped for non-German locales
    assert.equal(engine.suggest("ask Remmeber ", 13, { languages: ["en"] }), null);
    // Sentence-start capitalized typo IS fixed
    assert.equal(engine.suggest("Remmeber ", 9, { languages: ["en"] })?.suggestion, "Remember");
    assert.equal(engine.suggest("Hi. Remmeber ", 13, { languages: ["en"] })?.suggestion, "Remember");
    // German mid-sentence capitalized noun typo IS fixed
    assert.equal(engine.suggest("die Wohnnug ", 12, { languages: ["de", "en"] })?.suggestion, "Wohnung");
    // Grapheme-safe Devanagari distance (किताब vs कताब = 1 grapheme edit; missing vowel matra ो)
    assert.equal(damerauLevenshtein("किताब", "कताब", 2, "indic"), 1);
    assert.equal(engine.suggest("उपयगिता ", 8, { languages: ["hi"] })?.suggestion, "उपयोगिता");
  });

  it("suggests high-confidence missing letters on pause and inside earlier words", () => {
    const e = new SpellEngine();
    e.loadPack(parseSpellDict("en", "plain", EN_DICT + "\n[words]\nfunction\t48\nprogramming\t44"));
    e.loadPack(parseSpellDict("pt-BR", "latin-fold", PT_DICT + "\n[words]\nfuncionando\t42\nconserta\t31"));
    for (const languages of [["en", "pt-BR"], ["pt-BR", "en"]] as const) {
      for (const [word, want] of [["fucionando", "funcionando"], ["programing", "programming"], ["functon", "function"]]) {
        const text = "fix isso " + word;
        for (const suffix of ["", " ", ". ", "?! ", ",  "]) {
          const result = e.suggest(text + suffix, text.length + suffix.length, { languages });
          assert.equal(result?.suggestion, want);
          assert.equal(result?.original, word);
        }
        assert.equal(e.suggest(text + " now", text.length - 2, { languages })?.suggestion, want);
        assert.equal(e.suggest(text, text.length, { languages, typos: false }), null);
        assert.equal(e.suggest(text, text.length, { languages, dismissed: new Set([word]) }), null);
        assert.equal(e.suggest(text, text.length, { languages, ignored: new Set([word]) }), null);
      }
      for (const word of ["funcionando", "function", "conserta", "programming", "programmin", "rareord", "ask Functon", "src/functon", "test-functon", "functon.ts", "myFuncton", "functon2", "functon_id", "https://example.test/functon"]) {
        assert.equal(e.suggest(word, word.length, { languages }), null, word);
      }
    }
  });

  it("counts missing accents as Portuguese context while protecting valid English and slang", () => {
    const languages = ["en", "pt-BR"] as const;
    for (const [text, want] of [["nao ta ", "tá"], ["voce ja ", "já"], ["nao esta, ", "está"]]) {
      assert.equal(engine.suggest(text, text.length, { languages })?.suggestion, want, text);
    }
    for (const text of ["I want to ", "I ate ", "nao ta", "ta ", "to ", "vc ", "tb ", "pq ", "tbm ", "blz ", "kk ", "kdkdkdk ", "pra ", "pro "]) {
      assert.equal(engine.suggest(text, text.length, { languages }), null, text);
    }
  });

  it("supports loadPack, hasLocale, and unloadLocale cleanly", () => {
    const e = new SpellEngine();
    assert.equal(e.hasLocale("es"), false);
    e.loadPack(parseSpellDict("es", "latin-fold", ES_DICT));
    assert.equal(e.hasLocale("es"), true);
    assert.equal(e.suggest("espanol", 7, { languages: ["es"] })?.suggestion, "español");
    e.unloadLocale("es");
    assert.equal(e.hasLocale("es"), false);
    assert.equal(e.suggest("espanol", 7, { languages: ["es"] }), null);
  });
});

describe("spell-prefs auto-seeding & actions", () => {
  it("exports locale mode table, supported locales, IME locales, and Latin set", () => {
    assert.equal(SPELL_LOCALE_MODE["pt-BR"], "latin-fold");
    assert.equal(SPELL_LOCALE_MODE.vi, "vi-conservative");
    assert.equal(SPELL_LOCALE_MODE.en, "plain");
    assert.equal(SPELL_LOCALE_MODE.id, "plain");
    assert.equal(SPELL_LOCALE_MODE.ru, "cyrillic-yo");
    assert.equal(SPELL_LOCALE_MODE.uk, "cyrillic");
    assert.equal(SPELL_LOCALE_MODE.hi, "indic");
    assert.deepEqual(IME_SPELL_LOCALES, ["ja", "ko", "zh-CN", "zh-TW"]);
    assert.equal(SUPPORTED_SPELL_LOCALES.length, 14);
    assert.equal(LATIN_SPELL_LOCALES.size, 11);
  });

  it("seeds auto languages skipping CJK IME, capping at 3, and falling back to en", () => {
    assert.deepEqual(resolveAutoSpellLanguages("ja", ["ja-JP", "ko-KR", "zh-CN"]), ["en"]);
    assert.deepEqual(resolveAutoSpellLanguages("ja", ["ja-JP", "pt-PT"]), ["pt-BR"]);
    assert.deepEqual(
      resolveAutoSpellLanguages("pt-BR", ["pt-BR", "en-US", "es-MX", "fr-FR", "de-DE"]),
      ["pt-BR", "en", "es"],
    );
    assert.deepEqual(resolveAutoSpellLanguages("en", ["zh-Hant-TW", "in-ID", "ko"]), ["en", "id"]);
    assert.deepEqual(resolveAutoSpellLanguages("sv-SE", ["nb-NO"]), ["en"]);
  });

  it("respects single-language auto detection and explicit custom preferences", () => {
    assert.deepEqual(resolveAutoSpellLanguages("en", ["en-US", "en"]), ["en"]);
    assert.deepEqual(resolveAutoSpellLanguages("pt-BR", ["pt-PT"]), ["pt-BR"]);
    assert.deepEqual(resolveAutoSpellLanguages("fr", ["fr-FR"]), ["fr"]);
    const prefs = { ...getSpellPrefs(), mode: "custom" as const };
    assert.deepEqual(effectiveSpellLanguages({ ...prefs, languages: ["en", "pt-BR"] }, "en", ["en"]), ["en", "pt-BR"]);
    assert.deepEqual(effectiveSpellLanguages({ ...prefs, languages: ["en"] }, "pt-BR", ["pt"]), ["en"]);
    assert.deepEqual(effectiveSpellLanguages({ ...prefs, languages: ["pt-BR"] }, "en", ["en"]), ["pt-BR"]);
  });

  it("manages custom languages (min-1 guard), auto-off sub-toggles, and ignored words", () => {
    setSpellEnabled(true);
    setSpellAuto();

    // Freezes resolved list when adding in auto mode
    addSpellLanguage("fr", "pt-BR");
    const afterAdd = getSpellPrefs();
    assert.equal(afterAdd.mode, "custom");
    assert.ok(afterAdd.languages.includes("pt-BR"));
    assert.ok(afterAdd.languages.includes("fr"));

    // Removes languages down to 1, never below 1
    for (const id of [...afterAdd.languages]) {
      removeSpellLanguage(id, "pt-BR");
    }
    assert.equal(getSpellPrefs().languages.length, 1);

    // Turning both sub-toggles off auto-disables master enabled
    setSpellSubToggle("accents", false);
    assert.equal(getSpellPrefs().enabled, true);
    setSpellSubToggle("typos", false);
    assert.equal(getSpellPrefs().enabled, false);
    // Turning one back on re-enables master
    setSpellSubToggle("accents", true);
    assert.equal(getSpellPrefs().enabled, true);
    assert.equal(getSpellPrefs().accents, true);
    assert.equal(getSpellPrefs().typos, false);

    // Re-enabling master when both off restores both
    setSpellSubToggle("accents", false);
    assert.equal(getSpellPrefs().enabled, false);
    setSpellEnabled(true);
    assert.equal(getSpellPrefs().enabled, true);
    assert.equal(getSpellPrefs().accents, true);
    assert.equal(getSpellPrefs().typos, true);

    // Ignored words normalize, deduplicate, and skip whitespace
    addIgnoredWord("   ");
    addIgnoredWord("  FooBar ");
    addIgnoredWord("foobar");
    assert.deepEqual(getSpellPrefs().ignored, ["foobar"]);
    removeIgnoredWord("FOOBAR");
    assert.deepEqual(getSpellPrefs().ignored, []);

    // Fallback when custom list is empty
    assert.deepEqual(
      effectiveSpellLanguages(
        { enabled: true, mode: "custom", languages: [], accents: true, typos: true, ignored: [] },
        "es",
        ["en-US"],
      ),
      ["es", "en"],
    );

    // Reset state cleanly
    setSpellAuto();
  });
});
