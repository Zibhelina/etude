// The Etude web app with no server: the core runs in a worker in this tab, and the app's own
// requests (/api, /frame) go to it instead of the network. See web/src/lib/transport.ts.
// The same build runs in the Android and iOS apps (capacitor.config.ts); native-shell.ts adds the
// back button, status bar, keyboard and deep links there.
import { registerPlugin } from "@capacitor/core";
import { saveAndroidDocument, type AndroidDocuments } from "./android-documents.ts";
import { showStorageCover, startCore } from "./client.ts";
import { native, startNativeShell } from "./native-shell.ts";
import { storageProblem } from "./storage-check.ts";
import { attachSwUpdate, WEB_UPDATE_EVENT, type WebUpdateHandle } from "./sw-update.ts";

// A link to one of the app's screens on a static host lands on its 404 page, which saves the path
// and reloads the app at its root (site/src/404.html). Put the path back before the app reads it.
try {
  const route = sessionStorage.getItem("etude.route");
  const base = String(import.meta.env.VITE_APP_BASE ?? "");
  if (route) {
    sessionStorage.removeItem("etude.route");
    if (base && route.startsWith(base + "/")) history.replaceState(null, "", route);
  }
} catch {}

// A card inside a note belongs to the tab that already owns the collection. Only
// same-origin frames have a frameElement. Standalone embeds still start their own core.
const webBase = String(import.meta.env.VITE_APP_BASE ?? "");
declare global {
  // Set here for web/src, which reads them without importing the core.
  var __etudeTransport: typeof fetch | undefined;
  var __etudeLocal: boolean | undefined;
  var __etudeSaveFile: ((blob: Blob, name: string) => Promise<unknown>) | undefined;
  var __etudeCore: ReturnType<typeof startCore> | undefined;
  var __etudeWebUpdate: WebUpdateHandle | undefined;
  var Capacitor: { isPluginAvailable?(name: string): boolean; getPlatform?(): string } | undefined;
}

const noteTransport = location.pathname === webBase + "/embed"
  && new URLSearchParams(location.search).get("host") === "note"
  && window.frameElement?.matches("iframe.note-cards-frame")
  ? (window.parent as Window & { __etudeTransport?: typeof fetch }).__etudeTransport
  : undefined;

// A window with no storage for the collection (a Firefox private window, site data blocked) gets an
// explanation instead of an app whose every screen fails.
const problem = noteTransport ? null : await storageProblem();
if (problem) showStorageCover(problem);
else if (noteTransport) {
  globalThis.__etudeTransport = noteTransport;
  globalThis.__etudeLocal = true;
}
else {
  // In the phone apps the worker gets native HTTP, the Keychain and the sign-in sheet (ChatGPT plan).
  const hasAuthPlugin = native && !!globalThis.Capacitor?.isPluginAvailable?.("EtudeAuth");
  const capPlatform = globalThis.Capacitor?.getPlatform?.();
  const platform = native && (capPlatform === "ios" || capPlatform === "android") ? capPlatform : "web";
  if (platform === "android") {
    const documents = registerPlugin<AndroidDocuments>("EtudeDocuments");
    globalThis.__etudeSaveFile = (blob: Blob, name: string) => saveAndroidDocument(documents, blob, name);
  }
  const core = startCore({ platform, ...(hasAuthPlugin ? { native: (await import("./native-chatgpt.ts")).nativeChatGptHandler() } : {}) });
  globalThis.__etudeTransport = (input: RequestInfo | URL, init?: RequestInit) => core.fetch(input, init);
  globalThis.__etudeLocal = true;
  globalThis.__etudeCore = core; // for tests and debugging
  // Ask the browser not to clear the collection when it runs low on space.
  navigator.storage?.persist?.().catch(() => {});
}

if (!problem) {
  // @ts-expect-error: JSX is checked separately by web/tsconfig.json.
  await import("../../web/src/main.tsx");
  if (!noteTransport) void startNativeShell().catch((e) => console.warn("native shell:", e));
}

// The web edition (etude.study/app/) keeps itself on the device so it opens offline (sw.js).
if (webBase && !native && !noteTransport && "serviceWorker" in navigator) {
  // The first translation import runs before the worker controls this page.
  // Pass the resolved app language, which may differ from the browser language.
  const worker = new URL(`${webBase}/sw.js`, location.origin);
  worker.searchParams.set("lang", document.documentElement.lang);
  navigator.serviceWorker
    .register(worker, { scope: `${webBase}/`, updateViaCache: "none" })
    .then((reg) => {
      const { handle } = attachSwUpdate(reg, {
        sw: navigator.serviceWorker,
        doc: document,
        dispatch: (h) => {
          globalThis.__etudeWebUpdate = h;
          window.dispatchEvent(new CustomEvent(WEB_UPDATE_EVENT, { detail: h }));
        },
      });
      globalThis.__etudeWebUpdate = handle;
    })
    .catch((e) => console.warn("service worker:", e));
}
