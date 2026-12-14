// Run after npm run site. Audit the artifact, not the list of inputs used to build it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const dist = join(import.meta.dirname, '../dist');
const origin = 'https://etude.study';
const files = new Set(readdirSync(dist, { recursive: true }).filter(f => statSync(join(dist, f)).isFile()));
const read = f => readFileSync(join(dist, f), 'utf8');
const problems = new Set();
function check(ok, message) { if (!ok) problems.add(message); }
function resolve(href, source) {
  const url = new URL(href, origin);
  const path = decodeURIComponent(url.pathname).slice(1);
  const match = [path, path + '.html', path + 'index.html'].find(f => files.has(f));
  check(url.origin === origin && match, `${source}: broken URL ${href}`);
  return match;
}
const titles = new Map(), pages = new Map(), mirrors = new Set();
const fields = ['type', 'title', 'description', 'url', 'locale', 'site_name', 'image', 'image:width', 'image:height', 'image:alt'];
const twitter = ['card', 'title', 'description', 'image', 'image:alt'];
const tokens = /\{\{(?:VERSION|DESCRIPTION|TITLE|SLUG|BODY|FOOTER|NAV_\w+|RELEASES|LANGUAGES|COMMANDS|CLI_TOTAL)\}\}/;
const aliases = new Set(['docs/cli/index.html', 'for/index.html', 'pt-BR/for/index.html']);
function audit(file) {
  const html = read(file);
  const dom = new JSDOM(html, { url: origin + '/' + file });
  const doc = dom.window.document;
  const expect = (ok, what) => check(ok, `${file}: ${what}`);
  function field(selector, key = 'content') {
    const nodes = doc.querySelectorAll(selector);
    const value = nodes[0]?.getAttribute(key)?.trim();
    expect(nodes.length === 1 && value, `missing or duplicate ${selector}`);
    return value || '';
  }
  const robots = field('meta[name="robots"]');
  const redirect = doc.querySelector('meta[http-equiv="refresh" i]');
  if (file === '404.html' || redirect) {
    expect(/\bnoindex\b/.test(robots), 'expected noindex');
    if (redirect) resolve(redirect.content.split(/url=/i)[1], file);
    dom.window.close();
    return;
  }
  const url = field('link[rel="canonical"]', 'href');
  const target = resolve(url, file);
  const alias = aliases.has(file);
  expect(url.startsWith(origin + '/') && (alias ? target === file.replace('/index.html', '.html') : target === file), 'wrong canonical');
  expect(!tokens.test(html), 'unresolved placeholder');
  expect(doc.title.trim() && doc.querySelectorAll('title:not(svg title)').length === 1, 'title');
  expect(!titles.has(doc.title) || titles.get(doc.title) === url, `duplicate title: ${doc.title}`);
  titles.set(doc.title, url);
  expect(doc.querySelectorAll('h1').length === 1, 'expected one H1');
  field('meta[name="description"]');
  expect(robots === 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1', 'robots');
  expect(field('link[rel="describedby"]', 'href') === origin + '/llms.txt', 'llms.txt');
  for (const k of fields) field(`meta[property="og:${k}"]`);
  for (const k of twitter) field(`meta[name="twitter:${k}"]`);
  expect(field('meta[property="og:url"]') === url, 'og:url');
  for (const key of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) resolve(field(key), file);
  const alts = {};
  for (const a of doc.querySelectorAll('link[rel="alternate"][hreflang]')) {
    expect(!alts[a.hreflang], 'duplicate hreflang');
    resolve(a.href, file);
    alts[a.hreflang] = a.href;
  }
  expect(alts.en && alts.en === alts['x-default'] && alts[doc.documentElement.lang] === url, 'language cluster');
  if (alts['pt-BR']) field('meta[property="og:locale:alternate"]');
  if (!alias) pages.set(url, alts);
  const md = doc.querySelectorAll('link[type="text/markdown"][rel="alternate"]');
  if (alts['pt-BR'] || file.startsWith('docs/')) expect(md.length === 1, 'missing Markdown mirror');
  for (const link of md) {
    const f = resolve(link.href, file);
    expect(f?.endsWith('.md') && read(f).trim(), 'invalid Markdown');
    mirrors.add(link.href);
  }
  const blocks = doc.querySelectorAll('script[type="application/ld+json"]');
  expect(blocks.length, 'missing structured data');
  for (const block of blocks) {
    const graph = JSON.parse(block.textContent)['@graph'];
    expect(graph?.length && graph.every(n => n['@type']?.trim() && n['@id']), 'untyped graph node');
    expect(!/\{\{[^{}]*\}\}/.test(block.textContent), 'unresolved JSON-LD');
    expect(!/https:\/\/etude\.study\/\.\.\//.test(block.textContent), 'unnormalized URL in JSON-LD');
    expect(graph?.some(n => n['@id'] === url + '#webpage'), 'missing page entity');
    for (const v of graph?.filter(n => n['@type'] === 'VideoObject') ?? []) {
      expect(/^\d{4}-\d{2}-\d{2}/.test(v.uploadDate || ''), 'VideoObject missing uploadDate');
      if (v.contentUrl) resolve(v.contentUrl, file);
    }
  }
  expect(!html.includes('«redacted'), 'redaction artifact in HTML');
  expect(!doc.querySelector('pre p, pre div'), 'unclosed <pre> swallowing block elements');
  for (const image of doc.images) expect(image.hasAttribute('alt') && image.width && image.height, 'image dimensions or alt');
  for (const a of doc.querySelectorAll('a[href]')) if (a.origin === origin) resolve(a.href, file);
  dom.window.close();
}
for (const file of files) {
  if (/\.(?:html|txt|md|js|json|svg|css|xml|mjs|map)$/i.test(file)) {
    check(!/(?:(?<!\/api)\/(?:home|Users)\/(?!you\/)[\w.-]+\/|[A-Z]:\\Users\\[^\\]+\\|\b\w+\.ts\.net\b|\b[A-Z]{4}[- ]\d{3}[- ]D\d{3}\b)/.test(read(file)), `${file}: private path or identifier`);
  }
  if (file.endsWith('.html') && !file.startsWith('frames/')) {
    try { audit(file); } catch (err) { problems.add(`${file}: ${err.message}`); }
  }
}
const same = (a, b) => b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
for (const [url, alts] of pages) for (const href of Object.values(alts)) check(same(alts, pages.get(href)), `${url}: asymmetric ${href}`);
const xml = new JSDOM(read('sitemap.xml'), { contentType: 'application/xml' }).window.document;
const listed = new Set();
for (const entry of xml.getElementsByTagName('url')) {
  const url = entry.querySelector('loc')?.textContent;
  const date = entry.querySelector('lastmod')?.textContent;
  resolve(url, 'sitemap.xml');
  check(!listed.has(url) && pages.has(url), `duplicate or noncanonical sitemap entry ${url}`);
  listed.add(url);
  check(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date), `${url}: invalid lastmod`);
  const links = [...entry.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')];
  check(same(Object.fromEntries(links.map(l => [l.getAttribute('hreflang'), l.getAttribute('href')])), pages.get(url)), `${url}: sitemap languages`);
  for (const imgLoc of entry.getElementsByTagNameNS('http://www.google.com/schemas/sitemap-image/1.1', 'loc')) {
    resolve(imgLoc.textContent, 'sitemap.xml image');
  }
}
const manifest = JSON.parse(read('screenshots.json'));
check(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 15, 'screenshots.json missing screenshots');
const indexNowKey = 'bca79e336a01f2314294565c72815c2a';
check(files.has(`${indexNowKey}.txt`) && read(`${indexNowKey}.txt`).trim() === indexNowKey, 'missing or invalid IndexNow verification key file');
for (const shot of manifest.screenshots ?? []) resolve(shot.url, 'screenshots.json');
for (const url of pages.keys()) check(listed.has(url), `${url}: missing from sitemap`);
for (const file of ['robots.txt','llms.txt','llms-full.txt','.well-known/llms.txt','.well-known/llms-full.txt','docs/llms.txt','docs/sitemap.md']) {
  const text = read(file);
  check(text.trim() && !tokens.test(text), `${file}: empty or unresolved`);
  if (file.startsWith('.well-known/')) check(text === read(file.slice(12)), `${file}: stale copy`);
  for (const [href] of text.matchAll(/https:\/\/etude\.study\/[^\s<>"`\])|]*/g)) resolve(href.replace(/[.,;:]+$/, ''), file);
}
const precache = read('app/sw.js').match(/const PRECACHE = (\[.*\]);/);
check(precache, 'missing web app precache list');
if (precache) for (const url of JSON.parse(precache[1])) resolve(url, 'app/sw.js');
const index = read('llms.txt');
for (const mirror of mirrors) check(index.includes(`(${mirror})`), `missing from llms.txt: ${mirror}`);
if (problems.size) { console.error([...problems].join('\n')); process.exitCode = 1; }
else console.log(`SEO OK: ${pages.size} canonical pages, ${listed.size} sitemap entries, ${mirrors.size} Markdown mirrors`);
