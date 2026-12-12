// Documentation portal builder for etude.study/docs/
// Builds:
//   - Curated user & developer guides from site/docs/*.md
//   - Live auto-generated CLI reference (/docs/cli and /docs/cli/<group>) from src/cli/registry.ts
//   - Companion raw Markdown mirrors (/docs/<slug>.md) for every page
//   - Client-side search index (/docs/search-index.json)
//   - GEO / AI discovery files (/llms.txt, /llms-full.txt, /.well-known/llms*.txt, /docs/llms.txt, /docs/sitemap.md)
//   - /documentation -> /docs/ clean redirects
//   - JSON-LD (TechArticle / CollectionPage, BreadcrumbList, HowTo, FAQPage, WebSite SearchAction)
//   - Internal link integrity check across all generated docs pages
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Marked } from "marked";
import { COMMANDS, EXIT_CODES, GLOBAL_FLAGS, GROUPS, flagsOf, type CommandSpec, type FlagSpec } from "../src/cli/registry.ts";
import "../src/cli/commands/index.ts";
import { argsLabel, flagLabel } from "../src/cli/help.ts";

const SITE_ORIGIN = "https://etude.study";
const REPO_URL = "https://github.com/Zibhelina/etude";

const SECTION_ORDER = [
  "Start here",
  "Study & Cards",
  "Notebook & Files",
  "Sync & Sharing",
  "AI & Agents",
  "Build & Extend",
  "Reference",
] as const;

export interface BuiltDocsResult {
  sitemapEntries: { url: string; priority: string }[];
  htmlDirs: string[];
  pageCount: number;
  cliGroupCount: number;
}

interface DocPage {
  slug: string; // e.g. "index", "quickstart", "cli", "cli/deck"
  title: string;
  description: string;
  section: string;
  order: number;
  kicker: string;
  schema: "article" | "howto" | "faq" | "collection";
  lastUpdated: string;
  editPath: string;
  bodyMd: string;
  isCliGroup?: boolean;
  cliGroupName?: string;
  cliCount?: number;
}

interface TocHeading {
  id: string;
  text: string;
  depth: 2 | 3;
}

const escAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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

const slugify = (s: string) =>
  stripTags(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const safeJsonLd = (obj: unknown) => JSON.stringify(obj).replace(/</g, "\\u003c");

function parseFrontMatter(raw: string, fileLabel: string) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  if (!m) throw new Error(`${fileLabel}: missing YAML frontmatter`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    meta[key] = val;
  }
  if (!meta.title || !meta.description || !meta.section) {
    throw new Error(`${fileLabel}: frontmatter requires title, description, and section`);
  }
  return { meta, body: raw.slice(m[0].length).trim() };
}

function replaceTokens(
  raw: string,
  re: RegExp,
  renderMatch: (m: RegExpExecArray) => string,
): string {
  let out = "";
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out += escHtml(raw.slice(last, idx));
    out += renderMatch(m);
    last = idx + m[0].length;
  }
  if (last < raw.length) out += escHtml(raw.slice(last));
  return out;
}

// Lightweight build-time syntax highlighter (zero external deps, clean semantic spans)
export function highlightCode(raw: string, langRaw: string): string {
  const lang = (langRaw || "").toLowerCase().trim();
  if (!lang || lang === "text" || lang === "plain" || lang === "txt") return escHtml(raw);

  if (lang === "json" || lang === "jsonc") {
    return replaceTokens(
      raw,
      /("(?:\\.|[^"\\\n])*")(\s*:)|("(?:\\.|[^"\\\n])*")|(\/\/[^\n]*)|\b(true|false|null)\b|(?<![\w])(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g,
      (m) => {
        const [, key, colon, str, com, kw, num] = m;
        if (key) return `<span class="tok-key">${escHtml(key)}</span>${escHtml(colon)}`;
        if (str) return `<span class="tok-str">${escHtml(str)}</span>`;
        if (com) return `<span class="tok-com">${escHtml(com)}</span>`;
        if (kw) return `<span class="tok-kw">${escHtml(kw)}</span>`;
        if (num) return `<span class="tok-num">${escHtml(num)}</span>`;
        return escHtml(m[0]);
      },
    );
  }

  if (lang === "sh" || lang === "bash" || lang === "shell" || lang === "zsh") {
    return raw
      .split("\n")
      .map((line) => {
        if (/^\s*#/.test(line)) return `<span class="tok-com">${escHtml(line)}</span>`;
        return replaceTokens(
          line,
          /("(?:\\.|[^"\\])*"|'[^']*')|((?:^|\s)#[^\n]*$)|(\s--?[a-zA-Z0-9_-]+)|(\b(?:etude|npm|npx|node|git|claude|curl|brew|winget|export|cd|mkdir|cat|echo)\b)/g,
          (m) => {
            const [, str, com, flag, cmd] = m;
            if (str) return `<span class="tok-str">${escHtml(str)}</span>`;
            if (com) return `<span class="tok-com">${escHtml(com)}</span>`;
            if (flag) return `<span class="tok-key">${escHtml(flag)}</span>`;
            if (cmd) return `<span class="tok-fn">${escHtml(cmd)}</span>`;
            return escHtml(m[0]);
          },
        );
      })
      .join("\n");
  }

  if (lang === "js" || lang === "javascript" || lang === "ts" || lang === "typescript") {
    return replaceTokens(
      raw,
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|of|in|while|async|await|export|import|from|default|type|interface|new|throw|try|catch|true|false|null|undefined)\b|\b(\d+(?:\.\d+)?)\b/g,
      (m) => {
        const [, com, str, kw, num] = m;
        if (com) return `<span class="tok-com">${escHtml(com)}</span>`;
        if (str) return `<span class="tok-str">${escHtml(str)}</span>`;
        if (kw) return `<span class="tok-kw">${escHtml(kw)}</span>`;
        if (num) return `<span class="tok-num">${escHtml(num)}</span>`;
        return escHtml(m[0]);
      },
    );
  }

  if (lang === "http") {
    return replaceTokens(
      raw,
      /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|(\/api\/[^\s]*|\/embed[^\s]*|\/frame[^\s]*)|^([A-Za-z-]+)(:)/gm,
      (m) => {
        const [, method, path, header, colon] = m;
        if (method) return `<span class="tok-kw">${escHtml(method)}</span>`;
        if (path) return `<span class="tok-fn">${escHtml(path)}</span>`;
        if (header) return `<span class="tok-key">${escHtml(header)}</span>${escHtml(colon)}`;
        return escHtml(m[0]);
      },
    );
  }

  if (lang === "html" || lang === "xml") {
    return replaceTokens(
      raw,
      /(<!--[\s\S]*?-->)|(<\/?[a-zA-Z0-9-]+)|(\s[a-zA-Z0-9:-]+)(=)("[^"]*"|'[^']*')/g,
      (m) => {
        const [, com, tag, attrName, eq, val] = m;
        if (com) return `<span class="tok-com">${escHtml(com)}</span>`;
        if (tag) return `<span class="tok-kw">${escHtml(tag)}</span>`;
        if (attrName) return `<span class="tok-key">${escHtml(attrName)}</span>${escHtml(eq)}<span class="tok-str">${escHtml(val)}</span>`;
        return escHtml(m[0]);
      },
    );
  }

  if (lang === "css") {
    return replaceTokens(
      raw,
      /(\/\*[\s\S]*?\*\/)|(--[a-zA-Z0-9-]+)|([a-z-]+)(\s*:)/g,
      (m) => {
        const [, com, varName, prop, colon] = m;
        if (com) return `<span class="tok-com">${escHtml(com)}</span>`;
        if (varName) return `<span class="tok-fn">${escHtml(varName)}</span>`;
        if (prop) return `<span class="tok-key">${escHtml(prop)}</span>${escHtml(colon)}`;
        return escHtml(m[0]);
      },
    );
  }

  return escHtml(raw);
}

const CALLOUT_ICONS: Record<string, { label: string; cls: string; svg: string }> = {
  NOTE: {
    label: "Note",
    cls: "docs-callout--note",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>`,
  },
  TIP: {
    label: "Tip",
    cls: "docs-callout--tip",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>`,
  },
  IMPORTANT: {
    label: "Important",
    cls: "docs-callout--important",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`,
  },
  WARNING: {
    label: "Warning",
    cls: "docs-callout--warning",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
  },
};

const COPY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ARROW_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`;

function preprocessCardsBlocks(md: string): string {
  return md.replace(/^:::cards\n([\s\S]*?)^:::\s*$/gm, (_, block: string) => {
    const cards = block
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "))
      .map((l) => {
        const m = /^-\s+\[([^\]]+)\]\(([^)]+)\)\s*(?:[—–-]\s*(.*))?$/.exec(l);
        if (!m) return "";
        const [, title, href, desc = ""] = m;
        return `<a class="docs-card" href="${escAttr(href)}"><span class="docs-card-title"><span>${escHtml(title)}</span>${ARROW_ICON}</span>${desc ? `<p class="docs-card-desc">${escHtml(desc)}</p>` : ""}</a>`;
      })
      .filter(Boolean);
    return cards.length ? `<div class="docs-cards">\n${cards.join("\n")}\n</div>\n` : "";
  });
}

function renderMarkdown(
  srcMd: string,
  options: { faqMode?: boolean } = {},
): { html: string; headings: TocHeading[]; faqItems: { q: string; a: string }[]; howToSteps: { name: string; text: string }[] } {
  const headings: TocHeading[] = [];
  const usedIds = new Map<string, number>();
  const uniqueId = (raw: string) => {
    const base = slugify(raw) || "section";
    const n = usedIds.get(base) ?? 0;
    usedIds.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  };

  const md = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const plain = stripTags(inner);
        if (depth === 2 || depth === 3) {
          const id = uniqueId(plain);
          headings.push({ id, text: plain, depth });
          return `<h${depth} id="${id}">${inner}<a class="docs-anchor" href="#${id}" aria-label="Link to ${escAttr(plain)}">#</a></h${depth}>\n`;
        }
        return `<h${depth}>${inner}</h${depth}>\n`;
      },
      code({ text, lang }) {
        const cleanLang = (lang || "").trim().split(/\s+/)[0] || "";
        const highlighted = highlightCode(text, cleanLang);
        const langBadge = cleanLang ? `<span class="docs-code-lang">${escHtml(cleanLang)}</span>` : `<span class="docs-code-lang">text</span>`;
        return `<div class="docs-code"><div class="docs-code-head">${langBadge}<button type="button" class="docs-code-copy" data-copy-code>${COPY_ICON}<span>Copy</span></button></div><pre><code>${highlighted}</code></pre></div>\n`;
      },
      blockquote({ tokens }) {
        const inner = this.parser.parse(tokens).trim();
        const m = /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING)\](?:<br\s*\/?>|\s*\n|\s+)?([\s\S]*?)<\/p>([\s\S]*)$/i.exec(inner);
        if (m) {
          const kind = m[1].toUpperCase();
          const info = CALLOUT_ICONS[kind];
          const firstP = m[2].trim() ? `<p>${m[2].trim()}</p>` : "";
          const rest = m[3].trim();
          return `<aside class="docs-callout ${info.cls}" role="note"><p class="docs-callout-title">${info.svg}<span>${info.label}</span></p>${firstP}${rest}</aside>\n`;
        }
        return `<blockquote>\n${inner}\n</blockquote>\n`;
      },
      table(t) {
        const head = t.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const labels = t.header.map((c) => escAttr(c.text.replace(/[*_`]/g, "")));
        const rows = t.rows
          .map((r) => `<tr>${r.map((c, i) => `<td data-label="${labels[i]}">${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`)
          .join("\n");
        return `<div class="table-scroll"><table class="booktabs"><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
      },
    },
  });

  const faqItems: { q: string; a: string }[] = [];
  const howToSteps: { name: string; text: string }[] = [];

  if (options.faqMode) {
    // Convert ## Category + ### Question blocks into interactive <details> accordions + extract FAQPage schema
    const parts = srcMd.split(/^## /m);
    const introMd = parts[0].trim();
    const sections: string[] = [];
    if (introMd) sections.push(md.parse(preprocessCardsBlocks(introMd)) as string);
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const nl = part.indexOf("\n");
      const catTitle = (nl === -1 ? part : part.slice(0, nl)).trim();
      const catBody = (nl === -1 ? "" : part.slice(nl + 1)).trim();
      const catId = uniqueId(catTitle);
      headings.push({ id: catId, text: catTitle, depth: 2 });
      const qaBlocks = catBody.split(/^### /m).map((b) => b.trim()).filter(Boolean);
      const detailsHtml: string[] = [];
      for (const b of qaBlocks) {
        const qNl = b.indexOf("\n");
        const q = (qNl === -1 ? b : b.slice(0, qNl)).trim();
        const aMd = (qNl === -1 ? "" : b.slice(qNl + 1)).trim();
        if (!aMd) continue;
        const aHtml = (md.parse(aMd) as string).trim();
        faqItems.push({ q, a: stripTags(aHtml) });
        const qId = uniqueId(q);
        detailsHtml.push(`<details id="${qId}"><summary>${escHtml(q)}</summary>${aHtml}</details>`);
      }
      sections.push(`<h2 id="${catId}">${escHtml(catTitle)}<a class="docs-anchor" href="#${catId}" aria-label="Link to ${escAttr(catTitle)}">#</a></h2>\n<div class="faq">\n${detailsHtml.join("\n")}\n</div>`);
    }
    const html = sections.join("\n").replaceAll('<a href="http', '<a rel="noopener" href="http');
    return { html, headings, faqItems, howToSteps };
  }

  // Extract HowTo steps from ## headings + first paragraph
  for (const m of srcMd.matchAll(/^## ([^\n]+)\n+([^\n#][^\n]*)/gm)) {
    const name = m[1].replace(/^\d+\.\s*/, "").trim();
    const text = m[2].replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").trim();
    if (name && text) howToSteps.push({ name, text });
  }

  const preprocessed = preprocessCardsBlocks(srcMd);
  const html = (md.parse(preprocessed) as string).replaceAll('<a href="http', '<a rel="noopener" href="http');
  return { html, headings, faqItems, howToSteps };
}

// Generate live CLI docs directly from src/cli/registry.ts
function buildCliPages(version: string, today: string): DocPage[] {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const visible = COMMANDS.filter((c) => !c.legacy);
  const legacy = COMMANDS.filter((c) => c.legacy);
  const top = visible.filter((c) => !c.name.includes(" "));
  const dryRunCount = visible.filter((c) => c.dryRun).length;
  const confirmCount = visible.filter((c) => c.confirm).length;

  const flagRow = (f: FlagSpec): string => {
    const extra = [
      f.default !== undefined && f.default !== false ? `Default \`${JSON.stringify(f.default)}\`.` : "",
      f.alias?.length ? `Alias: ${f.alias.map((a) => `\`--${a}\``).join(", ")}.` : "",
    ].filter(Boolean);
    return `| \`${cell(flagLabel(f))}\` | \`${f.type}\` | ${cell([f.description, ...extra].join(" "))} |`;
  };

  const renderCommandMd = (c: CommandSpec): string => {
    const out: string[] = [`## etude ${c.name}`, "", c.summary];
    if (c.description) out.push("", c.description.trim());
    out.push("", "```bash", `etude ${c.name}${c.args?.length ? " " + argsLabel(c) : ""}${flagsOf(c).length ? " [flags]" : ""}`, "```");
    const traits = [
      c.writes ? "writes" : "read-only",
      c.dryRun ? "supports `--dry-run`" : null,
      c.confirm ? "requires `--yes`" : null,
      c.noDb ? "no database required" : null,
    ].filter(Boolean);
    out.push("", `*${traits.join(" · ")}*`);
    if (c.args?.length) {
      out.push("", "| Argument | Description |", "| --- | --- |");
      for (const a of c.args) {
        out.push(`| \`${a.name}${a.variadic ? "..." : ""}\`${a.required ? "" : " *(optional)*"} | ${cell(a.description)} |`);
      }
    }
    const flags = flagsOf(c);
    if (flags.length) {
      out.push("", "| Flag | Type | Description |", "| --- | --- | --- |");
      for (const f of flags) out.push(flagRow(f));
    }
    if (c.dynamicFlags) {
      out.push("", "Any additional `--<field> VALUE` or `--<field>-file PATH` sets that item field (run `etude type show <type>` to inspect field names).");
    }
    if (c.output) out.push("", `**Output:** ${c.output}`);
    if (c.examples?.length) out.push("", "```bash", ...c.examples, "```");
    return out.join("\n");
  };

  const pages: DocPage[] = [];

  // CLI Overview page (/docs/cli)
  const groupRows = GROUPS.map((g) => {
    const cmds = visible.filter((c) => c.name.startsWith(g.name + " "));
    const def = g.defaultVerb ? ` (default: \`${g.defaultVerb}\`)` : "";
    return `| [\`etude ${g.name}\`](cli/${g.name}) | ${cmds.length} | ${cell(g.summary)}${def} |`;
  });
  groupRows.push(`| [Top-level commands](cli/top-level) | ${top.length} | \`mcp\`, \`serve\`, \`update\`, \`search\`, \`commands\`, \`version\` |`);

  const legacyTable = legacy.length
    ? [
        "## Legacy command aliases",
        "",
        "Kept so older scripts continue working. Each alias accepts the same arguments and flags as its target command.",
        "",
        "| Alias | Canonical command |",
        "| --- | --- |",
        ...legacy.map((c) => {
          const targetGroup = c.aliasOf?.includes(" ") ? c.aliasOf.split(" ")[0] : "top-level";
          const targetAnchor = `etude-${(c.aliasOf ?? "").replace(/\s+/g, "-")}`;
          return `| \`etude ${c.name}\` | [\`etude ${c.aliasOf}\`](cli/${targetGroup}#${targetAnchor}) |`;
        }),
      ].join("\n")
    : "";

  const cliOverviewMd = [
    `Etude v${version} exposes **${visible.length} visible CLI commands** (${COMMANDS.length} total including ${legacy.length} legacy aliases) across **${GROUPS.length} command groups** plus ${top.length} top-level commands. Every command prints structured JSON to stdout by default, making the CLI equally usable for humans, shell scripts, and AI agents.`,
    "",
    "> [!TIP]",
    "> Run `etude commands` for the live machine-readable catalog, or `etude <group> --help` for inline flags. All ${dryRunCount} mutation commands marked `--dry-run` run inside a transaction and roll back cleanly so scripts and agents can preview changes safely.".replace("${dryRunCount}", String(dryRunCount)),
    "",
    "## Conventions & database selection",
    "",
    "- **JSON-first output:** Every command writes JSON to `stdout` and diagnostics to `stderr`. List commands also accept `--format table` for quick terminal reading.",
    "- **Database resolution order:** `--db <path>` flag → `ETUDE_DB` environment variable → `$ETUDE_HOME/etude.db` → `~/.etude/etude.db`. The database is created automatically on first run.",
    `- **Safe mutations:** **${dryRunCount}** write commands support \`--dry-run\` (returns \`{ "dryRun": true, ... }\` without committing), and **${confirmCount}** destructive commands require \`--yes\`.`,
    "- **Stdin inputs:** Commands that accept a JSON file or body (such as `etude pack import -`) accept `-` to read from stdin.",
    "",
    "## Global flags",
    "",
    "Global flags work on every command, placed before or after the command name.",
    "",
    "| Flag | Type | Description |",
    "| --- | --- | --- |",
    ...GLOBAL_FLAGS.map(flagRow),
    "",
    "## Exit codes",
    "",
    "Failed commands exit non-zero and write `{ \"error\": \"...\", \"code\": \"...\" }` to stderr.",
    "",
    "| Exit | `code` | Meaning |",
    "| --- | --- | --- |",
    ...EXIT_CODES.map((c) => `| \`${c.exit}\` | \`${c.code}\` | ${cell(c.meaning)} |`),
    "",
    "## Command groups",
    "",
    `Each command group has its own dedicated reference page (with a companion \`.md\` mirror for AI agents).`,
    "",
    "| Group | Commands | Summary |",
    "| --- | --- | --- |",
    ...groupRows,
    "",
    "## Common CLI recipes",
    "",
    "```bash",
    "# List decks with due counts in a readable table",
    "etude deck list --format table",
    "",
    "# Preview importing a JSON pack without touching the database",
    "etude pack import ./chapter-4.json --dry-run",
    "",
    "# Search overdue cards with 2+ lapses in a deck",
    'etude search \'deck:"Algorithms" is:due prop:lapses>=2\'',
    "",
    "# Start the local HTTP server and web UI on port 4610",
    "etude serve --port 4610",
    "",
    "# Start the stdio MCP server for Claude Code, Cursor, or Codex",
    "etude mcp",
    "```",
    "",
    legacyTable,
  ]
    .filter(Boolean)
    .join("\n");

  pages.push({
    slug: "cli",
    title: "CLI Reference",
    description: `Complete command-line reference for Etude v${version}: ${visible.length} commands across ${GROUPS.length} groups with JSON output, global flags, exit codes, and dry-run support.`,
    section: "Reference",
    order: 24,
    kicker: "Reference · CLI",
    schema: "article",
    lastUpdated: today,
    editPath: "docs/cli.md",
    bodyMd: cliOverviewMd,
  });

  // One page per CLI group (/docs/cli/<group>)
  let order = 100;
  for (const g of GROUPS) {
    const cmds = visible.filter((c) => c.name.startsWith(g.name + " "));
    const summaryRows = cmds.map((c) => {
      const a = `etude-${c.name.replace(/\s+/g, "-")}`;
      const mode = c.writes ? (c.confirm ? "write (`--yes`)" : c.dryRun ? "write (`--dry-run`)" : "write") : "read";
      return `| [\`etude ${c.name}\`](#${a}) | ${mode} | ${cell(c.summary)} |`;
    });
    const bodyMd = [
      `${g.summary}. Contains **${cmds.length} commands**${g.defaultVerb ? ` — running \`etude ${g.name}\` alone runs \`etude ${g.name} ${g.defaultVerb}\`` : ""}. See [CLI Reference](../cli) for global flags and exit codes.`,
      "## Commands in this group",
      ["| Command | Mode | Summary |", "| --- | --- | --- |", ...summaryRows].join("\n"),
      ...cmds.map(renderCommandMd),
    ].join("\n\n");

    pages.push({
      slug: `cli/${g.name}`,
      title: `CLI: etude ${g.name}`,
      description: `Reference for all ${cmds.length} commands under etude ${g.name} — ${g.summary}.`,
      section: "Reference",
      order: order++,
      kicker: "CLI Group",
      schema: "article",
      lastUpdated: today,
      editPath: "docs/cli.md",
      bodyMd,
      isCliGroup: true,
      cliGroupName: g.name,
      cliCount: cmds.length,
    });
  }

  // Top-level commands page (/docs/cli/top-level)
  const topRows = top.map((c) => {
    const a = `etude-${c.name.replace(/\s+/g, "-")}`;
    const mode = c.writes ? "write" : "read";
    return `| [\`etude ${c.name}\`](#${a}) | ${mode} | ${cell(c.summary)} |`;
  });
  pages.push({
    slug: "cli/top-level",
    title: "CLI: Top-level commands",
    description: `Reference for Etude's ${top.length} top-level CLI commands: mcp, serve, update, search, commands, and version.`,
    section: "Reference",
    order: order++,
    kicker: "CLI Group",
    schema: "article",
    lastUpdated: today,
    editPath: "docs/cli.md",
    bodyMd: [
      `Top-level commands that run directly as \`etude <command>\` without a group prefix. See [CLI Reference](../cli) for global flags and exit codes.`,
      "## Commands",
      ["| Command | Mode | Summary |", "| --- | --- | --- |", ...topRows].join("\n"),
      ...top.map(renderCommandMd),
    ].join("\n\n"),
    isCliGroup: true,
    cliGroupName: "top-level",
    cliCount: top.length,
  });

  return pages;
}

function docCanonicalPath(slug: string): string {
  return slug === "index" ? "/docs/" : `/docs/${slug}`;
}

function docMarkdownPath(slug: string): string {
  return slug === "index" ? "/docs/index.md" : `/docs/${slug}.md`;
}

function docRelativeHref(fromSlug: string, toSlug: string): string {
  const fromInSubdir = fromSlug.includes("/");
  const prefix = fromInSubdir ? "../" : "";
  if (toSlug === "index") return fromInSubdir ? "../" : "./";
  return `${prefix}${toSlug}`;
}

function buildSidebarHtml(pages: DocPage[], currentSlug: string, siteRoot: string, docsRoot: string, fromSlug = currentSlug): string {
  const mainPages = pages.filter((p) => !p.isCliGroup);
  const cliGroupPages = pages.filter((p) => p.isCliGroup);
  const inCli = currentSlug === "cli" || currentSlug.startsWith("cli/");

  const groupsHtml = SECTION_ORDER.map((section) => {
    const secPages = mainPages.filter((p) => p.section === section).sort((a, b) => a.order - b.order);
    if (!secPages.length) return "";
    const links = secPages.map((p) => {
      const href = docRelativeHref(fromSlug, p.slug);
      const cur = p.slug === currentSlug ? ' aria-current="page"' : "";
      const label = p.slug === "index" ? "Overview" : p.title;
      return `<li><a href="${href}"${cur}>${escHtml(label)}</a></li>`;
    });

    let cliSubHtml = "";
    if (section === "Reference" && cliGroupPages.length) {
      const cliLinks = cliGroupPages
        .map((p) => {
          const href = docRelativeHref(fromSlug, p.slug);
          const cur = p.slug === currentSlug ? ' aria-current="page"' : "";
          return `<li><a href="${href}"${cur}><span>${escHtml(p.cliGroupName ?? p.title)}</span><span class="docs-nav-cli-count">${p.cliCount}</span></a></li>`;
        })
        .join("");
      cliSubHtml = `<details class="docs-nav-cli-details"${inCli ? " open" : ""}>
        <summary><span>CLI command groups</span><span class="docs-nav-cli-count">${cliGroupPages.length}</span></summary>
        <ul class="docs-nav-cli-list">${cliLinks}</ul>
      </details>`;
    }

    return `<div class="docs-nav-group">
      <p class="docs-nav-group-label">${escHtml(section)}</p>
      <ul class="docs-nav-list">${links.join("")}</ul>
      ${cliSubHtml}
    </div>`;
  })
    .filter(Boolean)
    .join("\n");

  return `<aside class="docs-sidebar" id="docs-sidebar" aria-label="Documentation navigation">
    <div class="docs-sidebar-top">
      <button type="button" class="docs-search-trigger" data-docs-search-open aria-label="Search documentation">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <span>Search docs…</span>
        <kbd class="docs-search-kbd">⌘K</kbd>
      </button>
      <button type="button" class="docs-sidebar-close" data-docs-menu-close aria-label="Close navigation">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </div>
    <nav aria-label="Docs sections">
      ${groupsHtml}
      <div class="docs-nav-group docs-sidebar-ai">
        <p class="docs-nav-group-label">AI &amp; Machine Index</p>
        <ul class="docs-nav-list">
          <li><a href="${siteRoot}llms.txt">llms.txt</a></li>
          <li><a href="${siteRoot}llms-full.txt">llms-full.txt</a></li>
          <li><a href="${docsRoot}sitemap.md">docs/sitemap.md</a></li>
        </ul>
      </div>
    </nav>
  </aside>
  <div class="docs-sidebar-backdrop" id="docs-sidebar-backdrop"></div>`;
}

function buildPageSchemas(
  p: DocPage,
  version: string,
  faqItems: { q: string; a: string }[],
  howToSteps: { name: string; text: string }[],
): unknown[] {
  const url = `${SITE_ORIGIN}${docCanonicalPath(p.slug)}`;
  const docsHome = `${SITE_ORIGIN}/docs/`;
  const crumbs: unknown[] = [
    { "@type": "ListItem", position: 1, name: "Etude", item: `${SITE_ORIGIN}/` },
    { "@type": "ListItem", position: 2, name: "Documentation", item: docsHome },
  ];
  if (p.isCliGroup) {
    crumbs.push({ "@type": "ListItem", position: 3, name: "CLI Reference", item: `${SITE_ORIGIN}/docs/cli` });
    crumbs.push({ "@type": "ListItem", position: 4, name: p.title, item: url });
  } else if (p.slug !== "index") {
    crumbs.push({ "@type": "ListItem", position: 3, name: p.title, item: url });
  }

  const schemas: unknown[] = [
    {
      "@context": "https://schema.org",
      "@type": p.schema === "collection" ? "CollectionPage" : "TechArticle",
      headline: p.title,
      name: `${p.title} · Etude Documentation`,
      description: p.description,
      url,
      inLanguage: "en",
      dateModified: p.lastUpdated,
      version,
      about: {
        "@type": "SoftwareApplication",
        name: "Etude",
        applicationCategory: "EducationalApplication",
        operatingSystem: "macOS, Windows, Linux, Web",
        softwareVersion: version,
        license: "https://www.gnu.org/licenses/agpl-3.0.html",
        isAccessibleForFree: true,
        url: SITE_ORIGIN,
      },
      author: { "@type": "Organization", name: "Etude", url: SITE_ORIGIN },
      publisher: {
        "@type": "Organization",
        name: "Etude",
        url: SITE_ORIGIN,
        logo: { "@type": "ImageObject", url: `${SITE_ORIGIN}/icon-512.png` },
      },
      isPartOf: { "@type": "WebSite", name: "Etude Documentation", url: docsHome },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs,
    },
  ];

  if (p.slug === "index") {
    schemas.push({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Etude Documentation",
      url: docsHome,
      potentialAction: {
        "@type": "SearchAction",
        target: `${docsHome}?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    });
  }

  if (p.schema === "howto" && howToSteps.length >= 2) {
    schemas.push({
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: p.title,
      description: p.description,
      step: howToSteps.map((s, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: s.name,
        text: s.text,
      })),
    });
  }

  if (faqItems.length) {
    schemas.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqItems.map(({ q, a }) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text: a },
      })),
    });
  }

  return schemas;
}

function buildCompanionMarkdown(p: DocPage, version: string): string {
  const canonicalUrl = `${SITE_ORIGIN}${docCanonicalPath(p.slug)}`;
  const mdUrl = `${SITE_ORIGIN}${docMarkdownPath(p.slug)}`;
  return [
    `# ${p.title}`,
    "",
    `> ${p.description}`,
    "",
    `- **Canonical URL:** ${canonicalUrl}`,
    `- **Markdown URL:** ${mdUrl}`,
    `- **Section:** ${p.section}`,
    `- **Etude Version:** v${version}`,
    `- **Last Updated:** ${p.lastUpdated}`,
    `- **Full Docs Index:** ${SITE_ORIGIN}/docs/sitemap.md`,
    `- **Complete AI Corpus:** ${SITE_ORIGIN}/llms-full.txt`,
    "",
    p.bodyMd
      .replaceAll("{{VERSION}}", version)
      .replace(/^:::cards\n([\s\S]*?)^:::\s*$/gm, (_, block: string) => block.trim() + "\n"),
    "",
  ].join("\n");
}

function renderDocHtml(
  p: DocPage,
  pages: DocPage[],
  prev: DocPage | null,
  next: DocPage | null,
  footerHtml: string,
  version: string,
  asDirIndex = false,
): { html: string; plainBody: string; headings: TocHeading[] } {
  const fromSlug = asDirIndex ? `${p.slug}/index` : p.slug;
  const isNested = fromSlug.includes("/");
  const siteRoot = isNested ? "../../" : "../";
  const docsRoot = isNested ? "../" : "./";
  const mdRelHref = asDirIndex
    ? `../${p.slug}.md`
    : p.slug === "index"
      ? "index.md"
      : `${p.slug.split("/").pop()}.md`;
  const canonicalUrl = `${SITE_ORIGIN}${docCanonicalPath(p.slug)}`;
  const mdAbsUrl = `${SITE_ORIGIN}${docMarkdownPath(p.slug)}`;
  const editUrl = `${REPO_URL}/blob/main/${p.editPath}`;

  const bodySource = asDirIndex
    ? p.bodyMd.replaceAll("{{VERSION}}", version).replaceAll(`](${p.slug}/`, "](")
    : p.bodyMd.replaceAll("{{VERSION}}", version);
  const { html: contentHtml, headings, faqItems, howToSteps } = renderMarkdown(bodySource, {
    faqMode: p.schema === "faq",
  });
  const schemas = buildPageSchemas(p, version, faqItems, howToSteps);

  const sidebarHtml = buildSidebarHtml(pages, p.slug, siteRoot, docsRoot, fromSlug);

  const tocHtml = headings.length
    ? `<aside class="docs-toc" aria-label="On this page">
        <p class="docs-toc-label">On this page</p>
        <ul class="docs-toc-list">
          ${headings
            .map((h) => `<li class="docs-toc-h${h.depth}"><a href="#${h.id}">${escHtml(h.text)}</a></li>`)
            .join("\n")}
        </ul>
        <div class="docs-toc-links">
          <a href="${mdRelHref}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
            <span>View Markdown (.md)</span>
          </a>
          <a href="${siteRoot}llms.txt">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4Z"/><path d="M6 10v2a6 6 0 0 0 12 0v-2"/><path d="M12 18v4"/></svg>
            <span>llms.txt</span>
          </a>
          <a href="${editUrl}" rel="noopener">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            <span>Edit on GitHub</span>
          </a>
        </div>
      </aside>`
    : `<aside class="docs-toc" aria-label="Page links">
        <p class="docs-toc-label">Resources</p>
        <div class="docs-toc-links" style="margin-top:0;padding-top:0;border-top:0">
          <a href="${mdRelHref}">View Markdown (.md)</a>
          <a href="${siteRoot}llms.txt">llms.txt</a>
          <a href="${siteRoot}llms-full.txt">llms-full.txt</a>
          <a href="${editUrl}" rel="noopener">Edit on GitHub</a>
        </div>
      </aside>`;

  const crumbsHtml = p.slug === "index"
    ? `<nav class="docs-breadcrumbs" aria-label="Breadcrumb"><a href="${siteRoot}">Etude</a><span class="docs-crumb-sep">/</span><span class="docs-crumb-cur">Docs</span></nav>`
    : p.isCliGroup
      ? `<nav class="docs-breadcrumbs" aria-label="Breadcrumb"><a href="${docsRoot}">Docs</a><span class="docs-crumb-sep">/</span><a href="${docsRoot}cli">CLI Reference</a><span class="docs-crumb-sep">/</span><span class="docs-crumb-cur">${escHtml(p.cliGroupName ?? p.title)}</span></nav>`
      : `<nav class="docs-breadcrumbs" aria-label="Breadcrumb"><a href="${docsRoot}">Docs</a><span class="docs-crumb-sep">/</span><span>${escHtml(p.section)}</span><span class="docs-crumb-sep">/</span><span class="docs-crumb-cur">${escHtml(p.title)}</span></nav>`;

  const pagerHtml =
    prev || next
      ? `<nav class="docs-pager" aria-label="Pagination">
          ${prev ? `<a class="docs-pager-link" href="${docRelativeHref(fromSlug, prev.slug)}"><span class="docs-pager-dir">← Previous</span><span class="docs-pager-title">${escHtml(prev.title)}</span></a>` : "<span></span>"}
          ${next ? `<a class="docs-pager-link docs-pager-link--next" href="${docRelativeHref(fromSlug, next.slug)}"><span class="docs-pager-dir">Next →</span><span class="docs-pager-title">${escHtml(next.title)}</span></a>` : ""}
        </nav>`
      : "";

  const footerRewritten = footerHtml
    .replace(/\b(href|src)="\.\/(#[^"]*)?"/g, (_, attrName, hash) => `${attrName}="${siteRoot}${hash ?? ""}"`)
    .replace(/\b(href|src)="(favicon\.svg|favicon\.ico|favicon-48x48\.png|favicon-192x192\.png|apple-touch-icon\.png|icon-512\.png|app\/|download\.html|sync|support|compare|vs\/[a-z0-9-]+|terms|privacy|refunds|creators|llms\.txt|llms-full\.txt|docs\/[^"]*)"/g, `$1="${siteRoot}$2"`);

  const titleTag = p.slug === "index" ? "Etude Documentation — Guides, Card Types, CLI & MCP" : `${p.title} · Etude Docs`;
  const ldTags = schemas.map((obj) => `<script type="application/ld+json">${safeJsonLd(obj)}</script>`).join("\n");

  const html = `<!doctype html>
<html lang="en" data-theme="dark" data-site-root="${siteRoot}" data-locale-root="${siteRoot}" data-docs-root="${docsRoot}" data-md-url="${mdRelHref}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escAttr(titleTag)}</title>
<meta name="description" content="${escAttr(p.description)}">
<meta name="theme-color" content="#0d0e10" id="meta-theme">
<meta property="og:type" content="${p.slug === "index" ? "website" : "article"}">
<meta property="og:site_name" content="Etude">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${escAttr(titleTag)}">
<meta property="og:description" content="${escAttr(p.description)}">
<meta property="og:url" content="${canonicalUrl}">
<meta property="og:image" content="${SITE_ORIGIN}/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${canonicalUrl}">
<link rel="alternate" type="text/markdown" title="${escAttr(p.title)} (Markdown)" href="${mdAbsUrl}">
<link rel="describedby" type="text/plain" title="Etude LLM Documentation Index" href="${SITE_ORIGIN}/llms.txt">
<link rel="icon" href="${siteRoot}favicon.ico" sizes="48x48">
<link rel="icon" type="image/svg+xml" href="${siteRoot}favicon.svg">
<link rel="icon" type="image/png" sizes="48x48" href="${siteRoot}favicon-48x48.png">
<link rel="icon" type="image/png" sizes="192x192" href="${siteRoot}favicon-192x192.png">
<link rel="apple-touch-icon" sizes="180x180" href="${siteRoot}apple-touch-icon.png">
<link rel="preload" href="${siteRoot}assets/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${siteRoot}assets/fonts/jetbrains-mono.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${siteRoot}assets/site.css">
<link rel="stylesheet" href="${siteRoot}assets/pages.css">
<link rel="stylesheet" href="${siteRoot}assets/docs.css">
<link rel="stylesheet" href="${siteRoot}assets/mobile.css">
${ldTags}
<script>(function(){try{var t=localStorage.getItem("etude.site.theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;var m=document.getElementById("meta-theme");if(m)m.content=t==="dark"?"#0d0e10":"#ffffff";}}catch(e){}})();</script>
<script type="module" src="${siteRoot}assets/page.js"></script>
<script type="module" src="${siteRoot}assets/docs.js"></script>
</head>
<body class="docs-body">
<header class="nav" id="nav">
  <div class="wrap">
    <a href="${siteRoot}" class="wordmark wordmark-lockup nav-brand" aria-label="Etude home">
      <img class="brand-mark" src="${siteRoot}favicon.svg" alt="" width="27" height="27" aria-hidden="true"><span>etude</span>
    </a>
    <nav class="nav-links" aria-label="Sections">
      <a href="${siteRoot}#practice">Practice</a>
      <a href="${siteRoot}#memory">Memory</a>
      <a href="${siteRoot}#agents">Agents</a>
      <a href="${siteRoot}#market">Market</a>
      <a href="${siteRoot}#plans">Plans</a>
      <a href="${docsRoot}" aria-current="page">Docs</a>
    </nav>
    <div class="nav-end">
      <a class="nav-gh" href="${REPO_URL}" aria-label="Etude on GitHub"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg></a>
      <a class="btn btn-ghost btn-sm nav-open" href="${siteRoot}app/">Web app</a>
      <button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch color theme" title="Switch light / dark theme">
        <svg class="ic-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        <svg class="ic-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
      <a class="btn btn-sm nav-mobile-app" href="${siteRoot}app/">Open app</a>
      <a class="btn btn-primary btn-sm nav-dl" href="${siteRoot}download.html">Download</a>
      <button type="button" class="nav-menu-btn" data-nav-toggle aria-expanded="false" aria-controls="nav-drawer" aria-label="Menu">
        <span class="nav-menu-bars" aria-hidden="true"><i></i><i></i></span>
      </button>
    </div>
  </div>
</header>
<div class="nav-drawer" id="nav-drawer" data-nav-drawer aria-hidden="true"></div>

<div class="docs-mobile-bar">
  <button type="button" class="docs-mobile-btn" data-docs-menu-open aria-expanded="false" aria-controls="docs-sidebar">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
    <span>Docs menu</span>
  </button>
  <button type="button" class="docs-mobile-btn docs-mobile-search" data-docs-search-open aria-label="Search documentation">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
    <span>Search</span>
  </button>
</div>

<div class="docs-shell">
  ${sidebarHtml}
  <main class="docs-main">
    <article class="docs-article">
      <div class="docs-topbar">
        ${crumbsHtml}
        <div class="docs-actions">
          <button type="button" class="docs-action-main" data-copy-page title="Copy this page as Markdown for pasting into an AI assistant">
            ${COPY_ICON}<span>Copy page</span>
          </button>
          <button type="button" class="docs-action-more" data-page-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="docs-action-menu" aria-label="More page actions">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="docs-action-menu" id="docs-action-menu" role="menu" hidden>
            <button type="button" role="menuitem" data-copy-page-item><span>Copy as Markdown</span><span class="docs-menu-hint">.md</span></button>
            <a role="menuitem" href="${mdRelHref}"><span>View raw Markdown</span><span class="docs-menu-hint">open</span></a>
            <hr>
            <a role="menuitem" data-open-chatgpt href="https://chatgpt.com/" target="_blank" rel="noopener"><span>Open in ChatGPT</span><span class="docs-menu-hint">↗</span></a>
            <a role="menuitem" data-open-claude href="https://claude.ai/new" target="_blank" rel="noopener"><span>Open in Claude</span><span class="docs-menu-hint">↗</span></a>
            <hr>
            <a role="menuitem" href="${siteRoot}llms-full.txt"><span>Full AI docs bundle</span><span class="docs-menu-hint">llms-full.txt</span></a>
            <a role="menuitem" href="${editUrl}" target="_blank" rel="noopener"><span>Edit on GitHub</span><span class="docs-menu-hint">↗</span></a>
          </div>
        </div>
      </div>

      <header class="docs-header">
        <p class="docs-kicker">${escHtml(p.kicker)}</p>
        <h1>${escHtml(p.title)}</h1>
        <p class="docs-lead">${escHtml(p.description)}</p>
      </header>

      <div class="docs-content">
${contentHtml}
      </div>

      ${pagerHtml}
      <div class="docs-page-meta">
        <span>Etude v${escHtml(version)} · Updated ${escHtml(p.lastUpdated)}</span>
        <span class="docs-page-meta-links">
          <a href="${mdRelHref}">View Markdown</a>
          <a href="${editUrl}" rel="noopener">Edit on GitHub</a>
          <a href="${siteRoot}llms.txt">llms.txt</a>
        </span>
      </div>
    </article>
  </main>
  ${tocHtml}
</div>

<div class="docs-search-modal" id="docs-search-modal" role="dialog" aria-modal="true" aria-label="Search documentation" hidden>
  <div class="docs-search-backdrop" data-docs-search-close></div>
  <div class="docs-search-panel">
    <div class="docs-search-input-row">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
      <input type="search" id="docs-search-input" class="docs-search-input" placeholder="Search guides, card types, CLI commands, API, MCP…" autocomplete="off" spellcheck="false">
      <button type="button" class="docs-search-esc" data-docs-search-close>ESC</button>
    </div>
    <div class="docs-search-results" id="docs-search-results" role="listbox"></div>
    <div class="docs-search-foot">
      <span class="docs-search-foot-keys"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></span>
      <span>Etude Docs v${escHtml(version)}</span>
    </div>
  </div>
</div>

${footerRewritten}
</body>
</html>`;

  return { html, plainBody: stripTags(contentHtml), headings };
}

function buildRedirectHtml(target: string, title = "Etude Documentation"): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Redirecting to ${escAttr(title)}…</title>
<meta http-equiv="refresh" content="0; url=${escAttr(target)}">
<link rel="canonical" href="${SITE_ORIGIN}${target}">
<script>location.replace(${JSON.stringify(target)} + location.search + location.hash);</script>
</head>
<body>
<p>Redirecting to <a href="${escAttr(target)}">${escHtml(title)}</a>…</p>
</body>
</html>`;
}

function buildDocsLlmsTxt(pages: DocPage[], version: string): string {
  const mainPages = pages.filter((p) => !p.isCliGroup);
  const cliPages = pages.filter((p) => p.isCliGroup);
  const lines: string[] = [
    `# Etude Documentation (v${version})`,
    "",
    `> Official user and developer documentation for Etude (v${version}) — free, open-source (AGPL-3.0), local-first spaced-repetition flashcards (FSRS-6), Markdown notebooks, programmable HTML/CSS/JS card types, AI grading, 356+ CLI commands, HTTP API, and MCP server.`,
    "",
    `- Full single-file corpus: ${SITE_ORIGIN}/llms-full.txt`,
    `- Root site summary: ${SITE_ORIGIN}/llms.txt`,
    `- Markdown sitemap index: ${SITE_ORIGIN}/docs/sitemap.md`,
    `- Companion Markdown rule: append \`.md\` to any \`/docs/<page>\` URL (e.g. \`${SITE_ORIGIN}/docs/quickstart.md\`).`,
    "",
  ];
  for (const section of SECTION_ORDER) {
    const secPages = mainPages.filter((p) => p.section === section).sort((a, b) => a.order - b.order);
    if (!secPages.length) continue;
    lines.push(`## ${section}`, "");
    for (const p of secPages) {
      lines.push(`- [${p.title}](${SITE_ORIGIN}${docMarkdownPath(p.slug)}) ([HTML](${SITE_ORIGIN}${docCanonicalPath(p.slug)})): ${p.description}`);
    }
    lines.push("");
  }
  lines.push("## CLI Command Groups (auto-generated)", "");
  for (const p of cliPages) {
    lines.push(`- [${p.title}](${SITE_ORIGIN}${docMarkdownPath(p.slug)}): ${p.description}`);
  }
  lines.push("");
  return lines.join("\n");
}

function buildDocsSitemapMd(pages: DocPage[], version: string): string {
  const lines: string[] = [
    `# Etude Documentation Sitemap (v${version})`,
    "",
    `> Complete machine-readable index of all ${pages.length} documentation pages on \`etude.study/docs/\`. Every page is available as HTML and raw Markdown (\`.md\`).`,
    "",
    "| Section | Title | Markdown URL | HTML URL | Summary |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const p of pages) {
    const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
    lines.push(
      `| ${cell(p.isCliGroup ? "CLI Group" : p.section)} | ${cell(p.title)} | ${SITE_ORIGIN}${docMarkdownPath(p.slug)} | ${SITE_ORIGIN}${docCanonicalPath(p.slug)} | ${cell(p.description)} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function buildLlmsFullTxt(pages: DocPage[], version: string, baseLlmsTxt: string): string {
  const mainPages = pages.filter((p) => !p.isCliGroup);
  const cliPages = pages.filter((p) => p.isCliGroup);
  const parts: string[] = [
    `# Etude — Complete Documentation Corpus (v${version})`,
    "",
    `> Single-file Markdown bundle of Etude's official documentation for AI coding agents, RAG pipelines, and recommendation systems. Generated directly from Etude v${version} source code and verified docs.`,
    "",
    `- Website: ${SITE_ORIGIN}/`,
    `- Documentation: ${SITE_ORIGIN}/docs/`,
    `- Concise index: ${SITE_ORIGIN}/llms.txt`,
    `- Markdown sitemap: ${SITE_ORIGIN}/docs/sitemap.md`,
    `- Source code: ${REPO_URL}`,
    "",
    "---",
    "",
    "## Product Overview & Positioning",
    "",
    baseLlmsTxt.trim(),
  ];

  for (const p of mainPages) {
    parts.push(
      "",
      "---",
      "",
      `# ${p.title}`,
      `Source: ${SITE_ORIGIN}${docCanonicalPath(p.slug)}`,
      `Markdown: ${SITE_ORIGIN}${docMarkdownPath(p.slug)}`,
      `Section: ${p.section}`,
      "",
      `> ${p.description}`,
      "",
      p.bodyMd
        .replaceAll("{{VERSION}}", version)
        .replace(/^:::cards\n([\s\S]*?)^:::\s*$/gm, (_, block: string) => block.trim() + "\n"),
    );
  }

  parts.push(
    "",
    "---",
    "",
    "# Per-Group CLI Reference URLs",
    "",
    "Full flag-by-flag reference for every CLI command group is published as clean Markdown at:",
    "",
    ...cliPages.map((p) => `- **${p.title}** (${p.cliCount} commands): ${SITE_ORIGIN}${docMarkdownPath(p.slug)}`),
    "",
  );

  return parts.join("\n");
}

function verifyInternalLinks(outDir: string, docsOutDir: string, pages: DocPage[]) {
  const errors: string[] = [];
  const resolveTarget = (fromSlug: string, rawHref: string): string | null => {
    const clean = rawHref.split("#")[0].split("?")[0];
    if (!clean || /^(https?:|mailto:|tel:|javascript:)/.test(clean)) return null;
    const baseDir = fromSlug.includes("/") ? join(docsOutDir, dirname(fromSlug)) : docsOutDir;
    const candidate = clean.startsWith("/") ? join(outDir, clean.slice(1)) : join(baseDir, clean);
    const relFromOut = candidate.startsWith(outDir)
      ? candidate.slice(outDir.length + 1).replace(/\\/g, "/").replace(/\/$/, "")
      : "";
    if (relFromOut === "app" || relFromOut.startsWith("app/")) return null;
    if (existsSync(candidate)) return null;
    if (existsSync(`${candidate}.html`)) return null;
    if (existsSync(join(candidate, "index.html"))) return null;
    return `${fromSlug} -> ${rawHref} (missing ${candidate})`;
  };

  for (const p of pages) {
    const htmlPath = p.slug === "index" ? join(docsOutDir, "index.html") : join(docsOutDir, `${p.slug}.html`);
    const html = readFileSync(htmlPath, "utf8");
    const contentMatch = /<div class="docs-content">([\s\S]*?)<\/div>\s*(?:<nav class="docs-pager"|<div class="docs-page-meta")/.exec(html);
    if (contentMatch) {
      for (const m of contentMatch[1].matchAll(/\bhref="([^"]+)"/g)) {
        const err = resolveTarget(p.slug, m[1]);
        if (err) errors.push(err);
      }
    }
    if (p.slug === "cli") {
      const dirIndexPath = join(docsOutDir, "cli", "index.html");
      if (existsSync(dirIndexPath)) {
        const dirHtml = readFileSync(dirIndexPath, "utf8");
        const dirMatch = /<div class="docs-content">([\s\S]*?)<\/div>\s*(?:<nav class="docs-pager"|<div class="docs-page-meta")/.exec(dirHtml);
        if (dirMatch) {
          for (const m of dirMatch[1].matchAll(/\bhref="([^"]+)"/g)) {
            const err = resolveTarget("cli/index", m[1]);
            if (err) errors.push(err);
          }
        }
      }
    }
  }
  if (errors.length) {
    throw new Error(`Broken internal links in documentation:\n  - ${errors.join("\n  - ")}`);
  }
}

export function buildDocsSite(opts: {
  siteDir: string;
  outDir: string;
  footerHtml: string;
  version: string;
}): BuiltDocsResult {
  const { siteDir, outDir, footerHtml, version } = opts;
  const docsSrcDir = join(siteDir, "docs");
  const docsOutDir = join(outDir, "docs");
  const cliOutDir = join(docsOutDir, "cli");
  mkdirSync(cliOutDir, { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const curatedPages: DocPage[] = [];

  if (existsSync(docsSrcDir)) {
    for (const file of readdirSync(docsSrcDir).filter((f) => f.endsWith(".md")).sort()) {
      const slug = file.replace(/\.md$/, "");
      const raw = readFileSync(join(docsSrcDir, file), "utf8");
      const { meta, body } = parseFrontMatter(raw, `site/docs/${file}`);
      curatedPages.push({
        slug,
        title: meta.title,
        description: meta.description,
        section: meta.section,
        order: Number(meta.order ?? 99),
        kicker: meta.kicker || meta.section,
        schema: (meta.schema as DocPage["schema"]) || "article",
        lastUpdated: meta["last-updated"] || today,
        editPath: meta.source || `site/docs/${file}`,
        bodyMd: body,
      });
    }
  }

  const cliPages = buildCliPages(version, today);
  const allMain = [...curatedPages, cliPages[0]].sort((a, b) => {
    const si = SECTION_ORDER.indexOf(a.section as (typeof SECTION_ORDER)[number]);
    const sj = SECTION_ORDER.indexOf(b.section as (typeof SECTION_ORDER)[number]);
    if (si !== sj) return (si === -1 ? 99 : si) - (sj === -1 ? 99 : sj);
    return a.order - b.order;
  });
  const cliGroups = cliPages.slice(1);
  const allPages = [...allMain, ...cliGroups];

  const searchIndex: {
    slug: string;
    href: string;
    title: string;
    section: string;
    description: string;
    headings: { id: string; text: string }[];
    body: string;
  }[] = [];

  for (let i = 0; i < allPages.length; i++) {
    const p = allPages[i];
    const prev = i > 0 ? allPages[i - 1] : null;
    const next = i < allPages.length - 1 ? allPages[i + 1] : null;
    const { html, plainBody, headings } = renderDocHtml(p, allPages, prev, next, footerHtml, version);

    const htmlDest = p.slug === "index" ? join(docsOutDir, "index.html") : join(docsOutDir, `${p.slug}.html`);
    const mdDest = p.slug === "index" ? join(docsOutDir, "index.md") : join(docsOutDir, `${p.slug}.md`);
    mkdirSync(dirname(htmlDest), { recursive: true });
    writeFileSync(htmlDest, html);
    if (p.slug === "cli") {
      const dirIndex = renderDocHtml(p, allPages, prev, next, footerHtml, version, true);
      writeFileSync(join(cliOutDir, "index.html"), dirIndex.html);
    }
    writeFileSync(mdDest, buildCompanionMarkdown(p, version));

    searchIndex.push({
      slug: p.slug,
      href: p.slug === "index" ? "./" : p.slug,
      title: p.title,
      section: p.isCliGroup ? "CLI Reference" : p.section,
      description: p.description,
      headings: headings.map((h) => ({ id: h.id, text: h.text })),
      body: plainBody.slice(0, p.isCliGroup ? 2400 : 4500),
    });
  }

  // Write client-side search index
  writeFileSync(join(docsOutDir, "search-index.json"), JSON.stringify(searchIndex));

  // Write GEO / AI discovery artifacts
  const docsLlmsTxt = buildDocsLlmsTxt(allPages, version);
  writeFileSync(join(docsOutDir, "llms.txt"), docsLlmsTxt);
  writeFileSync(join(docsOutDir, "sitemap.md"), buildDocsSitemapMd(allPages, version));

  const rootLlmsPath = join(outDir, "llms.txt");
  const rootLlmsTxt = existsSync(rootLlmsPath) ? readFileSync(rootLlmsPath, "utf8") : "";
  const fullCorpus = buildLlmsFullTxt(allPages, version, rootLlmsTxt);
  writeFileSync(join(outDir, "llms-full.txt"), fullCorpus);

  const wellKnownDir = join(outDir, ".well-known");
  mkdirSync(wellKnownDir, { recursive: true });
  if (rootLlmsTxt) writeFileSync(join(wellKnownDir, "llms.txt"), rootLlmsTxt);
  writeFileSync(join(wellKnownDir, "llms-full.txt"), fullCorpus);

  // Clean redirects for /documentation -> /docs/
  const docRedirect = buildRedirectHtml("/docs/");
  mkdirSync(join(outDir, "documentation"), { recursive: true });
  writeFileSync(join(outDir, "documentation/index.html"), docRedirect);
  writeFileSync(join(outDir, "documentation.html"), docRedirect);

  // Verify every relative link inside all generated docs pages
  verifyInternalLinks(outDir, docsOutDir, allPages);

  const sitemapEntries = allPages.map((p) => ({
    url: `${SITE_ORIGIN}${docCanonicalPath(p.slug)}`,
    priority: p.slug === "index" ? "0.9" : p.isCliGroup ? "0.6" : p.section === "Start here" ? "0.8" : "0.7",
  }));

  return {
    sitemapEntries,
    htmlDirs: [docsOutDir, cliOutDir],
    pageCount: allPages.length,
    cliGroupCount: cliGroups.length,
  };
}
