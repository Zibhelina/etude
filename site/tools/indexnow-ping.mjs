// Notify IndexNow (Bing, ChatGPT Search, Yandex, Seznam, Naver) after etude.study deploys.
// Usage:
//   node site/tools/indexnow-ping.mjs            # live ping against etude.study
//   node site/tools/indexnow-ping.mjs --dry-run  # validate payload against site/dist/sitemap.xml without POSTing
import { readFileSync } from "node:fs";
import { join } from "node:path";

const HOST = "etude.study";
const ORIGIN = `https://${HOST}`;
const KEY = "bca79e336a01f2314294565c72815c2a";
const KEY_LOCATION = `${ORIGIN}/${KEY}.txt`;
const ENDPOINT = "https://api.indexnow.org/indexnow";

const dryRun = process.argv.includes("--dry-run");
const srcKeyPath = join(import.meta.dirname, `../src/${KEY}.txt`);
const localKey = readFileSync(srcKeyPath, "utf8").trim();
if (localKey !== KEY) {
  throw new Error(`IndexNow key file ${srcKeyPath} does not match expected key`);
}

function extractPageUrls(sitemapXml) {
  const urls = new Set();
  for (const match of sitemapXml.matchAll(/<url\b[^>]*>[\s\S]*?<loc>\s*([^<\s]+)\s*<\/loc>[\s\S]*?<\/url>/g)) {
    const href = match[1].trim();
    if (href.startsWith(`${ORIGIN}/`)) urls.add(href);
  }
  urls.add(`${ORIGIN}/llms.txt`);
  urls.add(`${ORIGIN}/screenshots.json`);
  return [...urls];
}

async function fetchText(url, timeoutMs = 15_000) {
  const res = await fetch(url, {
    headers: { "user-agent": "etude-indexnow/1.0 (+https://etude.study)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

if (dryRun) {
  const distSitemap = readFileSync(join(import.meta.dirname, "../dist/sitemap.xml"), "utf8");
  const urlList = extractPageUrls(distSitemap);
  if (urlList.length < 50) throw new Error(`Expected >= 50 URLs in sitemap, got ${urlList.length}`);
  console.log(JSON.stringify({ dryRun: true, host: HOST, keyLocation: KEY_LOCATION, urlCount: urlList.length, sample: urlList.slice(0, 5) }, null, 2));
  process.exit(0);
}

// Wait briefly for GitHub Pages edge propagation of the public verification key file.
let keyVerified = false;
for (let attempt = 1; attempt <= 6; attempt++) {
  try {
    const res = await fetchText(KEY_LOCATION, 10_000);
    if (res.ok && res.text.trim() === KEY) {
      keyVerified = true;
      break;
    }
    console.log(`Waiting for ${KEY_LOCATION} (attempt ${attempt}/6, status=${res.status})...`);
  } catch (err) {
    console.log(`Waiting for ${KEY_LOCATION} (attempt ${attempt}/6, err=${err.message})...`);
  }
  await new Promise((r) => setTimeout(r, 5_000));
}
if (!keyVerified) {
  throw new Error(`IndexNow key file not reachable at ${KEY_LOCATION}`);
}

const sitemapRes = await fetchText(`${ORIGIN}/sitemap.xml`, 15_000);
if (!sitemapRes.ok) {
  throw new Error(`Failed to fetch ${ORIGIN}/sitemap.xml (HTTP ${sitemapRes.status})`);
}
const urlList = extractPageUrls(sitemapRes.text);
if (!urlList.length) {
  throw new Error("No URLs extracted from live sitemap.xml");
}

const payload = {
  host: HOST,
  key: KEY,
  keyLocation: KEY_LOCATION,
  urlList,
};

const postRes = await fetch(ENDPOINT, {
  method: "POST",
  headers: {
    "content-type": "application/json; charset=utf-8",
    "user-agent": "etude-indexnow/1.0 (+https://etude.study)",
  },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(15_000),
});

const body = await postRes.text();
console.log(`IndexNow POST ${ENDPOINT} -> HTTP ${postRes.status} (${urlList.length} URLs)${body ? `: ${body.slice(0, 200)}` : ""}`);
if (postRes.status !== 200 && postRes.status !== 202) {
  throw new Error(`IndexNow rejected submission with HTTP ${postRes.status}`);
}
