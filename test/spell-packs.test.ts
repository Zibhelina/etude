import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { APPROVED_LOCALES, type PlannedLocale } from "../src/i18n/locales.ts";
import {
  SPELL_LOCALE_MODE,
  SpellEngine,
  parseSpellDict,
} from "../web/src/lib/spell-engine.ts";

const DICTS_DIR = path.resolve(import.meta.dirname, "../web/public/dicts/v1");

interface ManifestLocale {
  mode: string;
  file?: string;
  words?: number;
  bytes?: number;
  sha256?: string;
}

interface ManifestFile {
  version: number;
  locales: Record<string, ManifestLocale>;
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(DICTS_DIR, "manifest.json"), "utf8"),
) as ManifestFile;

const engine = new SpellEngine();
for (const [locale, info] of Object.entries(manifest.locales)) {
  if (info.mode === "ime") continue;
  const gz = fs.readFileSync(path.join(DICTS_DIR, info.file!));
  const text = zlib.gunzipSync(gz).toString("utf8");
  const loc = locale as PlannedLocale;
  engine.loadPack(parseSpellDict(loc, SPELL_LOCALE_MODE[loc], text));
}

function ask(langs: PlannedLocale[], text: string) {
  return engine.suggest(text, text.length, {
    languages: langs,
    accents: true,
    typos: true,
  });
}

describe("offline spell dictionary packs (v1)", () => {
  it("covers all 18 approved locales with valid gzip payloads and matching sha256/bytes", () => {
    assert.equal(manifest.version, 1);
    for (const loc of APPROVED_LOCALES) {
      const entry = manifest.locales[loc];
      assert.ok(entry, `missing manifest entry for ${loc}`);
      assert.equal(entry.mode, SPELL_LOCALE_MODE[loc], `mode mismatch for ${loc}`);
      if (entry.mode === "ime") continue;
      assert.ok(entry.file, `missing file for ${loc}`);
      const gz = fs.readFileSync(path.join(DICTS_DIR, entry.file));
      assert.equal(gz[0], 0x1f, `${loc} gzip magic[0]`);
      assert.equal(gz[1], 0x8b, `${loc} gzip magic[1]`);
      assert.equal(gz.byteLength, entry.bytes, `byte length mismatch for ${loc}`);
      const digest = crypto.createHash("sha256").update(gz).digest("hex");
      assert.equal(digest, entry.sha256, `sha256 mismatch for ${loc}`);
      assert.ok(engine.hasLocale(loc), `engine failed to load ${loc}`);
    }
  });

  it("handles real English + Brazilian Portuguese code-switching cleanly", () => {
    const bi: PlannedLocale[] = ["en", "pt-BR"];
    const expected: Array<[string, string | null]> = [
      // Portuguese diacritics & context homographs
      ["acentuacao", "acentuação"],
      ["cabecalho", "cabeçalho"],
      ["nao", "não"],
      ["O spell check nao ta ", "tá"],
      ["isso nao ta fucionando", "funcionando"],
      ["funcionando ", null],
      ["conserta ", null],
      ["consertando ", null],
      ["conserte ", null],
      ["implemente ", null],
      ["async ", null],
      ["backend ", null],
      ["voce", "você"],
      ["ingles", "inglês"],
      ["portugues", "português"],
      ["correcao", "correção"],
      ["isso e ", "é"],
      ["isso eh ", "é"],
      ["quando to ", "tô"],
      ["agora ate ", "até"],
      // English contractions & typos (mid-word and boundary)
      ["dont", "don't"],
      ["cant", "can't"],
      ["wont", "won't"],
      ["doesnt", "doesn't"],
      ["recieve", "receive"],
      ["definately", "definitely"],
      ["becuase", "because"],
      ["seperate", "separate"],
      ["teh ", "the"],
      ["fix essa functon, ", "function"],
      ["programing", "programming"],
      ["wierd", "weird"],
      ["thier", "their"],
      ["shoudl", "should"],
      ["woudl", "would"],
      ["jsut", "just"],
      ["langauge", "language"],
      ["englsih", "English"],
      ["corection", "correction"],
      ["sugestion", "suggestion"],
      ["I wnat ", "want"],
      ["I hvae ", "have"],
      ["exmaple ", "example"],
      ["this fast algoritm ", "algorithm"],
      ["esse rapido algoritm ", "algoritmo"],
      ["odeio digitar acentuação in this composer dont", "don't"],
      ["I think im ", "I'm"],
      ["I guess ive ", "I've"],
      // Zero false positives on valid code-switched words
      ["composer", null],
      ["travel", null],
      ["level", null],
      ["I want to fix ", null],
      ["I ate lunch ", null],
      ["I ate ", null],
      ["pretty cool eh ", null],
      ["particular", null],
      ["tmb", null],
      // Prefixes of valid 18k-30k dictionary words stay quiet mid-word
      ["dependenci", null],
      ["directori", null],
      ["clippi", null],
      // Inflected words outside top-30k are not truncated by trailing-keysmash rescue
      ["serialized ", null],
      ["serializes ", null],
      ["commitam ", null],
      // Keysmash and weighted-edit fixes on real packs
      ["Gud morningdkj", "morning"],
      ["diferentej", "diferente"],
      ["coisaa", "coisa"],
      ["helol ", "hello"],
      ["coias ", "coisa"],
    ];
    for (const [text, want] of expected) {
      const hit = ask(bi, text);
      assert.equal(hit?.suggestion ?? null, want, `input ${JSON.stringify(text)}`);
    }
  });

  it("disambiguates cross-locale valid-word collisions using local context", () => {
    assert.equal(ask(["en", "fr"], "I think dont ")?.suggestion, "don't");
    assert.equal(ask(["en", "fr"], "le livre dont "), null);
    assert.equal(ask(["en", "fr"], "ce nest ")?.suggestion, "n'est");
    assert.equal(ask(["en", "fr"], "a bird nest "), null);
    assert.equal(ask(["en", "de"], "I think im ")?.suggestion, "I'm");
    assert.equal(ask(["en", "de"], "ich bin im "), null);
  });

  it("restores diacritics & phrases across the other shipped locale packs", () => {
    assert.equal(ask(["es"], "espanol")?.suggestion, "español");
    assert.equal(ask(["es"], "tambien")?.suggestion, "también");
    assert.equal(ask(["fr"], "francais")?.suggestion, "français");
    assert.equal(ask(["fr"], "coeur")?.suggestion, "cœur");
    assert.equal(ask(["fr"], "cest")?.suggestion, "c'est");
    assert.equal(ask(["de"], "uber")?.suggestion, "über");
    assert.equal(ask(["de"], "strasse")?.suggestion, "Straße");
    assert.equal(ask(["de"], "anderung")?.suggestion, "Änderung");
    assert.equal(ask(["it"], "perche")?.suggestion, "perché");
    assert.equal(ask(["it"], "citta")?.suggestion, "città");
    assert.equal(ask(["pl"], "czlowiek")?.suggestion, "człowiek");
    assert.equal(ask(["tr"], "cok")?.suggestion, "çok");
    assert.equal(ask(["tr"], "icin")?.suggestion, "için");
    assert.equal(ask(["vi"], "tieng viet")?.suggestion, "tiếng Việt");
    assert.equal(ask(["vi"], "cam on")?.suggestion, "cảm ơn");
    assert.equal(ask(["vi"], "ban"), null);
    assert.equal(ask(["ru"], "мой"), null);
    assert.equal(ask(["uk"], "привіт"), null);
    assert.equal(ask(["hi"], "नमस्ते"), null);
  });
});
