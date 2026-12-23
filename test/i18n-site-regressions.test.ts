import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";
import {
  APPROVED_LOCALES,
  extractVariables,
  formatMessage,
  requiredPluralCategories,
  type MessageCatalog,
  type MessageValue,
} from "../src/i18n/index.ts";
import { buildDocsSite, highlightCode } from "../site/docs-build.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = join(ROOT, "i18n", "locales");

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

const SIXTEEN_LOCALES = [
  "es", "fr", "de", "it", "nl", "pl", "ru", "uk",
  "tr", "id", "vi", "hi", "ja", "ko", "zh-CN", "zh-TW",
] as const;

const THIRTEEN_AI_LOCALES = [
  "it", "nl", "pl", "ru", "uk", "tr", "id", "vi", "hi", "ja", "ko", "zh-CN", "zh-TW",
] as const;

const P145_KEY_RE = /^(home\.|decks\.empty\.|agent\.starter\.|settings\.onboarding\.welcome.*V2$|settings\.onboarding\.openHome$|shell\.dock\.ask(?:Label|Aria)$)/;

const P271_TRANSLATABLE_KEYS = [
  "settings.ai.preset.anthropicHint",
  "settings.ai.preset.geminiHint",
  "settings.ai.direct.modelTitle",
  "settings.ai.direct.modelHint",
  "settings.ai.local.title",
  "settings.ai.local.description",
  "settings.ai.local.detect",
  "settings.ai.local.detecting",
  "settings.ai.local.detectedModels",
  "settings.ai.local.noneFound",
  "settings.ai.field.protocol",
  "settings.ai.field.protocolOpenAi",
  "settings.agents.brain.local",
  "settings.agents.brain.connectApiBelow",
  "settings.agents.brain.connectLocalBelow",
  "settings.agents.providers.apiTitle",
  "settings.agents.providers.apiDescDevice",
  "settings.agents.providers.apiDescLocal",
  "settings.agents.providers.connected",
  "settings.agents.providers.addKey",
  "settings.agents.providers.manageKey",
  "settings.agents.providers.getKey",
  "settings.agents.providers.keySaved",
  "settings.agents.providers.keyRemoved",
  "settings.agents.providers.localTitle",
  "settings.agents.providers.localDescription",
  "settings.agents.providers.localSaved",
  "settings.agents.providers.localCleared",
  "settings.agents.providers.localModelsCount",
  "settings.agents.providers.advancedEndpoints",
  "settings.validation.temperatureAnthropic",
] as const;

// Brand/proper nouns and authentic target-language cognates legitimately identical to English.
const BRAND_KEYS_ANY_LOCALE = new Set([
  "shell.dock.askLabel",
  "home.actions.ask",
  "home.blank.tile3d",
  "home.market.deck.flippy.title",
]);

const COGNATES_BY_LOCALE: Record<string, Set<string>> = {
  es: new Set(["home.blank.tilePiano", "home.returning.warmupMinutes", "home.notebook.pdfPage"]),
  fr: new Set(["home.blank.tilePiano", "home.blank.tileCode", "home.actions.note", "home.notebook.title", "home.returning.warmupMinutes", "home.notebook.pdfPage", "home.phone.noteKicker", "home.phone.view.minimal"]),
  de: new Set(["home.blank.tileCode", "home.upcoming.boardMeta", "home.phone.view.ring"]),
  it: new Set(["home.blank.tilePiano", "home.returning.warmupMinutes", "home.notebook.pdfPage"]),
  nl: new Set(["home.blank.tilePiano", "home.blank.tileCode", "home.returning.warmupMinutes", "home.notebook.pdfPage", "home.notebook.canvasItems", "settings.ai.direct.modelTitle", "home.phone.view.ring", "home.phone.view.week"]),
  pl: new Set(["home.returning.warmupMinutes", "settings.ai.direct.modelTitle"]),
  tr: new Set(["settings.ai.direct.modelTitle"]),
  id: new Set(["home.blank.tilePiano", "settings.ai.direct.modelTitle"]),
  vi: new Set(["home.blank.tilePiano"]),
};

describe("bughunt i18n regressions (P1-45 & P2-71)", () => {
  const en = readJson<MessageCatalog>(join(LOCALES_DIR, "en.json"));
  const enKeys = Object.keys(en);
  const p145Keys = enKeys.filter((k) => P145_KEY_RE.test(k));

  it("covers all Home v2 / Empty Library / Onboarding v2 / Ask starter keys across all 16 non-pt-BR locales", () => {
    assert.ok(p145Keys.length >= 152, `expected at least 152 P1-45 keys, got ${p145Keys.length}`);
    const sortedEnKeys = [...enKeys].sort();

    for (const locale of SIXTEEN_LOCALES) {
      const cat = readJson<MessageCatalog>(join(LOCALES_DIR, `${locale}.json`));
      assert.deepEqual(Object.keys(cat).sort(), sortedEnKeys, `${locale}.json key set must match en.json`);

      const allowed = COGNATES_BY_LOCALE[locale] ?? new Set<string>();
      const reqCats = requiredPluralCategories(locale);

      for (const key of p145Keys) {
        const src = en[key];
        const val = cat[key];

        if (typeof src === "string") {
          assert.equal(typeof val, "string", `${locale}:${key} must be a string`);
          assert.deepEqual(extractVariables(val as string), extractVariables(src), `${locale}:${key} placeholders mismatch`);
          if (!BRAND_KEYS_ANY_LOCALE.has(key) && !allowed.has(key)) {
            assert.notEqual(val, src, `${locale}:${key} is still untranslated English: ${JSON.stringify(val)}`);
          }
        } else {
          assert.equal(typeof val, "object", `${locale}:${key} must be a plural object`);
          const forms = val as Record<string, string>;
          const enForms = Object.values(src);
          for (const category of reqCats) {
            assert.equal(typeof forms[category], "string", `${locale}:${key} missing CLDR category "${category}"`);
            if (!allowed.has(key)) {
              assert.ok(
                !enForms.includes(forms[category]),
                `${locale}:${key}.${category} still contains raw English: ${JSON.stringify(forms[category])}`,
              );
            }
          }
        }
      }
    }
  });

  it("covers all AI & Local-Server Settings keys across all 13 previously missing locales (P2-71)", () => {
    for (const locale of THIRTEEN_AI_LOCALES) {
      const cat = readJson<MessageCatalog>(join(LOCALES_DIR, `${locale}.json`));
      const allowed = COGNATES_BY_LOCALE[locale] ?? new Set<string>();
      const reqCats = requiredPluralCategories(locale);

      for (const key of P271_TRANSLATABLE_KEYS) {
        assert.ok(key in en, `missing ${key} in en.json`);
        const src = en[key];
        const val = cat[key];
        if (typeof src === "string") {
          assert.equal(typeof val, "string", `${locale}:${key} must be a string`);
          assert.deepEqual(extractVariables(val as string), extractVariables(src), `${locale}:${key} placeholders mismatch`);
          if (!allowed.has(key)) {
            assert.notEqual(val, src, `${locale}:${key} is still untranslated English: ${JSON.stringify(val)}`);
          }
        } else {
          assert.equal(typeof val, "object", `${locale}:${key} must be a plural object`);
          const forms = val as Record<string, string>;
          const enForms = Object.values(src);
          for (const category of reqCats) {
            assert.equal(typeof forms[category], "string", `${locale}:${key} missing CLDR category "${category}"`);
            assert.ok(
              !enForms.includes(forms[category]),
              `${locale}:${key}.${category} still contains raw English: ${JSON.stringify(forms[category])}`,
            );
          }
        }
      }

      // Inline <code> tag must be preserved verbatim.
      const apiDescLocal = cat["settings.agents.providers.apiDescLocal"];
      assert.equal(typeof apiDescLocal, "string");
      assert.ok(
        (apiDescLocal as string).includes("<code>~/.etude/.env</code>"),
        `${locale}:settings.agents.providers.apiDescLocal must keep <code>~/.etude/.env</code>`,
      );
    }
  });

  it("maintains full structural, placeholder, and CLDR plural parity across all 18 approved locales", () => {
    assert.equal(APPROVED_LOCALES.length, 18);
    for (const locale of APPROVED_LOCALES) {
      const cat = readJson<MessageCatalog>(join(LOCALES_DIR, `${locale}.json`));
      assert.equal(Object.keys(cat).length, enKeys.length, `${locale} key count mismatch`);
      const reqCats = requiredPluralCategories(locale);
      for (const key of enKeys) {
        const src = en[key];
        const dst = cat[key];
        if (typeof src === "object") {
          assert.equal(typeof dst, "object", `${locale}:${key} must be plural object`);
          for (const c of reqCats) {
            assert.equal(typeof (dst as Record<string, string>)[c], "string", `${locale}:${key}.${c} missing`);
          }
          // Smoke-test formatting for key plural counts (1, 2, 5, 21)
          for (const count of [1, 2, 5, 21]) {
            const out = formatMessage(dst as MessageValue, locale, { count, n: String(count), days: "7" });
            assert.ok(out.length > 0, `${locale}:${key} formatted empty for count=${count}`);
          }
        }
      }
    }
  });
});

describe("bughunt marketing site & docs regressions (P2-73, P2-74, P2-75, P3-30)", () => {
  it("P2-73: site/build.ts emits single-quoted locale literals inside double-quoted onclick attributes", () => {
    const buildSrc = readFileSync(join(ROOT, "site", "build.ts"), "utf8");
    const fnMatch = /const footerLangsHtml =[\s\S]*?return `<span class="footer-langs"[\s\S]*?`;\s*\};/.exec(buildSrc);
    assert.ok(fnMatch, "could not locate footerLangsHtml in site/build.ts");
    assert.ok(!fnMatch[0].includes("JSON.stringify(loc)"), "footerLangsHtml must not interpolate JSON.stringify(loc) into double-quoted onclick");

    // Execute the exact footerLangsHtml snippet from site/build.ts in a sandbox.
    const jsFn = stripTypeScriptTypes(fnMatch[0]);
    const helper = vm.runInNewContext(
      `(() => {
        const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
        const pageRelHref = (slug, from, to) => to ? to + "/" : "./";
        const siteLocales = ["pt-BR", "es", "bad'loc\\"x"];
        const localeStrings = new Map([["pt-BR", { nativeName: "Português" }], ["es", { nativeName: "Español" }], ["bad'loc\\"x", { nativeName: "Test" }]]);
        ${jsFn}
        return footerLangsHtml("index", null, "Language");
      })()`,
    ) as string;

    // Every onclick="..." must contain valid JS with single-quoted literal and zero unescaped double quotes inside.
    const onclicks = [...helper.matchAll(/\bonclick="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(onclicks.length, 4, `expected 4 onclick handlers, got ${onclicks.length}: ${helper}`);
    assert.equal(onclicks[0], "try{localStorage.setItem('etude.site.lang','en')}catch{}");
    assert.equal(onclicks[1], "try{localStorage.setItem('etude.site.lang','pt-BR')}catch{}");
    assert.equal(onclicks[2], "try{localStorage.setItem('etude.site.lang','es')}catch{}");
    assert.ok(onclicks[3].includes("&quot;") && onclicks[3].includes("\\'"), `expected escaped quotes in onclick[3]: ${onclicks[3]}`);
    // Ensure there are no dangling tokens after an unescaped double quote (like pt-BR')}catch{}"")
    assert.ok(!helper.includes('setItem(\'etude.site.lang\',"'), "must not emit raw double quotes inside onclick");
  });

  it("P2-73: download.js and page.js escape attribute values when hydrating mobile nav drawer", () => {
    for (const file of ["download.js", "page.js"] as const) {
      const src = readFileSync(join(ROOT, "site", "src", "assets", file), "utf8");
      const escMatch = /const escAttr = [^\n]+/.exec(src);
      assert.ok(escMatch, `${file} should define escAttr`);
      // Verify langLinks generation escapes onclick, href, hreflang, lang.
      assert.ok(src.includes('escAttr(oc)'), `${file} must escape onclick attribute value with escAttr`);
      assert.ok(src.includes('escAttr(a.getAttribute("href")'), `${file} must escape href attribute value with escAttr`);

      const escAttr = vm.runInNewContext(`(() => { ${escMatch[0]} return escAttr; })()`) as (s: string) => string;
      const payload = `try{localStorage.setItem("etude.site.lang","pt-BR")}catch{}" onmouseover="alert(1)`;
      const escaped = escAttr(payload);
      assert.ok(!escaped.includes('"'), `${file} escAttr must escape double quotes`);
      assert.ok(!escaped.includes("<") && !escaped.includes(">"), `${file} escAttr must escape angle brackets`);
    }
  });

  it("P2-74: site.js themeTile sanitizes CSS variables and prevents stored/DOM XSS while preserving real themes", () => {
    const siteSrc = readFileSync(join(ROOT, "site", "src", "assets", "site.js"), "utf8");
    const escDef = /const esc = [^\n]+/.exec(siteSrc)?.[0];
    const safeColorBlock = /const SAFE_COLOR_RE =[\s\S]*?const v = [^\n]+/.exec(siteSrc)?.[0];
    const themeTileDef = /const themeTile = \(t\) => \{[\s\S]*?\n    \};/.exec(siteSrc)?.[0];
    assert.ok(escDef && safeColorBlock && themeTileDef, "could not extract themeTile helpers from site.js");

    const themeTile = vm.runInNewContext(`(() => {
      ${escDef}
      ${safeColorBlock}
      ${themeTileDef}
      return themeTile;
    })()`) as (t: { vars?: Record<string, string> }) => string;

    // 1. Every real Market theme passes through intact without losing its colors.
    const market = readJson<{ entries: { kind: string; id: string; theme?: { vars?: Record<string, string> } }[] }>(
      join(ROOT, "site", "src", "assets", "market", "market.json"),
    );
    const themes = market.entries.filter((e) => e.kind === "theme" && e.theme?.vars);
    assert.ok(themes.length > 0, "expected real themes in market.json");
    for (const entry of themes) {
      const html = themeTile(entry.theme!);
      const bg = entry.theme!.vars!["--background"];
      if (bg) assert.ok(html.includes(`--t-bg:${bg}`), `theme ${entry.id} --background should be preserved: ${bg}`);
    }

    // 2. Malicious XSS and CSS injection payloads are neutralized and fall back to safe defaults.
    const evilTheme = {
      vars: {
        "--background": '#111;background-image:url(https://evil.invalid/leak)',
        "--sidebar": 'url(javascript:alert(1))',
        "--card": 'expression(alert(1))',
        "--foreground": '"><script>alert(1)</script>',
        "--new": '"><img src=x onerror=alert(1)>',
        "--learn": '" onload="alert(1)',
        "--review": 'rgb(1,2,3);color:red',
        "--again": '"><svg onload=alert(1)>',
        "--hard": "javascript:alert(1)",
        "--good": "oklch(0.7 0.15 150)",
        "--easy": "#2dd5b7",
      },
    };
    const rendered = themeTile(evilTheme);
    assert.ok(!rendered.includes("<img"), `XSS <img> leaked: ${rendered}`);
    assert.ok(!rendered.includes("<script"), `XSS <script> leaked: ${rendered}`);
    assert.ok(!rendered.includes("onerror"), `XSS onerror leaked: ${rendered}`);
    assert.ok(!rendered.includes("onload"), `XSS onload leaked: ${rendered}`);
    assert.ok(!rendered.includes("url("), `CSS url() leaked: ${rendered}`);
    assert.ok(!rendered.includes("expression("), `CSS expression() leaked: ${rendered}`);
    assert.ok(!rendered.includes("javascript:"), `javascript: leaked: ${rendered}`);
    // Valid colors on the same object still render cleanly.
    assert.ok(rendered.includes("background:oklch(0.7 0.15 150)"), "valid oklch color should render");
    assert.ok(rendered.includes("background:#2dd5b7"), "valid hex color should render");
    // Rejected colors fall back safely (--new falls back to valid --easy, --learn falls back to default when --hard is also malicious).
    assert.ok(rendered.includes("--t-bg:#0c0d0f"), "malicious --background should fall back to default");
    assert.ok(rendered.includes('stroke="#2dd5b7"'), "malicious --new should fall back to valid --easy");
    assert.ok(rendered.includes('stroke="#e79658"'), "malicious --learn + --hard should fall back to default #e79658");
  });

  it("P2-75: docs.js highlight() wraps matches in a single pass without corrupting <mark> tags or HTML entities", () => {
    const docsSrc = readFileSync(join(ROOT, "site", "src", "assets", "docs.js"), "utf8");
    const escDef = /function escapeHtml\(s\) \{[\s\S]*?\n  \}/.exec(docsSrc)?.[0];
    const hlDef = /function highlight\(text, terms\) \{[\s\S]*?\n  \}/.exec(docsSrc)?.[0];
    assert.ok(escDef && hlDef, "could not extract highlight() from docs.js");

    const highlight = vm.runInNewContext(`(() => {
      ${escDef}
      ${hlDef}
      return highlight;
    })()`) as (text: string, terms: string[]) => string;

    assert.equal(
      highlight("Plain notes and Markdown folders", ["notes", "mark"]),
      "Plain <mark>notes</mark> and <mark>Mark</mark>down folders",
    );
    assert.equal(
      highlight("Etude market decks", ["etude", "market"]),
      "<mark>Etude</mark> <mark>market</mark> decks",
    );
    assert.equal(
      highlight("Sync & sharing", ["sync", "amp"]),
      "<mark>Sync</mark> &amp; sharing",
    );
    assert.equal(
      highlight('Use <mark> & "text"', ["mark", "quot", "lt", "amp"]),
      "Use &lt;<mark>mark</mark>&gt; &amp; &quot;text&quot;",
    );
    // Longest-first avoids partial split when both prefix and full word are searched.
    assert.equal(
      highlight("Markdown notes", ["mark", "markdown"]),
      "<mark>Markdown</mark> notes",
    );
  });

  it("P3-30: docs-build.ts highlightCode highlights JSON keys/strings and Bash double-quoted # colors without false comments", () => {
    const jsonHtml = highlightCode('{\n  "name": "Etude & Co",\n  "count": -42,\n  "enabled": true // default\n}', "jsonc");
    assert.ok(jsonHtml.includes('<span class="tok-key">&quot;name&quot;</span>:'), `JSON key missing: ${jsonHtml}`);
    assert.ok(jsonHtml.includes('<span class="tok-str">&quot;Etude &amp; Co&quot;</span>'), `JSON string missing: ${jsonHtml}`);
    assert.ok(jsonHtml.includes('<span class="tok-num">-42</span>'), `JSON negative number missing: ${jsonHtml}`);
    assert.ok(jsonHtml.includes('<span class="tok-kw">true</span>'), `JSON keyword missing: ${jsonHtml}`);
    assert.ok(jsonHtml.includes('<span class="tok-com">// default</span>'), `JSONC comment missing: ${jsonHtml}`);

    const bashHtml = highlightCode('etude deck create "Bio & Chem" --color "#6ca389" # sage accent\n# full line comment', "bash");
    assert.ok(bashHtml.includes('<span class="tok-fn">etude</span>'), `bash cmd missing: ${bashHtml}`);
    assert.ok(bashHtml.includes('<span class="tok-str">&quot;Bio &amp; Chem&quot;</span>'), `bash string with & missing: ${bashHtml}`);
    assert.ok(bashHtml.includes('<span class="tok-key"> --color</span>'), `bash flag missing: ${bashHtml}`);
    assert.ok(bashHtml.includes('<span class="tok-str">&quot;#6ca389&quot;</span>'), `bash # hex string broken: ${bashHtml}`);
    assert.ok(!bashHtml.includes('<span class="tok-com">#6ca389'), `bash # inside double quotes falsely treated as comment: ${bashHtml}`);
    assert.ok(bashHtml.includes('<span class="tok-com"> # sage accent</span>'), `bash trailing comment missing: ${bashHtml}`);
    assert.ok(bashHtml.includes('<span class="tok-com"># full line comment</span>'), `bash full-line comment missing: ${bashHtml}`);

    const jsHtml = highlightCode('const url = "https://etude.study"; // keep string intact', "js");
    assert.ok(jsHtml.includes('<span class="tok-str">&quot;https://etude.study&quot;</span>'), `JS string broken: ${jsHtml}`);
    assert.ok(jsHtml.includes('<span class="tok-com">// keep string intact</span>'), `JS comment broken: ${jsHtml}`);

    const htmlCode = highlightCode('<a href="https://etude.study?a=1&b=2">Docs</a>', "html");
    assert.ok(htmlCode.includes('<span class="tok-key"> href</span>=<span class="tok-str">&quot;https://etude.study?a=1&amp;b=2&quot;</span>'), `HTML attr broken: ${htmlCode}`);

    // End-to-end buildDocsSite smoke check into a temp directory.
    const tmp = mkdtempSync(join(tmpdir(), "etude-docs-bughunt-"));
    try {
      for (const rel of ["llms.txt", "download.html", "sync.html", "compare.html", "for.html", "tutorials.html", "gallery.html", "vs/anki.html", "vs/remnote.html", "vs/notion.html", "vs/obsidian.html", "vs/quizlet.html"]) {
        mkdirSync(dirname(join(tmp, rel)), { recursive: true });
        writeFileSync(join(tmp, rel), "");
      }
      const footerHtml = readFileSync(join(ROOT, "site", "pages", "footer.html"), "utf8").trim();
      const built = buildDocsSite({ siteDir: join(ROOT, "site"), outDir: tmp, version: "0.0.0-test", footerHtml });
      assert.ok(built.pageCount >= 50, `expected built docs pages, got ${built.pageCount}`);
      const mcpHtml = readFileSync(join(tmp, "docs", "mcp.html"), "utf8");
      assert.ok(mcpHtml.includes('<span class="tok-key">'), "built mcp.html should highlight JSON keys");
      assert.ok(mcpHtml.includes('<span class="tok-str">'), "built mcp.html should highlight JSON strings");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
