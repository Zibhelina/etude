// Builds the static website into site/dist.
//   node site/build.ts            (run `npm run build` first: the card runtime needs web/dist/kit)
//
// The landing page runs real Etude card types with no server: the card frames, runtime and
// vendor files are copied here, and each demo's prepare and grade scripts run in the page with
// the same helpers (`std`, `rng`) the server's sandbox gives them.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardFrame } from "../src/server/frame.ts";
import { fieldDefaults, loadTypeDir } from "../src/core/types.ts";
import { builtinTheme, DEFAULT_ACCENT } from "../src/core/themes.ts";
import { checkPublicContent } from "./public-content.ts";
import { buildDocsSite, type BuiltDocsResult } from "./docs-build.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "dist");
const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
let builtDocs: BuiltDocsResult | null = null;

checkPublicContent(here);
if (!existsSync(join(root, "web/dist/kit/kit.js"))) throw new Error("web/dist/kit is missing: run `npm run build` first");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Pages and assets. {{VERSION}} is filled in from package.json.
cpSync(join(here, "src"), out, { recursive: true });
for (const page of ["index.html", "download.html", "404.html", "llms.txt"]) {
  const p = join(out, page);
  if (existsSync(p)) writeFileSync(p, readFileSync(p, "utf8").replaceAll("{{VERSION}}", pkg.version));
}

// The text pages: /sync and /support from site/pages/*.html, /terms, /privacy, /refunds and
// /creators from the Markdown in site/legal/, all in one layout with the shared footer. GitHub
// Pages serves sync.html at /sync. The footer replaces the one in index.html and download.html,
// so every page links to Support and the legal pages.
{
  const { Marked } = await import("marked");
  const layout = readFileSync(join(here, "pages/layout.html"), "utf8");
  const footer = readFileSync(join(here, "pages/footer.html"), "utf8").trim();
  const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const page = (slug: string, title: string, description: string, body: string) =>
    layout
      .replaceAll("{{TITLE}}", attr(title))
      .replaceAll("{{DESCRIPTION}}", attr(description))
      .replaceAll("{{SLUG}}", slug.replace(/[^a-z0-9-]/g, "-"))
      .replace("{{NAV_SYNC}}", slug === "sync" ? ' aria-current="page"' : "")
      .replace("{{NAV_SUPPORT}}", slug === "support" ? ' aria-current="page"' : "")
      .replace("{{BODY}}", body.trim())
      .replace("{{FOOTER}}", footer);
  const frontMatter = (src: string) => {
    const m = /^(?:---\n([\s\S]*?)\n---|<!--\n([\s\S]*?)\n-->)\n/.exec(src);
    if (!m) throw new Error("page is missing its front matter");
    const meta = Object.fromEntries((m[1] ?? m[2]).split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
    if (!meta.title || !meta.description) throw new Error("front matter needs title and description");
    return { meta, rest: src.slice(m[0].length) };
  };
  const LEGAL = [["terms", "Terms"], ["privacy", "Privacy"], ["refunds", "Refunds"], ["creators", "Creator terms"]] as const;
  const COMPARE = [
    ["index", "compare", "Overview", "Visão geral"],
    ["anki", "vs/anki", "vs Anki", "vs Anki"],
    ["remnote", "vs/remnote", "vs RemNote", "vs RemNote"],
    ["quizlet", "vs/quizlet", "vs Quizlet", "vs Quizlet"],
    ["notion", "vs/notion", "vs Notion", "vs Notion"],
    ["obsidian", "vs/obsidian", "vs Obsidian", "vs Obsidian"],
  ] as const;
  const siteLocalesDir = join(here, "locales");
  const siteLocales = existsSync(siteLocalesDir)
    ? readdirSync(siteLocalesDir).filter((d) => existsSync(join(siteLocalesDir, d, "strings.json"))).sort()
    : [];
  const localeStrings = new Map<string, any>(
    siteLocales.map((loc) => [loc, JSON.parse(readFileSync(join(siteLocalesDir, loc, "strings.json"), "utf8"))]),
  );
  const SITE_ORIGIN = "https://etude.study";
  const pageUrlPath = (slug: string, loc: string | null) => {
    const file = slug === "index" ? "" : slug === "download" ? "download.html" : slug;
    return loc ? `/${loc}/${file}` : `/${file}`;
  };
  const pageRelHref = (slug: string, fromLoc: string | null, toLoc: string | null) => {
    const file = slug === "index" ? "" : slug === "download" ? "download.html" : slug;
    if (fromLoc === toLoc) return file ? file.split("/").pop()! : "./";
    const fromDirDepth = (fromLoc ? 1 : 0) + slug.split("/").length - 1;
    const toPath = pageUrlPath(slug, toLoc).slice(1);
    return `${"../".repeat(fromDirDepth)}${toPath}` || "./";
  };
  const hreflangTags = (slug: string, currentLoc: string | null) => {
    const canonical = `${SITE_ORIGIN}${pageUrlPath(slug, currentLoc)}`;
    const alts = [
      `<link rel="canonical" href="${canonical}">`,
      `<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}${pageUrlPath(slug, null)}">`,
      ...siteLocales.map((loc) => `<link rel="alternate" hreflang="${loc}" href="${SITE_ORIGIN}${pageUrlPath(slug, loc)}">`),
      `<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}${pageUrlPath(slug, null)}">`,
    ];
    return alts.join("\n");
  };
  const safeJsonLd = (obj: unknown) => JSON.stringify(obj).replace(/</g, "\\u003c");
  const stripTags = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const extractFaqItems = (html: string) => {
    const items: { q: string; a: string }[] = [];
    for (const block of html.matchAll(/<div class="faq">([\s\S]*?)<\/div>/g)) {
      for (const m of block[1].matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)) {
        const q = stripTags(m[1]);
        const a = stripTags(m[2]);
        if (q && a) items.push({ q, a });
      }
    }
    return items;
  };
  const faqSchema = (items: { q: string; a: string }[]) =>
    items.length
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: items.map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
          })),
        }
      : null;
  const homeSchemas = (loc: string | null) => {
    const pt = loc === "pt-BR";
    const url = `${SITE_ORIGIN}${pageUrlPath("index", loc)}`;
    return [
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Etude",
        url: SITE_ORIGIN,
        logo: `${SITE_ORIGIN}/icon-512.png`,
        email: "mailto:hello@etude.study",
        sameAs: [
          "https://github.com/Zibhelina/etude",
          "https://www.youtube.com/@etudeapp",
          "https://www.wikidata.org/wiki/Q142410076",
          "https://alternativeto.net/software/etude/about/",
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Etude",
        url,
        inLanguage: pt ? "pt-BR" : "en",
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Etude",
        url,
        inLanguage: pt ? "pt-BR" : "en",
        applicationCategory: "EducationalApplication",
        applicationSubCategory: pt ? "Flashcards, repetição espaçada e notas locais" : "Spaced repetition flashcards and local-first notes",
        operatingSystem: "macOS, Windows, Linux, Web",
        softwareVersion: pkg.version,
        license: "https://www.gnu.org/licenses/agpl-3.0.html",
        isAccessibleForFree: true,
        downloadUrl: `${SITE_ORIGIN}${pageUrlPath("download", loc)}`,
        screenshot: `${SITE_ORIGIN}/assets/og.png`,
        description: pt
          ? "App grátis e open source de flashcards com repetição espaçada (FSRS-6), cards programáveis, notas locais em Markdown, quadros Kanban, canvas e agentes de IA embutidos."
          : "Free, open-source spaced-repetition flashcard and local-first note-taking app with programmable card types, FSRS-6 scheduling, exam deadlines, Markdown notebooks, and built-in AI agents.",
        featureList: pt
          ? [
              "Onboarding adaptável com 5 presets de workspace (incluindo Flashcards Simples), 18 idiomas de interface e ocultação de abas com botão direito",
              "Customização profunda de interface: 7 temas nativos, editor CSS ao vivo, plugins declarativos de layout/tela (Interface Studio) com Modo Seguro e atalhos personalizáveis",
              "Calendário local-first em SQLite com recorrência RRULE, importação/exportação ICS e integração com prazos de provas",
              "Repetição espaçada FSRS-6 com prazos de prova",
              "Mais de 28 tipos de card interativos e programáveis (HTML/CSS/JS)",
              "Notebook local com blocos estilo Notion, Markdown, matemática KaTeX, código, Excalidraw, Kanban e PDFs",
              "Importação de baralhos do Anki (.apkg e .colpkg) com histórico de revisões",
              "Correção opcional por IA para respostas abertas, demonstrações e escrita à mão",
              "Agente Ask Etude embutido, servidor MCP e mais de 360 comandos CLI",
              "Compartilhamento de baralhos via Etude Market, pacotes JSON, links e pastas compartilhadas",
              "Sync opcional criptografado de ponta a ponta ou auto-hospedagem gratuita",
            ]
          : [
              "Adaptive onboarding with 5 workspace presets (including Simple Flashcards), 18 UI languages, and right-click sidebar simplification",
              "Deep UI customization: 7 built-in themes, live CSS editor, declarative UI plugins (Interface Studio) with one-key Safe Mode, and customizable keyboard shortcuts",
              "Local-first SQLite Calendar with RRULE recurrence, ICS import/export, and exam-deadline integration",
              "FSRS-6 spaced repetition with exam-date deadline scheduling",
              "28+ interactive programmable HTML/CSS/JS card types",
              "Local-first Notebook with Notion-style block pages, plain Markdown folders, KaTeX math, code, Excalidraw canvases, Kanban boards, and PDFs",
              "Anki .apkg and .colpkg import preserving media and review history",
              "Optional AI grading for open answers, math proofs, and handwritten drawings",
              "Built-in Ask Etude AI agent, MCP server, ACP support, and 360+ CLI commands",
              "One-click sharing via Etude Market, JSON packs, links, and shared folders",
              "Optional end-to-end encrypted Sync or free self-hosting",
            ],
        offers: [
          {
            "@type": "Offer",
            name: pt ? "Grátis (Desktop, Web e auto-hospedado)" : "Free (Desktop, Web & self-hosted)",
            price: "0",
            priceCurrency: "USD",
          },
          {
            "@type": "Offer",
            name: "Etude Sync Basic",
            price: "5",
            priceCurrency: "USD",
            priceSpecification: { "@type": "UnitPriceSpecification", price: "5", priceCurrency: "USD", billingDuration: 1, unitCode: "MON" },
          },
          {
            "@type": "Offer",
            name: "Etude Sync Plus",
            price: "10",
            priceCurrency: "USD",
            priceSpecification: { "@type": "UnitPriceSpecification", price: "10", priceCurrency: "USD", billingDuration: 1, unitCode: "MON" },
          },
          {
            "@type": "Offer",
            name: "Etude Sync Max",
            price: "20",
            priceCurrency: "USD",
            priceSpecification: { "@type": "UnitPriceSpecification", price: "20", priceCurrency: "USD", billingDuration: 1, unitCode: "MON" },
          },
        ],
      },
    ];
  };
  const compareSchemas = (slug: string, title: string, description: string, loc: string | null) => {
    const pt = loc === "pt-BR";
    const url = `${SITE_ORIGIN}${pageUrlPath(slug, loc)}`;
    const homeUrl = `${SITE_ORIGIN}${pageUrlPath("index", loc)}`;
    const compareUrl = `${SITE_ORIGIN}${pageUrlPath("compare", loc)}`;
    const crumbs = [
      { "@type": "ListItem", position: 1, name: "Etude", item: homeUrl },
      { "@type": "ListItem", position: 2, name: pt ? "Comparar" : "Compare", item: compareUrl },
    ];
    if (slug !== "compare") {
      crumbs.push({ "@type": "ListItem", position: 3, name: title, item: url });
    }
    return [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `${title} · Etude`,
        description,
        url,
        inLanguage: pt ? "pt-BR" : "en",
        isPartOf: { "@type": "WebSite", name: "Etude", url: homeUrl },
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: crumbs,
      },
    ];
  };
  const footerLangsHtml = (slug: string, currentLoc: string | null, ariaLabel: string) => {
    const items = [
      `<a href="${pageRelHref(slug, currentLoc, null)}" hreflang="en" lang="en"${currentLoc === null ? ' aria-current="page"' : ""} onclick="try{localStorage.setItem('etude.site.lang','en')}catch{}">English</a>`,
      ...siteLocales.map((loc) => {
        const s = localeStrings.get(loc);
        const locJs = loc.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        return `<a href="${pageRelHref(slug, currentLoc, loc)}" hreflang="${attr(loc)}" lang="${attr(loc)}"${currentLoc === loc ? ' aria-current="page"' : ""} onclick="try{localStorage.setItem('etude.site.lang','${attr(locJs)}')}catch{}">${attr(s.nativeName ?? loc)}</a>`;
      }),
    ];
    return `<span class="footer-langs" aria-label="${attr(ariaLabel)}">${items.join("")}</span>`;
  };
  // Route visitors on default EN pages to their browser's matching locale automatically (unless they explicitly picked a language in the footer).
  const autoLangScript = (slug: string, currentLoc: string | null) => {
    if (currentLoc !== null || !siteLocales.length) return "";
    const targets: Record<string, string> = {};
    for (const loc of siteLocales) {
      const href = pageRelHref(slug, null, loc);
      targets[loc.toLowerCase()] = href;
      const base = loc.split("-")[0]?.toLowerCase();
      if (base && !targets[base]) targets[base] = href;
    }
    return `<script>(function(){try{if(localStorage.getItem("etude.site.lang"))return;var m=${JSON.stringify(targets)};var ls=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];for(var i=0;i<ls.length;i++){var raw=String(ls[i]||"").toLowerCase();if(!raw)continue;var b=raw.split("-")[0];if(b==="en")return;var to=m[raw]||m[b];if(to){location.replace(to+location.search+location.hash);return;}}}catch(e){}})();</script>`;
  };
  const injectSeoAndLang = (html: string, slug: string, currentLoc: string | null, langAria = "Language", extraSchemas: unknown[] = []) => {
    let outHtml = html.replace(/<link rel="canonical"[^>]*>\n?/g, "");
    const canonical = `${SITE_ORIGIN}${pageUrlPath(slug, currentLoc)}`;
    const ogExtras: string[] = [];
    if (!/property="og:type"/.test(outHtml)) ogExtras.push('<meta property="og:type" content="website">');
    if (!/property="og:url"/.test(outHtml)) ogExtras.push(`<meta property="og:url" content="${canonical}">`);
    if (!/property="og:locale"/.test(outHtml)) ogExtras.push(`<meta property="og:locale" content="${currentLoc === "pt-BR" ? "pt_BR" : "en_US"}">`);
    if (!/property="og:site_name"/.test(outHtml)) ogExtras.push('<meta property="og:site_name" content="Etude">');
    if (!/name="twitter:card"/.test(outHtml)) ogExtras.push('<meta name="twitter:card" content="summary_large_image">');
    const faq = faqSchema(extractFaqItems(outHtml));
    const ldBlocks = [...extraSchemas, ...(faq ? [faq] : [])]
      .map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`);
    const autoScript = autoLangScript(slug, currentLoc);
    const inject = [...ogExtras, `<link rel="describedby" type="text/plain" title="Etude LLM Documentation Index" href="${SITE_ORIGIN}/llms.txt">`, hreflangTags(slug, currentLoc), ...ldBlocks, ...(autoScript ? [autoScript] : [])].join("\n");
    outHtml = outHtml.replace("</head>", `${inject}\n</head>`);
    outHtml = outHtml.replace(/(<div class="fine">)/, `$1${footerLangsHtml(slug, currentLoc, langAria)}`);
    return outHtml;
  };
  const localizedFooter = (s: any) => {
    const f = s.footer, l = f.links;
    const tagline = f.tagline ?? "Interactive flashcards, living notes, and AI tutors — local-first, open source, and built for real practice.";
    return `<footer class="footer">
  <div class="wrap">
    <div class="footer-brand-col">
      <a href="./" class="wordmark wordmark-lockup" style="font-size:1.4rem"><img class="brand-mark" src="favicon.svg" alt="" width="28" height="28" aria-hidden="true"><span>etude</span></a>
      <p class="footer-tagline">${attr(tagline)}</p>
    </div>
    <div><h4>${attr(f.product)}</h4><ul><li><a href="./#practice">${attr(l.examples)}</a></li><li><a href="./#memory">${attr(l.memory ?? "Memória")}</a></li><li><a href="./#agents">${attr(l.agents)}</a></li><li><a href="./#market">${attr(l.market)}</a></li><li><a href="./#plans">${attr(l.plans)}</a></li><li><a href="sync">${attr(l.sync)}</a></li><li><a href="download.html">${attr(l.download)}</a></li><li><a href="app/">${attr(l.webApp)}</a></li></ul></div>
    <div class="footer-compare"><h4>${attr(f.compare ?? "Comparar")}</h4><ul><li><a href="compare">${attr(l.compareAll ?? "Ver comparativo")}</a></li><li><a href="vs/anki">${attr(l.vsAnki ?? "Etude vs Anki")}</a></li><li><a href="vs/remnote">${attr(l.vsRemnote ?? "Etude vs RemNote")}</a></li><li><a href="vs/quizlet">${attr(l.vsQuizlet ?? "Etude vs Quizlet")}</a></li><li><a href="vs/notion">${attr(l.vsNotion ?? "Etude vs Notion")}</a></li><li><a href="vs/obsidian">${attr(l.vsObsidian ?? "Etude vs Obsidian")}</a></li></ul></div>
    <div><h4>${attr(f.docs)}</h4><ul><li><a href="docs/">${attr(l.docsHome ?? "Documentação (EN)")}</a></li><li><a href="docs/quickstart">${attr(l.quickstart ?? "Início rápido")}</a></li><li><a href="docs/card-types">${attr(l.cardTypes)}</a></li><li><a href="docs/packs">${attr(l.packs)}</a></li><li><a href="docs/cli">${attr(l.cliRef)}</a></li><li><a href="docs/mcp">${attr(l.mcp ?? "Servidor MCP")}</a></li><li><a href="llms.txt">llms.txt</a></li><li><a href="llms-full.txt">llms-full.txt</a></li></ul></div>
    <div><h4>${attr(f.project)}</h4><ul><li><a href="https://github.com/Zibhelina/etude">${attr(l.github)}</a></li><li><a href="https://www.youtube.com/@etudeapp">${attr(l.youtube)}</a></li><li><a href="https://github.com/Zibhelina/etude/blob/main/CHANGELOG.md">${attr(l.changelog)}</a></li><li><a href="https://github.com/Zibhelina/etude/blob/main/SECURITY.md">${attr(l.security)}</a></li><li><a href="https://github.com/Zibhelina/etude/issues">${attr(l.issues)}</a></li><li><a href="https://ko-fi.com/jhca">${attr(l.kofi)}</a></li></ul></div>
    <div><h4>${attr(f.helpLegal)}</h4><ul><li><a href="support">${attr(l.support)}</a></li><li><a href="mailto:hello@etude.study">hello@etude.study</a></li><li><a href="terms">${attr(l.terms)}</a></li><li><a href="privacy">${attr(l.privacy)}</a></li><li><a href="refunds">${attr(l.refunds)}</a></li><li><a href="creators">${attr(l.creators)}</a></li></ul></div>
    <div class="fine"><span>AGPL-3.0 · © 2026 João Henrique Costa Araujo</span><span>${f.madeWith}</span></div>
  </div>
</footer>`;
  };
  const localizedLayout = (s: any, slug: string, title: string, description: string, body: string) => {
    const n = s.nav;
    return layout
      .replace('<html lang="en" data-theme="dark">', `<html lang="${attr(s.locale)}" data-theme="dark">`)
      .replace('aria-label="Etude home"', `aria-label="${attr(n.homeAria)}"`)
      .replace('aria-label="Sections"', `aria-label="${attr(n.sectionsAria)}"`)
      .replace('<a href="./#practice">Practice</a>', `<a href="./#practice">${attr(n.examples)}</a>`)
      .replace('<a href="./#memory">Memory</a>', `<a href="./#memory">${attr(n.memory ?? "Memória")}</a>`)
      .replace('<a href="./#agents">Agents</a>', `<a href="./#agents">${attr(n.agents)}</a>`)
      .replace('<a href="./#market">Market</a>', `<a href="./#market">${attr(n.market)}</a>`)
      .replace('<a href="./#plans"{{NAV_SYNC}}>Plans</a>', `<a href="./#plans"{{NAV_SYNC}}>${attr(n.plans)}</a>`)
      .replace('<a href="docs/">Docs</a>', `<a href="docs/">${attr(n.docs ?? "Docs")}</a>`)
      .replace('<a class="btn btn-ghost btn-sm nav-open" href="app/">Web app</a>', `<a class="btn btn-ghost btn-sm nav-open" href="app/">${attr(n.openApp)}</a>`)
      .replace('<a class="btn btn-ghost btn-sm nav-support" href="support"{{NAV_SUPPORT}}>Support</a>', `<a class="btn btn-ghost btn-sm nav-support" href="support"{{NAV_SUPPORT}}>${attr(n.support)}</a>`)
      .replace('<a class="btn btn-sm nav-mobile-app" href="app/">Open app</a>', `<a class="btn btn-sm nav-mobile-app" href="app/">${attr(n.mobileApp ?? "Abrir app")}</a>`)
      .replace('<a class="btn btn-primary btn-sm nav-dl" href="download.html">Download</a>', `<a class="btn btn-primary btn-sm nav-dl" href="download.html">${attr(n.download)}</a>`)
      .replace('aria-label="Etude on GitHub"', `aria-label="${attr(n.githubAria)}"`)
      .replaceAll("{{TITLE}}", attr(title))
      .replaceAll("{{DESCRIPTION}}", attr(description))
      .replaceAll("{{SLUG}}", slug.replace(/[^a-z0-9-]/g, "-"))
      .replace("{{NAV_SYNC}}", slug === "sync" ? ' aria-current="page"' : "")
      .replace("{{NAV_SUPPORT}}", slug === "support" ? ' aria-current="page"' : "")
      .replace("{{BODY}}", body.trim())
      .replace("{{FOOTER}}", localizedFooter(s));
  };
  const rewritePagePaths = (html: string, siteDepth: number, localeDepth: number) => {
    const siteP = "../".repeat(siteDepth);
    const locP = "../".repeat(localeDepth);
    let next = html.replace(/(<html\b[^>]*?)(>)/, (m, open, close) => {
      let tag = open;
      if (siteP && !tag.includes("data-site-root")) tag += ` data-site-root="${siteP}"`;
      if (locP && !tag.includes("data-locale-root")) tag += ` data-locale-root="${locP}"`;
      return `${tag}${close}`;
    });
    if (siteP) {
      next = next
        .replace(/\b(href|src|srcset|poster)="(assets\/|runtime\/|frames\/|vendor\/|live\/|data\.js|favicon\.svg|favicon\.ico|favicon-48x48\.png|favicon-192x192\.png|apple-touch-icon\.png|icon-512\.png|app\/|llms\.txt|llms-full\.txt|docs\/)/g, `$1="${siteP}$2`)
        .replace(/\bhref="(terms|privacy|refunds|creators)(#[^"]*)?"/g, `href="${siteP}$1$2"`);
    }
    if (locP) {
      next = next
        .replace(/\bhref="\.\/(#[^"]*)?"/g, (_, hash) => `href="${locP}${hash ?? ""}"`)
        .replace(/\bhref="(download\.html|sync|support|compare|vs\/[a-z0-9-]+)(#[^"]*)?"/g, `href="${locP}$1$2"`);
    }
    return next;
  };
  const renderCompareBody = (slug: string, meta: Record<string, string>, rest: string, loc: string | null) => {
    const pt = loc === "pt-BR";
    const faqSplit = /^## (?:FAQ|Frequently asked questions|Perguntas frequentes)\s*$/m.exec(rest);
    const mainMd = faqSplit ? rest.slice(0, faqSplit.index).trim() : rest.trim();
    const faqMd = faqSplit ? rest.slice(faqSplit.index + faqSplit[0].length).trim() : "";
    const faqTitle = faqSplit ? faqSplit[0].replace(/^##\s+/, "").trim() : "";
    const mainHtml = (md.parse(mainMd) as string).replaceAll('<a href="http', '<a rel="noopener" href="http');
    let faqHtml = "";
    if (faqMd) {
      const qaBlocks = faqMd.split(/^###\s+/m).map((b) => b.trim()).filter(Boolean);
      const details = qaBlocks.map((b) => {
        const nl = b.indexOf("\n");
        const q = (nl === -1 ? b : b.slice(0, nl)).trim();
        const aMd = (nl === -1 ? "" : b.slice(nl + 1)).trim();
        const aHtml = (md.parse(aMd) as string).replaceAll('<a href="http', '<a rel="noopener" href="http').trim();
        return `<details><summary>${attr(q)}</summary>${aHtml}</details>`;
      }).join("\n");
      if (details) {
        faqHtml = `\n<section class="cmp-faq-wrap"><h2 id="faq">${attr(faqTitle)}</h2><div class="faq">\n${details}\n</div></section>`;
      }
    }
    const nav = COMPARE.map(([, cSlug, labelEn, labelPt]) =>
      `<a href="${cSlug}"${cSlug === slug ? ' aria-current="page"' : ""}>${attr(pt ? labelPt : labelEn)}</a>`
    ).join("");
    const updated = meta["last-updated"]
      ? `<p class="legal-meta">${pt ? "Atualizado em" : "Last updated"} ${new Date(`${meta["last-updated"]}T12:00:00Z`).toLocaleDateString(pt ? "pt-BR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}. ${pt ? "Preços e recursos dos concorrentes refletem planos públicos; algo mudou?" : "Competitor pricing and features reflect public plans; spot something outdated?"} <a href="mailto:hello@etude.study">${pt ? "Avise a gente" : "Let us know"}</a>.</p>`
      : "";
    return `<article class="legal cmp-page"><div class="wrap">
<p class="opus">${attr(meta.kicker ?? (pt ? "Comparar" : "Compare"))} <span>${attr(meta["kicker-sub"] ?? meta.title.toLowerCase())}</span></p>
<nav class="legal-nav cmp-nav" aria-label="${pt ? "Páginas de comparação" : "Comparison pages"}">${nav}</nav>
<div class="doc cmp-doc">
${mainHtml}${faqHtml}</div>
${updated}
</div></article>
<section class="cta">
  <div class="wrap">
    <h2>${pt ? "Teste o Etude na prática." : "Try Etude for yourself."}</h2>
    <p class="cta-sub">${pt ? "Abra direto no navegador sem criar conta ou baixe o app grátis para Mac, Windows e Linux." : "Open it right in your browser with no account, or install the free desktop app for Mac, Windows, and Linux."}</p>
    <div class="hero-cta">
      <a class="btn btn-primary btn-lg cta-dl" href="download.html"><span class="cta-desk">${pt ? "Baixar grátis" : "Download free"}</span><span class="cta-mob">${pt ? "App desktop" : "Desktop app"}</span></a>
      <a class="btn btn-lg cta-web" href="app/">${pt ? "Abrir no navegador" : "Open web app"}</a>
    </div>
    <p class="cta-trust">${pt ? "Open source (AGPL-3.0) · Arquivos locais · Importe do Anki (.apkg) em segundos" : "Open source (AGPL-3.0) · Local-first files · Import Anki (.apkg) in seconds"}</p>
  </div>
</section>`;
  };

  for (const slug of ["sync", "support"]) {
    const { meta, rest } = frontMatter(readFileSync(join(here, "pages", `${slug}.html`), "utf8"));
    writeFileSync(join(out, `${slug}.html`), injectSeoAndLang(page(slug, meta.title, meta.description, rest), slug, null));
  }
  const slugify = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const md = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        return depth === 2 ? `<h2 id="${slugify(text)}">${text}</h2>\n` : `<h${depth}>${text}</h${depth}>\n`;
      },
      table(t) {
        const head = t.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const labels = t.header.map((c) => attr(c.text.replace(/[*_`]/g, "")));
        const rows = t.rows.map((r) => `<tr>${r.map((c, i) => `<td data-label="${labels[i]}">${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`).join("\n");
        return `<div class="table-scroll"><table class="booktabs"><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
      },
    },
  });
  const date = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const compareDir = join(here, "compare");
  const builtCompareSlugs: string[] = [];
  if (existsSync(compareDir)) {
    for (const [file, slug] of COMPARE) {
      const srcPath = join(compareDir, `${file}.md`);
      if (!existsSync(srcPath)) continue;
      const { meta, rest } = frontMatter(readFileSync(srcPath, "utf8"));
      const body = renderCompareBody(slug, meta, rest, null);
      const depth = slug.split("/").length - 1;
      let html = page(slug, meta.title, meta.description, body);
      html = rewritePagePaths(html, depth, depth);
      html = injectSeoAndLang(html, slug, null, "Language", compareSchemas(slug, meta.title, meta.description, null));
      const dest = join(out, `${slug}.html`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, html);
      builtCompareSlugs.push(slug);
    }
  }
  for (const [slug] of LEGAL) {
    const { meta, rest } = frontMatter(readFileSync(join(here, "legal", `${slug}.md`), "utf8"));
    const html = (md.parse(rest) as string).replaceAll('<a href="http', '<a rel="noopener" href="http');
    const nav = LEGAL.map(([s, label]) => `<a href="${s}"${s === slug ? ' aria-current="page"' : ""}>${label}</a>`).join("");
    const body = `<article class="legal"><div class="wrap">
<p class="opus">Legal <span>${attr(meta.title.toLowerCase())}</span></p>
<nav class="legal-nav" aria-label="Legal pages">${nav}</nav>
<div class="doc">
${html}</div>
<p class="legal-meta">Last updated ${date(meta["last-updated"])}. Questions: <a href="mailto:hello@etude.study">hello@etude.study</a>.</p>
</div></article>`;
    writeFileSync(join(out, `${slug}.html`), page(slug, meta.title, meta.description, body));
  }
  for (const [f, slug] of [["index.html", "index"], ["download.html", "download"]] as const) {
    const p = join(out, f);
    const s = readFileSync(p, "utf8");
    if (!/<footer class="footer">[\s\S]*?<\/footer>/.test(s)) throw new Error(`${f}: no footer to replace`);
    const swapped = s.replace(/<footer class="footer">[\s\S]*?<\/footer>/, () => footer);
    writeFileSync(p, injectSeoAndLang(swapped, slug, null, "Language", slug === "index" ? homeSchemas(null) : []));
  }
  for (const loc of siteLocales) {
    const s = localeStrings.get(loc);
    const locDir = join(out, loc);
    mkdirSync(locDir, { recursive: true });
    const safeJson = (obj: unknown) => JSON.stringify(obj).replace(/</g, "\\u003c");
    const i18nScript = `<script id="site-i18n" type="application/json">${safeJson(s)}</script>`;
    const cardLocale = join(root, "i18n/locales", loc + ".json");
    const cardStrings = existsSync(cardLocale)
      ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(cardLocale, "utf8"))).filter(([key]) => key.startsWith("card.")))
      : {};
    const locFooter = localizedFooter(s);
    for (const [f, slug] of [["index.html", "index"], ["download.html", "download"]] as const) {
      const srcPath = join(siteLocalesDir, loc, f);
      if (!existsSync(srcPath)) continue;
      let html = readFileSync(srcPath, "utf8").replaceAll("{{VERSION}}", pkg.version);
      if (!/<footer class="footer">[\s\S]*?<\/footer>/.test(html)) throw new Error(`${loc}/${f}: no footer to replace`);
      const swapped = html.replace(/<footer class="footer">[\s\S]*?<\/footer>/, () => locFooter);
      html = rewritePagePaths(swapped, 1, 0);
      const strings = slug === "index" ? `<script id="site-i18n" type="application/json">${safeJson({ ...s, cardStrings })}</script>` : i18nScript;
      html = html.replace("</head>", () => `${strings}\n</head>`);
      html = injectSeoAndLang(html, slug, loc, s.nav?.languageAria ?? "Language", slug === "index" ? homeSchemas(loc) : []);
      writeFileSync(join(locDir, f), html);
    }
    for (const slug of ["sync", "support"]) {
      const srcPath = join(siteLocalesDir, loc, `${slug}.html`);
      if (!existsSync(srcPath)) continue;
      const { meta, rest } = frontMatter(readFileSync(srcPath, "utf8"));
      let html = localizedLayout(s, slug, meta.title, meta.description, rest);
      html = rewritePagePaths(html, 1, 0);
      html = injectSeoAndLang(html, slug, loc, s.nav?.languageAria ?? "Language");
      writeFileSync(join(locDir, `${slug}.html`), html);
    }
    const locCompareDir = join(siteLocalesDir, loc, "compare");
    if (existsSync(locCompareDir)) {
      for (const [file, slug] of COMPARE) {
        const srcPath = join(locCompareDir, `${file}.md`);
        if (!existsSync(srcPath)) continue;
        const { meta, rest } = frontMatter(readFileSync(srcPath, "utf8"));
        const body = renderCompareBody(slug, meta, rest, loc);
        const locDepth = slug.split("/").length - 1;
        let html = localizedLayout(s, slug, meta.title, meta.description, body);
        html = rewritePagePaths(html, 1 + locDepth, locDepth);
        html = injectSeoAndLang(html, slug, loc, s.nav?.languageAria ?? "Language", compareSchemas(slug, meta.title, meta.description, loc));
        const dest = join(locDir, `${slug}.html`);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, html);
      }
    }
  }
  // Build the documentation portal (/docs/, /docs/*.html, /docs/*.md, /docs/cli/*, /llms-full.txt, /documentation redirect).
  builtDocs = buildDocsSite({
    siteDir: here,
    outDir: out,
    footerHtml: footer,
    version: pkg.version,
  });

  // Generate sitemap.xml with hreflang alternates for every public HTML route.
  {
    const today = new Date().toISOString().slice(0, 10);
    const localizedSlugs: { slug: string; priority: string }[] = [
      { slug: "index", priority: "1.0" },
      { slug: "download", priority: "0.9" },
      ...builtCompareSlugs.map((slug) => ({ slug, priority: slug === "compare" ? "0.9" : "0.8" })),
      { slug: "sync", priority: "0.8" },
      { slug: "support", priority: "0.6" },
    ];
    const urlEntry = (locUrl: string, priority: string, alts: { lang: string; href: string }[] = []) => {
      const altLines = alts.map((a) => `    <xhtml:link rel="alternate" hreflang="${a.lang}" href="${a.href}"/>`).join("\n");
      return `  <url>\n    <loc>${locUrl}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${priority}</priority>${altLines ? `\n${altLines}` : ""}\n  </url>`;
    };
    const entries: string[] = [];
    for (const { slug, priority } of localizedSlugs) {
      const enUrl = `${SITE_ORIGIN}${pageUrlPath(slug, null)}`;
      const activeLocs = siteLocales.filter((loc) => existsSync(join(out, loc, slug === "index" ? "index.html" : slug === "download" ? "download.html" : `${slug}.html`)));
      const alts = activeLocs.length
        ? [
            { lang: "en", href: enUrl },
            ...activeLocs.map((loc) => ({ lang: loc, href: `${SITE_ORIGIN}${pageUrlPath(slug, loc)}` })),
            { lang: "x-default", href: enUrl },
          ]
        : [];
      entries.push(urlEntry(enUrl, priority, alts));
      for (const loc of activeLocs) {
        entries.push(urlEntry(`${SITE_ORIGIN}${pageUrlPath(slug, loc)}`, priority, alts));
      }
    }
    for (const [slug] of LEGAL) {
      entries.push(urlEntry(`${SITE_ORIGIN}/${slug}`, "0.3"));
    }
    if (builtDocs) {
      for (const { url, priority } of builtDocs.sitemapEntries) {
        entries.push(urlEntry(url, priority));
      }
    }
    writeFileSync(
      join(out, "sitemap.xml"),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`,
    );
  }
}

// The card runtime, exactly as the app serves it.
const rt = join(out, "runtime");
mkdirSync(join(rt, "vendor"), { recursive: true });
for (const f of ["runtime.js", "i18n.js", "card.css", "code.css", "mathexpr.js", "audio.js", "dock.js"]) cpSync(join(root, "runtime", f), join(rt, f));
const katexDist = join(dirname(require.resolve("katex/package.json")), "dist");
cpSync(join(katexDist, "katex.mjs"), join(rt, "vendor/katex.js"));
cpSync(join(katexDist, "katex.min.css"), join(rt, "vendor/katex.css"));
cpSync(join(katexDist, "fonts"), join(rt, "vendor/fonts"), { recursive: true });
cpSync(join(dirname(require.resolve("marked/package.json")), "lib/marked.esm.js"), join(rt, "vendor/marked.js"));
cpSync(join(root, "web/dist/kit"), join(rt, "kit"), { recursive: true });
// The real scheduler, for the deadline chart.
mkdirSync(join(out, "vendor"), { recursive: true });
cpSync(join(root, "node_modules/ts-fsrs/dist/index.mjs"), join(out, "vendor/ts-fsrs.js"));

// The sandbox prelude (`std` and the seeded `rng`), taken from the engine so the two can't drift.
const sandbox = readFileSync(join(root, "src/core/sandbox.ts"), "utf8");
const prelude = /const PRELUDE = String\.raw`([\s\S]*?)\n`;/.exec(sandbox)?.[1];
if (!prelude) throw new Error("couldn't find PRELUDE in src/core/sandbox.ts");

// Demo cards: real showcase items and their types.
const pack = JSON.parse(readFileSync(join(root, "examples/showcase.pack.json"), "utf8"));
const DEMOS = [
  { id: "showcase.chess.smothered", label: "Chess" },
  { id: "showcase.unit-circle.mixed", label: "Unit circle" },
  { id: "showcase.chord.triads", label: "Piano" },
  { id: "showcase.math.derivative", label: "Math" },
  { id: "showcase.graph-walk.bfs", label: "Graphs" },
  { id: "showcase.timeline.computing", label: "Timeline" },
  { id: "showcase.staff.treble", label: "Sheet music" },
  { id: "showcase.plot.parabola", label: "Plot" },
  { id: "showcase.color.hex", label: "Color" },
  { id: "showcase.typing.english", label: "Typing" },
];
const typeDir = (id: string) => [join(root, "examples/showcase/types", id), join(root, "types", id)].find((d) => existsSync(join(d, "type.json")))!;
mkdirSync(join(out, "frames"), { recursive: true });
const fontFace = `<style>@font-face{font-family:"Inter";src:url("assets/fonts/inter.woff2") format("woff2");font-weight:100 900;font-display:swap}@font-face{font-family:"JetBrains Mono";src:url("assets/fonts/jetbrains-mono.woff2") format("woff2");font-weight:100 800;font-display:swap}</style>`;
const demos = DEMOS.map(({ id, label }) => {
  const item = pack.items.find((i: { id: string }) => i.id === id);
  if (!item) throw new Error(`no showcase item ${id}`);
  const def = loadTypeDir(typeDir(item.type));
  // Frames sit in /frames/ and resolve everything from the site root through <base>.
  // On the landing page the cards sit in a smaller window than in the app, so big boards shrink.
  const fit = `<style>.ch-board svg{max-width:16rem;transition:max-width .5s cubic-bezier(.22,1,.36,1)}.uc-stage{max-width:250px}.gw-svg{max-width:280px}.pl-stage{max-width:260px}.co-swatch{height:3.2rem}.co-sliders{gap:.3rem}.co-slider input{height:2.2rem}.co-hex{font-size:1.7rem}.st-staff svg{max-width:17rem}.kb-oct{max-width:15rem}body[data-mode=result] .ch-board svg{max-width:12rem}@media (min-width:400px){.kb:not(.kb-nowrap){flex-wrap:nowrap;gap:0}.kb:not(.kb-nowrap) .kb-oct{flex-basis:0;max-width:15rem}}</style>`;
  const html = cardFrame(def, "__BASE__")
    .replace('<base href="__BASE__">', `<base href="../">${fontFace}`)
    .replace("</head>", `${fit}\n<script src="assets/demo-driver.js"></script>\n</head>`)
    .replaceAll("__BASE__", "./");
  writeFileSync(join(out, "frames", `${def.id}.html`), html);
  const grader = def.grader as { kind: string; code?: string };
  if (grader.kind !== "script" || !grader.code) throw new Error(`${id}: demos need script-graded types`);
  return {
    id,
    label,
    type: def.id,
    name: def.name,
    // The landing page shows the task, not the lesson: the explanatory note stays in the app.
    fields: Object.fromEntries(Object.entries({ ...fieldDefaults(def), ...item.fields }).filter(([k]) => k !== "note" && k !== "demo" && k !== "demoGrade")),
    prepare: def.prepare ?? null,
    grade: grader.code,
    private: def.fields.filter((f) => f.private).map((f) => f.name),
  };
});
// The repertoire: every card type in the box, live, for the visitor's own hands. Items come from
// the showcase pack (one per type) plus site/variants.json, more items of the same types that the
// repertoire rotates through but the tour in the app doesn't need.
const variants: { id: string; type: string; fields: Record<string, unknown> }[] = JSON.parse(readFileSync(join(here, "variants.json"), "utf8"));
const itemById = (id: string) => pack.items.find((i: { id: string }) => i.id === id) ?? variants.find((i) => i.id === id);
const REPERTOIRE: [string, [string, string, string, string[]][]][] = [
  ["Recall", [
    ["basic", "Flip a card", "The classic: think of the answer, turn the card over, and be honest with yourself.", ["showcase.basic.sky"]],
    ["typed", "Type the answer", "A short answer typed from memory, checked against the accepted spellings.", ["showcase.typed.capital"]],
    ["mcq", "Pick the answer", "Options shuffled every time, so you remember the answer, not its position.", ["showcase.mcq.day"]],
    ["cloze", "Fill the blanks", "A sentence with holes in it. Each blank is checked on its own.", ["showcase.cloze.haiku"]],
    ["match", "Match the pairs", "Wire each item to its partner. The right side comes shuffled.", ["showcase.match.paintings"]],
  ]],
  ["Calculate", [
    ["numeric", "Compute, with units", "New numbers every review. Units are fine, and the answer gets a tolerance.", ["showcase.numeric.train"]],
    ["math", "Write the expression", "Type it however you like: any equivalent form is accepted, and it renders as you type.", ["showcase.math.derivative", "showcase.math.factor", "showcase.math.roots", "showcase.math.exact", "showcase.math.line"]],
    ["estimate", "Estimate it", "Slide to your best guess. Close is full credit, near is partial.", ["showcase.estimate.everest", "showcase.estimate.heartbeats"]],
    ["balance", "Balance the equation", "Step the coefficients until every atom balances. The tally updates as you go.", ["showcase.balance.combustion", "showcase.balance.rust", "showcase.balance.aluminium-acid"]],
    ["unit-circle", "Find the angle", "Put the angle where it belongs, in degrees, radians or both.", ["showcase.unit-circle.mixed", "showcase.unit-circle.radians"]],
    ["plot", "Mark the points", "Tap the points that matter on the grid: roots, vertices, intersections.", ["showcase.plot.parabola", "showcase.plot.lines"]],
  ]],
  ["Arrange", [
    ["order", "Put them in order", "Drag the blocks, or move them with the keyboard. Partial credit for what's already in order.", ["showcase.order.scale"]],
    ["timeline", "Place it in time", "Drag each event to its year. Graded on order and on how many years off.", ["showcase.timeline.computing", "showcase.timeline.physics"]],
    ["graph-walk", "Walk the graph", "Tap the nodes in the order the algorithm would visit them, on a graph made for this review.", ["showcase.graph-walk.bfs", "showcase.graph-walk.dfs"]],
  ]],
  ["Code", [
    ["code", "Write a function", "A real editor. The answer runs against hidden tests in a sandbox.", ["showcase.code.roman"]],
    ["regex", "Write the regex", "The visible tests light up as you type; hidden ones decide the grade.", ["showcase.regex.hex-color", "showcase.regex.iso-date"]],
    ["bug-hunt", "Find the bug", "Point at the line that's wrong. The fix appears afterwards.", ["showcase.bug-hunt.moving-average", "showcase.bug-hunt.closure-retry"]],
    ["bits", "Flip the bits", "Flip switches until the binary makes the number.", ["showcase.bits.unsigned", "showcase.bits.twos-complement"]],
  ]],
  ["Play & listen", [
    ["chess", "Mate in one", "Find the mate on a real board. Tap, or drag the piece.", ["showcase.chess.smothered", "showcase.chess.queen-f2"]],
    ["chord", "Build the chord", "Play it on the keyboard. Any voicing or inversion counts.", ["showcase.chord.triads", "showcase.chord.sevenths"]],
    ["staff", "Read the note", "Read the note off the staff and play it.", ["showcase.staff.treble", "showcase.staff.bass"]],
    ["interval", "Name the interval", "Ear training: listen to two notes and name the distance between them. Turn your sound on.", ["showcase.interval.basic", "showcase.interval.all"]],
    ["color", "Mix the color", "Build the color from its hex code with hue, saturation and lightness.", ["showcase.color.hex"]],
    ["sprint", "Beat the clock", "Thirty seconds of mental arithmetic. It submits itself when the time is up.", ["showcase.sprint.mixed"]],
    ["typing", "Type fast", "A Monkeytype-style typing test. The clock starts on your first key, and the result is your WPM.", ["showcase.typing.english", "showcase.typing.python"]],
  ]],
  ["Draw & write", [
    ["free", "Prove it", "A proof in your own words, with math that renders as you type.", ["showcase.free.induction"]],
    ["draw", "Write it by hand", "Draw or write it with your finger or mouse. A vision model reads the strokes.", ["showcase.draw.kanji-water", "showcase.draw.parabola"]],
  ]],
];
// The new Market decks (site/tools/new-decks.mjs copies their types and a few real items into
// site/decks/). They live in the Market, not in examples/, so they're loaded from there.
type DeckFile = { type: any; items: { id: string; type: string; deck: string; fields: Record<string, unknown> }[]; assets: string[]; deck: { name: string; cards: number; decks: number } };
const deckFiles = new Map<string, DeckFile>(
  readdirSync(join(here, "decks")).filter((f) => f.endsWith(".json")).map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(join(here, "decks", f), "utf8"))]),
);
REPERTOIRE.find(([g]) => g === "Play & listen")![1].push(["flippy", "Shoot the invaders", "Flippy Bit: flip eight bits until they spell the hex number falling at you. A drill, measured in invaders.", ["flippy.hex"]]);
REPERTOIRE.splice(REPERTOIRE.findIndex(([g]) => g === "Code"), 0, ["Explore", [
  ["anatomy-3d", "Anatomy 3D", "Rotate the skull and heart to find a structure or identify the highlighted part.", deckFiles.get("anatomy-3d")!.items.map(i => i.id)],
  ["country-map", "Find it on the map", "Name the country that's lit up, or find the one that's named. Zoom and pan like a real map.", ["geo.country.can", "geo.country.jpn", "geo.country.ita", "geo.country.egy", "geo.country.per", "geo.country.mng"]],
  ["element", "Read the table", "Tap an element on a blank periodic table, name a lit cell, or give its family and configuration.", ["pt.locate.fe", "pt.identify.ne", "pt.name.au", "pt.family.w", "pt.config.c", "pt.numbers.c"]],
]]);
REPERTOIRE.find(([g]) => g === "Recall")![1].push(["de-vocab-market", "German", "Listen to German nouns and practice meanings, articles and plurals with Victor Bonato’s A1 deck.", deckFiles.get("de-vocab-market")!.items.map(i => i.id)]);
const deckItem = (id: string) => [...deckFiles.values()].flatMap((d) => d.items).find((i) => i.id === id);
// A type from the examples folder or from site/decks/, with the asset hashes its frame needs.
function loadSiteType(type: string): { def: any; assets?: { type: string; files: { name: string; hash: string }[] } } {
  const d = deckFiles.get(type);
  if (!d) return { def: loadTypeDir(typeDir(type), { assets: false }) };
  const files = d.assets.map((name) => ({ name, hash: createHash("sha256").update(readFileSync(join(here, "src/type-assets", type, name))).digest("hex") }));
  return { def: d.type, assets: { type, files } };
}
// Pick one face per example in decks that test the same item several ways.
const FACE: Record<string, string> = {
  "geo.country.jpn": "locate", "geo.country.egy": "locate", "geo.country.mng": "locate",
  "german-vocab-a1-anki-PKw_VqYT1_": "t0", // die Zeit, meaning
  "german-vocab-a1-anki-CV2ubhn_.G": "t1", // das Jahr, recall
  "german-vocab-a1-anki-tu4_C___25": "t0", // der Hund, meaning
  "german-vocab-a1-anki-nw__a_6W_-": "t3", // der Baum, plural
};

// In the repertoire the card has most of the content width; keep tall visuals compact and harmonize
// micro-UI (circular map controls, bold readable map prompt, scoped map pill, refined inline blanks & underlines).
const galleryFit = `<style>${readFileSync(join(here, "src/assets/card-preview.css"), "utf8")}
body{font-size:14.5px!important;line-height:1.5!important}#card{gap:0.82rem!important}.prose{font-size:0.95rem!important}.prose p{margin:0.35em 0!important}.ch-board svg{max-width:17.5rem!important}.uc-stage{max-width:240px!important}.gw-svg{max-width:255px!important;max-height:205px!important}.pl-stage{max-width:265px!important}.st-staff svg{max-width:18rem!important}.cm-svg{height:255px!important}canvas:not(.fb-canvas,.a3-canvas){max-height:225px!important}.fb-stage{max-width:340px!important}body[data-mode=result] .ch-board svg{max-width:14rem!important}.cm-stage{border-radius:14px!important}.cm-zoom{gap:0.34rem!important;right:0.55rem!important;top:0.55rem!important}.cm-zoom button{width:2rem!important;height:2rem!important;border-radius:999px!important;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:background-color 0.14s,transform 0.14s}.cm-zoom button:hover{transform:scale(1.06)}.cm-eyebrow{font-size:1.12rem!important;font-weight:700!important;letter-spacing:-0.025em!important;text-transform:none!important;color:var(--foreground)!important;line-height:1.22!important}[data-face="locate"] .cm-eyebrow{font-size:0.72rem!important;font-weight:600!important;letter-spacing:0.07em!important;text-transform:uppercase!important;color:var(--muted-foreground)!important}.cm-ask,.e-prompt,.e-q{font-weight:700!important;letter-spacing:-0.022em!important}.cm-input{border-radius:999px!important;padding:0.62rem 1.15rem!important;font-size:0.94rem!important;border:1px solid color-mix(in oklab,var(--foreground) 14%,transparent)!important;background:color-mix(in oklab,var(--foreground) 3%,transparent)!important;transition:border-color 0.16s,box-shadow 0.16s}.cm-input:focus{border-color:var(--highlight)!important;box-shadow:0 0 0 3px color-mix(in oklab,var(--highlight) 20%,transparent)!important}.cm-hint{font-size:0.76rem!important;opacity:0.72}.blank .e-input{border:0!important;border-bottom:1.5px solid color-mix(in oklab,var(--foreground) 30%,transparent)!important;border-radius:5px 5px 1px 1px!important;background:color-mix(in oklab,var(--foreground) 6%,transparent)!important;padding:1px 8px!important;min-width:2.6em;font:500 0.8em/1.35 var(--font-sans)!important;transition:border-color 0.15s,background-color 0.15s}.blank .e-input:focus{border-bottom-color:var(--highlight)!important;background:color-mix(in oklab,var(--highlight) 12%,transparent)!important;box-shadow:none!important;outline:none!important}#answer.e-input{border:0!important;border-bottom:1.5px solid color-mix(in oklab,var(--foreground) 22%,transparent)!important;border-radius:0!important;background:transparent!important;padding:0.45rem 0.2rem!important;box-shadow:none!important;transition:border-color 0.16s}#answer.e-input:focus{border-bottom-color:var(--highlight)!important;box-shadow:none!important;outline:none!important}</style>`;
// A card focuses its first input when it mounts. Down here that would pull the keyboard (and on a
// phone, the on-screen keyboard) into a card the visitor only scrolled past, so focus waits until
// the page says they picked it.
const holdFocus = `<script>(() => { let ok = false; const f = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (o) { if (ok) return f.call(this, { ...(o ?? {}), preventScroll: true }); }; addEventListener("message", (e) => { if (e.source === parent && e.data?.etude === 1 && e.data.type === "rep-focus") ok = true; }); })();</script>`;
mkdirSync(join(out, "frames/gallery"), { recursive: true });
const gallery = REPERTOIRE.flatMap(([group, entries]) => entries.map(([type, label, desc, ids]) => {
  const { def, assets } = loadSiteType(type);
  const credit = type === "anatomy-3d" ? "BodyParts3D · © The Database Center for Life Science · CC BY 4.0"
    : type === "de-vocab-market" ? "German Vocabulary A1 · Victor Bonato" : "";
  const html = cardFrame(def, "__BASE__", assets)
    .replace("</body>", credit ? `<footer class="e-muted demo-credit">${credit}</footer></body>` : "</body>")
    .replace('<base href="__BASE__">', `<base href="../../">${fontFace}`)
    .replace("</head>", `${galleryFit}\n<script src="assets/demo-driver.js"></script>\n${holdFocus}\n</head>`)
    .replaceAll("__BASE__", "./");
  writeFileSync(join(out, "frames/gallery", `${def.id}.html`), html);
  const items = ids.map((id) => {
    const item = itemById(id) ?? deckItem(id);
    if (!item) throw new Error(`repertoire: no item ${id}`);
    if (item.type !== type) throw new Error(`repertoire: ${id} is a ${item.type} item, not ${type}`);
    // Watch-mode example answers stay in the app.
    const { demo: _d, demoGrade: _g, ...own } = item.fields as Record<string, unknown>;
    return { id, fields: { ...fieldDefaults(def), ...own }, ...(FACE[id] ? { face: FACE[id] } : {}) };
  });
  const g = def.grader as { kind: string; code?: string };
  const prep = def.prepare ?? "";
  const entry = {
    group,
    label,
    type: def.id,
    name: def.name,
    desc,
    // script, hybrid (a script that may hand the answer to AI), ai or self
    grader: g.kind,
    // A type that hides its verdict (a drill like Flippy Bit) reports its numbers instead.
    quiet: def.showVerdict === false,
    metrics: def.metrics ?? null,
    // Ends itself (game over): no Check button while it runs.
    auto: type === "flippy",
    grade: g.code ?? null,
    prepare: def.prepare ?? null,
    private: def.fields.filter((f: { private?: boolean }) => f.private).map((f: { name: string }) => f.name),
    // What another go gives you: a new variant (a generator, random picks or another item), the
    // same card reshuffled, or the same card again.
    again: items.length > 1 || items.some((i) => typeof i.fields.generator === "string") || /\brng\.(int|float|pick|bool|next)\b/.test(prep) ? "variant" : /\brng\.shuffle\b/.test(prep) ? "shuffle" : "reset",
    items,
  };
  // Keep asset-backed demos' items and scripts off the landing page until the tab opens.
  if (!assets?.files.length) return entry;
  const { items: examples, grade, prepare, ...preview } = entry;
  const data = JSON.stringify({ items: examples, grade, prepare });
  const path = `frames/gallery/${def.id}.json`;
  writeFileSync(join(out, path), data);
  return { ...preview, data: `${path}?v=${createHash("sha256").update(data).digest("hex").slice(0, 8)}` };
}));
const allTypes = [join(root, "types"), join(root, "examples/showcase/types")].flatMap((d) => readdirSync(d).filter((t: string) => existsSync(join(d, t, "type.json"))));
const missing = allTypes.filter((t) => !gallery.some((e) => e.type === t));
// A new type should get a place in REPERTOIRE; until then the build says so instead of failing.
if (missing.length) console.warn(`site: the repertoire is missing types: ${missing.join(", ")}`);

// Highlighted source for the "card types are code" section and the generator example, using the
// same highlighter classes (tok-*) as the app, styled by runtime/code.css.
const { highlightCode, classHighlighter } = await import("@lezer/highlight");
const { javascriptLanguage } = await import("@codemirror/lang-javascript");
const { jsonLanguage } = await import("@codemirror/lang-json");
const { htmlLanguage } = await import("@codemirror/lang-html");
const { cssLanguage } = await import("@codemirror/lang-css");
const LANGS = { js: javascriptLanguage, json: jsonLanguage, html: htmlLanguage, css: cssLanguage } as const;
const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
function highlight(code: string, lang: keyof typeof LANGS): string {
  let html = "";
  highlightCode(code, LANGS[lang].parser.parse(code), classHighlighter, (text, cls) => {
    html += cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text);
  }, () => (html += "\n"));
  return html;
}
const showType = join(root, "examples/showcase/types/unit-circle");
const FILES = [
  ["type.json", "json", "The fields an item fills in, which of them stay private, and the grader."],
  ["template.html", "html", "What the card shows. Blocks inside <template data-on=\"result\"> appear after grading."],
  ["style.css", "css", "Styles for this card only, built on the theme's variables."],
  ["prepare.js", "js", "Runs on the server: picks this review's angle and keeps the answer out of the frame."],
  ["card.js", "js", "Runs in the card's sandboxed frame: the draggable circle and the answer it reports."],
  ["grade.js", "js", "Runs on the server: full credit on the angle, half credit one step off."],
] as const;
const files = FILES.map(([name, lang, note]) => {
  const src = readFileSync(join(showType, name), "utf8");
  return { name, note, lines: src.split("\n").length, html: highlight(src.replace(/\n$/, ""), lang) };
});
// The schedulers that ship with Etude, run in the Tempo section exactly as the engine runs them,
// plus the example a user writes in docs/schedulers.md.
const schedDoc = readFileSync(join(root, "docs/schedulers.md"), "utf8");
const SCHEDULERS = {
  drill: readFileSync(join(root, "schedulers/drill/schedule.js"), "utf8"),
  leitner: readFileSync(join(root, "schedulers/leitner/schedule.js"), "utf8"),
  monday: /```js\n(\/\/ Next Monday[\s\S]*?)```/.exec(schedDoc)?.[1] ?? "",
};
if (!SCHEDULERS.monday) throw new Error("couldn't find the every-monday example in docs/schedulers.md");
const previewThemes = ["midnight", "snow", "night", "graphite", "dusk", "daylight", "paper"].map(id => {
  const { name, scheme, vars } = builtinTheme(id)!;
  const accent = id === "midnight" ? DEFAULT_ACCENT : vars["--highlight"];
  const onAccent = scheme === "light" ? "#ffffff" : "#0c1112";
  return [
    name,
    vars["--background"],
    vars["--foreground"],
    vars["--sidebar"],
    accent,
    vars["--card"],
    vars["--muted-foreground"],
    vars["--border"],
    vars["--accent"],
    vars["--new"],
    vars["--learn"],
    vars["--review"],
    onAccent,
  ];
});
const derivative = itemById("showcase.math.derivative")!;
const generator = { code: derivative.fields.generator as string, html: highlight(derivative.fields.generator, "js") };

writeFileSync(
  join(out, "data.js"),
  `// Generated by site/build.ts.\nexport const PRELUDE = ${JSON.stringify(prelude)};\nexport const DEMOS = ${JSON.stringify(demos)};\nexport const TYPE_FILES = ${JSON.stringify(files)};\nexport const GENERATOR = ${JSON.stringify(generator)};\nexport const GALLERY = ${JSON.stringify(gallery)};\nexport const SCHEDULERS = ${JSON.stringify(SCHEDULERS)};\nexport const PREVIEW_THEMES = ${JSON.stringify(previewThemes)};\n`,
);

// The hero's tab strip is in the HTML from the start, so the window isn't empty before the script runs.
{
  const p = join(out, "index.html");
  const tabs = demos.map((d, i) => `<button class="stage-tab" role="tab" type="button" aria-selected="${i === 0}" data-i="${i}">${escapeHtml(d.label)}</button>`).join("");
  writeFileSync(p, readFileSync(p, "utf8").replace("{{STAGE_TABS}}", tabs));
  const siteLocalesDir = join(here, "locales");
  if (existsSync(siteLocalesDir)) {
    for (const loc of readdirSync(siteLocalesDir)) {
      const lp = join(out, loc, "index.html");
      const sp = join(siteLocalesDir, loc, "strings.json");
      if (!existsSync(lp) || !existsSync(sp)) continue;
      const demoLabels = JSON.parse(readFileSync(sp, "utf8")).demos ?? {};
      const locTabs = demos.map((d, i) => `<button class="stage-tab" role="tab" type="button" aria-selected="${i === 0}" data-i="${i}">${escapeHtml(demoLabels[d.id] ?? d.label)}</button>`).join("");
      writeFileSync(lp, readFileSync(lp, "utf8").replace("{{STAGE_TABS}}", locTabs));
    }
  }
}

// The live Stats panels: the app's own React components with the demo snapshots, into dist/live/.
const fastCache = process.env.ETUDE_SITE_FAST_CACHE;
if (fastCache && existsSync(join(fastCache, "live")) && existsSync(join(fastCache, "app"))) {
  cpSync(join(fastCache, "live"), join(out, "live"), { recursive: true });
  cpSync(join(fastCache, "app"), join(out, "app"), { recursive: true });
} else {
  execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--config", join(here, "stats-embed/vite.config.ts")], { cwd: root, stdio: "inherit" });

  // The web edition: the whole app running in the browser with no server, at /app/ (src/browser).
  // 404.html sends deep links under /app/ back to it.
  execFileSync(process.execPath, [join(root, "src/browser/tools/build-frame.mjs")], { cwd: root, stdio: "inherit" });
  execFileSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build", "--config", join(root, "src/browser/vite.config.ts")], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, VITE_APP_BASE: "/app", ETUDE_BROWSER_OUT: join(out, "app") },
  });
}

// One on-demand ES module for both practice plots. Keep it out of the landing page's module graph.
{
  const { build } = await import("vite");
  await build({
    configFile: false, publicDir: false,
    build: {
      outDir: join(out, "assets"), emptyOutDir: false, modulePreload: false,
      lib: { entry: join(here, "etudim/cards.js"), formats: ["es"], fileName: () => "etudim-cards.js" },
      rolldownOptions: { output: { minify: true, comments: { legal: true } } },
    },
  });
}

// Content-hash cache busting (?v=<sha8>) so returning visitors never mix fresh HTML with stale cached CSS/JS/icons.
{
  const hashOf = (rel: string) =>
    createHash("sha256").update(readFileSync(join(out, rel))).digest("hex").slice(0, 8);
  const dataV = hashOf("data.js");
  const showcasePath = join(out, "assets/showcase.js");
  const plotsV = hashOf("assets/etudim-cards.js");
  writeFileSync(showcasePath, readFileSync(showcasePath, "utf8").replace('"./etudim-cards.js"', `"./etudim-cards.js?v=${plotsV}"`));
  const siteJsPath = join(out, "assets/site.js");
  if (existsSync(siteJsPath)) {
    writeFileSync(siteJsPath, readFileSync(siteJsPath, "utf8").replaceAll('"../data.js"', `"../data.js?v=${dataV}"`));
  }
  const versions = new Map<string, string>();
  for (const rel of [
    "data.js", "assets/site.css", "assets/showcase.css", "assets/modularity.css", "assets/mobile.css", "assets/pages.css", "assets/docs.css", "assets/site.js", "assets/showcase.js", "assets/modularity.js", "assets/minigames.js",
    "assets/page.js", "assets/docs.js", "assets/download.js", "assets/demo-driver.js", "assets/og.png", "favicon.svg", "favicon.ico", "favicon-48x48.png", "favicon-192x192.png", "apple-touch-icon.png", "icon-512.png",
    "assets/video/yt-tour-poster.webp", "assets/video/etude-tour.mp4", "assets/video/etude-tour.webm",
  ]) {
    if (existsSync(join(out, rel))) versions.set(rel, hashOf(rel));
  }
  const boardV = hashOf("assets/games/board.js");
  const mgPath = join(out, "assets/minigames.js");
  if (existsSync(mgPath)) {
    let mgSrc = readFileSync(mgPath, "utf8");
    for (const mod of ["game-piano.js", "game-algo-boss.js", "game-kanji.js"]) {
      const game = join(out, "assets/games", mod);
      if (!existsSync(game)) continue;
      writeFileSync(game, readFileSync(game, "utf8").replaceAll('"./board.js"', `"./board.js?v=${boardV}"`));
      const v = hashOf(`assets/games/${mod}`);
      if (v) mgSrc = mgSrc.replaceAll(`"./games/${mod}"`, `"./games/${mod}?v=${v}"`);
    }
    writeFileSync(mgPath, mgSrc);
    versions.set("assets/minigames.js", hashOf("assets/minigames.js"));
  }
  if (existsSync(siteJsPath)) {
    let sjs = readFileSync(siteJsPath, "utf8");
    for (const mod of ["minigames.js", "showcase.js", "modularity.js"]) {
      const v = versions.get(`assets/${mod}`);
      if (v) sjs = sjs.replaceAll(`"./${mod}"`, `"./${mod}?v=${v}"`);
    }
    writeFileSync(siteJsPath, sjs);
    versions.set("assets/site.js", hashOf("assets/site.js"));
  }
  const stamp = (html: string) => {
    let next = html;
    for (const [rel, v] of versions) {
      const esc = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      next = next.replace(new RegExp(`\\b(href|src|content)="((?:https://etude\\.study/|(?:\\.\\./)+|/)?${esc})"`, "g"), `$1="$2?v=${v}"`);
    }
    return next;
  };
  const htmlDirs = [out];
  if (existsSync(join(out, "vs"))) htmlDirs.push(join(out, "vs"));
  if (builtDocs) {
    for (const d of builtDocs.htmlDirs) if (existsSync(d)) htmlDirs.push(d);
  }
  const siteLocalesDir = join(here, "locales");
  if (existsSync(siteLocalesDir)) {
    for (const loc of readdirSync(siteLocalesDir)) {
      if (existsSync(join(out, loc))) htmlDirs.push(join(out, loc));
      if (existsSync(join(out, loc, "vs"))) htmlDirs.push(join(out, loc, "vs"));
    }
  }
  if (existsSync(join(out, "frames"))) htmlDirs.push(join(out, "frames"));
  if (existsSync(join(out, "frames/gallery"))) htmlDirs.push(join(out, "frames/gallery"));
  for (const dir of htmlDirs) {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".html")) continue;
      const p = join(dir, f);
      writeFileSync(p, stamp(readFileSync(p, "utf8")));
    }
  }
}

console.log(JSON.stringify({ out, version: pkg.version, demos: demos.map((d) => d.type), gallery: gallery.length, docsPages: builtDocs?.pageCount ?? 0, cliGroups: builtDocs?.cliGroupCount ?? 0 }));
