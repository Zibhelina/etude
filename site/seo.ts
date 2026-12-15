import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURED_SCREENSHOTS } from "./gallery.ts";

export const origin = "https://etude.study";
const repo = "https://github.com/Zibhelina/etude";
const root = join(import.meta.dirname, "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
export const languages = readdirSync(join(root, "i18n/locales")).filter(f => /^[^.]+\.json$/.test(f)).map(f => f.slice(0, -5)).sort();
function git(...args: string[]) {
  try { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}
const tags = git("tag", "-l", "v*").split("\n").filter(t => /^v\d+\.\d+\.\d+$/.test(t));
export const releases = tags.includes(`v${version}`) ? `${tags.length} numbered release tags (excluding archive copies and the Python edition).` : "";
export function modified(...paths: string[]) {
  return git("log", "-1", "--format=%cs", "--", ...paths) || statSync(join(root, paths[0])).mtime.toISOString().slice(0, 10);
}
const appDate = modified("src", "web/src", "package.json", "types", "runtime", "i18n/locales");
const ref = (id: string) => ({ "@id": id });
const org = ref(`${origin}/#organization`), site = ref(`${origin}/#website`);
const app = ref(`${origin}/#software`), code = ref(`${origin}/#sourcecode`);
const license = "https://www.gnu.org/licenses/agpl-3.0.html";
const entities = [
  { ...org, "@type": "Organization", name: "Etude", url: origin + "/", email: "hello@etude.study",
    logo: { "@type": "ImageObject", url: `${origin}/icon-512.png`, width: 512, height: 512 },
    sameAs: [
      repo,
      "https://www.youtube.com/@etudeapp",
      "https://discord.gg/zJzT8MQVc",
      "https://x.com/etudestudy",
      "https://www.instagram.com/etude.app/",
      "https://bsky.app/profile/etudeapp.bsky.social",
      "https://www.reddit.com/r/etudeapp/",
      "https://www.wikidata.org/wiki/Q142410076",
      "https://alternativeto.net/software/etude/about/",
    ] },
  { ...site, "@type": "WebSite", name: "Etude", url: origin + "/", publisher: org, inLanguage: ["en", "pt-BR"],
    potentialAction: { "@type": "SearchAction", target: `${origin}/docs/?q={search_term_string}`, "query-input": "required name=search_term_string" } },
  { ...app, "@type": "SoftwareApplication", name: "Etude", url: origin + "/", publisher: org, applicationCategory: "EducationalApplication",
    operatingSystem: "macOS, Windows, Linux, Web", license, softwareVersion: version, dateModified: appDate,
    releaseNotes: `${repo}/releases/tag/v${version}`, softwareHelp: { "@type": "WebPage", url: `${origin}/docs/` },
    downloadUrl: `${origin}/download.html`, installUrl: `${origin}/app/`, isAccessibleForFree: true, availableLanguage: languages,
    description: "Free, open-source, intuitive flashcards and local notes. Gamified interactive practice, built-in AI guide, 9 video tutorials, and offline FSRS-6 with no account or coding required.",
    featureList: ["As simple or as deep as you want: opt out of any tool you don't use (hide sidebar screens, keep AI off) for a pure modern traditional flashcard app, or scale into notes, calendar & integrations anytime",
      "Intuitive day-one workflow: create and review cards in 60 seconds with zero setup, no coding, and FSRS-6 active by default",
      "Gamified interactive practice: activity rings, streaks, engraved deck skins, and playable HTML/CSS/JS cards & study mini-games",
      "Optional built-in AI assistant (Ask Etude) inside the app to guide, organize decks/notes, explain features, and grade open answers",
      "Comprehensive human + AI-readable documentation: 9 narrated bilingual video tutorials, searchable docs, llms.txt, and Markdown mirrors",
      "100% open source (AGPL-3.0) and customizable: rearrangeable sidebar, 9 themes, live CSS, Interface Studio UI plugins (Safe Mode), and 18 languages",
      "FSRS-6 spaced repetition with built-in exam deadlines, Easy Days, and pluggable schedulers",
      "Notion-style Notebook with databases (Notion .zip import), interactive note graph, local Markdown folders, Excalidraw canvases, Kanban, Calendar, and PDFs",
      "Growing community of learners with active Discord direct-to-team support, expanding Market decks & courses, and YouTube + website video tutorials",
      "Open-source data security (AGPL-3.0): auditable code, local-first SQLite & Markdown, always self-hostable on localhost with full control over where data lives",
      "Import Anki .apkg and .colpkg files with review history, plus optional end-to-end encrypted Sync or free self-hosting"],
    screenshot: FEATURED_SCREENSHOTS.map((s) => ({
      "@type": "ImageObject",
      url: `${origin}/${s.file}`,
      contentUrl: `${origin}/${s.file}`,
      name: s.title.en,
      caption: s.alt.en,
      width: s.width,
      height: s.height,
      encodingFormat: "image/webp",
    })),
    offers: [{ "@type": "Offer", name: "Free forever", price: 0, priceCurrency: "USD", url: `${origin}/download.html` },
      ...[["Basic", 5], ["Plus", 10], ["Max", 20]].map(([plan, price]) => ({ "@type": "Offer", name: `Optional Etude Sync ${plan} (monthly)`,
        price, priceCurrency: "USD", url: `${origin}/sync`, priceSpecification: { "@type": "UnitPriceSpecification", price, priceCurrency: "USD", billingDuration: "P1M", unitCode: "MON" } }))] },
  { ...code, "@type": "SoftwareSourceCode", name: "Etude", license, codeRepository: repo, programmingLanguage: "TypeScript", targetProduct: app, publisher: org },
];

type SitemapImage = { url: string; title: string; caption: string; width?: number; height?: number };
type Page = {
  path: string; title: string; description: string; date: string; markdown?: string; translated?: boolean;
  parents?: [string, string][]; kind?: string; faq?: { q: string; a: string }[]; steps?: { name: string; text: string }[];
  images?: SitemapImage[];
  video?: { name: string; description: string; embedUrl: string; contentUrl: string; thumbnailUrl: string; duration: string; uploadDate: string };
};
const sitemap = new Map<string, string>();
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function head(p: Page) {
  const url = origin + p.path, pt = p.path.startsWith("/pt-BR/"), en = origin + p.path.replace(/^\/pt-BR\//, "/");
  const alternates = [["en", en], ...(p.translated ? [["pt-BR", en.replace(origin, origin + "/pt-BR")]] : []), ["x-default", en]];
  const links = alternates.map(([lang, href]) => `<link rel="alternate" hreflang="${lang}" href="${href}">`);
  const imageXml = (p.images ?? [])
    .map((img) => `    <image:image>\n      <image:loc>${escape(img.url)}</image:loc>\n      <image:title>${escape(img.title)}</image:title>\n      <image:caption>${escape(img.caption)}</image:caption>\n    </image:image>`)
    .join("\n");
  sitemap.set(url, `  <url>\n    <loc>${url}</loc>\n    <lastmod>${p.date}</lastmod>\n${links.map(l => l.replace("<link", "    <xhtml:link").replace(">", "/>" )).join("\n")}${imageXml ? `\n${imageXml}` : ""}\n  </url>`);
  const home = pt ? "/pt-BR/" : "/";
  const crumbs = [["Etude", home], ...p.parents ?? []];
  if (p.path !== home) crumbs.push([p.title, p.path]);
  const page = ref(url + "#webpage"), trail = ref(url + "#breadcrumbs");
  const shared = { name: p.title, description: p.description, inLanguage: pt ? "pt-BR" : "en", about: app, publisher: org, dateModified: p.date };
  const parts = [];
  if (p.kind === "TechArticle") parts.push({ ...ref(url + "#article"), "@type": p.kind, ...shared, headline: p.title, author: org, version, mainEntityOfPage: page });
  if (p.kind === "ImageGallery" && p.images?.length) {
    parts.push({
      ...ref(url + "#gallery"),
      "@type": "ImageGallery",
      ...shared,
      isPartOf: page,
      associatedMedia: p.images.map((img, i) => ({
        "@type": "ImageObject",
        "@id": `${url}#image-${i + 1}`,
        url: img.url,
        contentUrl: img.url,
        name: img.title,
        caption: img.caption,
        ...(img.width ? { width: img.width } : {}),
        ...(img.height ? { height: img.height } : {}),
        encodingFormat: "image/webp",
      })),
    });
  }
  if (p.faq?.length) parts.push({ ...ref(url + "#faq"), "@type": "FAQPage", isPartOf: page,
    mainEntity: p.faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  if (p.steps?.length) parts.push({ ...ref(url + "#instructions"), "@type": "HowTo", ...shared, isPartOf: page,
    step: p.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, ...s })) });
  if (p.video) parts.push({ ...ref(url + "#tour"), "@type": "VideoObject", ...p.video, publisher: org, about: app, isPartOf: page });
  const graph = [...entities, { ...page, "@type": p.kind && p.kind !== "TechArticle" && p.kind !== "ImageGallery" ? p.kind : "WebPage", ...shared, url, isPartOf: site,
    breadcrumb: trail, hasPart: parts.map(part => ref(part["@id"])) },
    { ...trail, "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, path], i) => ({ "@type": "ListItem", name, position: i + 1, item: origin + path })) }, ...parts];
  const image = `${origin}/assets/og.png`, alt = pt ? "Etude e Oru, o tsuru de origami" : "Etude and Oru, the origami crane";
  const fields = {
    "og:type": p.kind === "TechArticle" ? "article" : "website", "og:site_name": "Etude", "og:url": url, "og:locale": pt ? "pt_BR" : "en_US",
    ...(p.translated ? { "og:locale:alternate": pt ? "en_US" : "pt_BR" } : {}),
    "og:title": p.title, "og:description": p.description, "og:image": image, "og:image:width": "1200", "og:image:height": "630", "og:image:alt": alt,
    "twitter:card": "summary_large_image", "twitter:title": p.title, "twitter:description": p.description, "twitter:image": image, "twitter:image:alt": alt,
  };
  return [`<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`,
    `<link rel="canonical" href="${url}">`, ...links, `<link rel="describedby" type="text/plain" href="${origin}/llms.txt">`,
    ...(p.markdown ? [`<link rel="alternate" type="text/markdown" href="${origin}${p.markdown}">`] : []),
    ...Object.entries(fields).map(([key, value]) => `<meta ${key.startsWith("og:") ? "property" : "name"}="${key}" content="${escape(value)}">`),
    `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll("<", "\\u003c")}</script>`].join("\n");
}

export function writeSitemap(out: string) {
  writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${[...sitemap.values()].join("\n")}\n</urlset>\n`);
}
