// A canvas: an Excalidraw whiteboard (shapes, arrows, hand drawing, text, pictures), used as a note of its own
// and embedded in pages with /canvas. Excalidraw is big, so it loads only when a canvas opens. The drawing is
// kept as Excalidraw's own scene; pictures go into the collection's media and the scene only names them.
import { saveBlobFile } from "@/lib/local-url";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { api, type CanvasScene } from "@/lib/api";
import { pendingPictures, type BoardPictures } from "@/lib/local-save";
import { onSceneSaved } from "@/lib/note-saver";
import { etudeFetch } from "@/lib/transport";
import { withBase } from "@/lib/router";
import { useScheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { t, useI18n } from "@/lib/i18n";

// Excalidraw's fonts are served by Etude (web/public/excalidraw/fonts), never from a CDN.
if (typeof window !== "undefined") {
  const board = window as Window & { EXCALIDRAW_ASSET_PATH?: string; EXCALIDRAW_IS_MOBILE?: (w: number, h: number) => boolean };
  board.EXCALIDRAW_ASSET_PATH = new URL(withBase("/excalidraw/"), location.href).href;
  // With a mouse the board keeps its desktop toolbars until it's really narrow (a split pane is often under 730 px);
  // on a touch screen Excalidraw's own rule stands.
  const fine = matchMedia("(pointer: fine)");
  board.EXCALIDRAW_IS_MOBILE = (w: number, h: number) => (fine.matches ? w < 380 || h < 300 : w < 730 || (h < 500 && w < 1000));
}

type Lib = typeof import("@excalidraw/excalidraw");
let lib: Promise<Lib> | null = null;
/** The Excalidraw module, loaded once (its stylesheet with it). */
export function loadExcalidraw(): Promise<Lib> {
  return (lib ??= Promise.all([import("@excalidraw/excalidraw"), import("@excalidraw/excalidraw/index.css")])
    .then(([m]) => m)
    .catch((err) => {
      lib = null;
      throw err;
    }));
}

// Loaded by hand, not React.lazy: inside an editor block (a Tiptap node view portal) a lazy boundary could stay
// on its fallback for good when the page re-rendered while the chunk arrived.
type BoardType = typeof import("./canvas-excalidraw").default;
let boardMod: Promise<BoardType> | null = null;
const loadBoard = () =>
  (boardMod ??= import("./canvas-excalidraw")
    .then((m) => m.default)
    .catch((err) => {
      boardMod = null;
      throw err;
    }));

/** A media file as a data: URL (what Excalidraw wants for pictures). */
async function dataUrlOf(media: string): Promise<string | null> {
  try {
    const r = await etudeFetch(`/media/${media}`);
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => res(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** The scene with its pictures read back from the media, ready for Excalidraw. */
export async function sceneForBoard(s: CanvasScene) {
  const files: Record<string, { id: string; mimeType: string; dataURL: string; created: number }> = {};
  await Promise.all(
    Object.entries(s.files ?? {}).map(async ([id, f]) => {
      const dataURL = await dataUrlOf(f.media);
      if (dataURL) files[id] = { id, mimeType: f.mimeType, dataURL, created: f.created ?? Date.now() };
    }),
  );
  for (const [id, f] of Object.entries(pendingPictures.get(s) ?? {})) {
    if (f?.dataURL) files[id] = { id, mimeType: f.mimeType, dataURL: f.dataURL, created: f.created ?? Date.now() };
  }
  return { elements: s.elements, appState: s.appState ?? {}, files };
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/avif": "avif", "image/bmp": "bmp" };

/** Stores a picture Excalidraw holds as a data: URL in the media; returns its media file. */
async function storePicture(id: string, mimeType: string, dataURL: string): Promise<string> {
  const blob = await (await fetch(dataURL)).blob();
  const m = await api.uploadMedia(new File([blob], `${id.slice(0, 24)}.${EXT[mimeType] ?? "png"}`, { type: mimeType }));
  return m.file;
}

export interface BoardChange {
  elements: readonly Record<string, unknown>[];
  appState: CanvasScene["appState"] & Record<string, unknown>;
  files: BoardPictures;
}

// Only the latest snapshot can complete an upload, including after reopening a canvas.
const uploading = new Map<string, symbol>();

/**
 * Turns Excalidraw's changes into scenes to save: skips changes that only move the view or the selection, puts
 * new pictures in the media first, and keeps the media names of pictures it already knows.
 */
export function useSceneSaver(initial: CanvasScene | null, save: (s: CanvasScene) => void, id?: string, onPrepare?: CanvasBoardProps["onPrepare"]) {
  const known = useRef<Record<string, { mimeType: string; media: string; created?: number }>>({ ...(initial?.files ?? {}) });
  // Bytes the server can't give back yet: an upload alone isn't enough, a saved drawing has to name the picture.
  const [unsaved] = useState(() => new Map(Object.entries((initial && pendingPictures.get(initial)) ?? {})));
  const [initialEls] = useState(() => elementsHash(initial?.elements ?? []));
  const last = useRef<string>("");
  const saveRef = useRef(save);
  saveRef.current = save;
  const pending = useRef<Promise<void>>(Promise.resolve());
  return useCallback((c: BoardChange) => {
    // This runs on every pan and selection, so nothing is copied until the drawing really changed.
    const drawn = elementsHash(c.elements);
    const used = new Set<string>();
    let absent = "";
    for (const e of c.elements) {
      if (e.isDeleted || e.type !== "image" || !e.fileId) continue;
      const file = String(e.fileId);
      if (used.has(file)) continue;
      used.add(file);
      if (!known.current[file] && !c.files[file]?.dataURL) absent += file + " ";
    }
    const appState = { viewBackgroundColor: c.appState.viewBackgroundColor, gridSize: c.appState.gridSize ?? null, gridModeEnabled: !!c.appState.gridModeEnabled };
    const key = [drawn, appState.viewBackgroundColor, appState.gridSize, appState.gridModeEnabled, [...used].join(" "), absent].join("|");
    if (key === last.current) return;
    const first = !last.current;
    last.current = key;
    // Excalidraw fires onChange once on mount after normalizing the initial scene; don't overwrite newer edits with it.
    if (first && drawn === initialEls) return;
    const commit = saveRef.current;
    const snapshot = JSON.parse(JSON.stringify(c.elements.filter((e) => !e.isDeleted)));
    const unknown = [...used].filter((file) => !known.current[file]);
    const scene = (): CanvasScene => {
      const files: CanvasScene["files"] = {};
      for (const file of used) if (known.current[file]) files[file] = known.current[file];
      const out: CanvasScene = { type: "excalidraw", version: 2, elements: snapshot, appState, files };
      const kept = [...used].flatMap((file) => {
        const picture = unsaved.get(file);
        return picture ? [[file, picture] as const] : [];
      });
      if (kept.length) {
        pendingPictures.set(out, Object.fromEntries(kept));
        onSceneSaved(out, () => { for (const file of Object.keys(files)) unsaved.delete(file); });
      }
      return out;
    };
    if (id) uploading.delete(id);
    if (!unknown.length) return commit(scene());
    // Excalidraw can replace its file map before a detached retry runs.
    const pictures = [...used].map((file) => [file, { ...(c.files[file]?.dataURL ? c.files[file] : unsaved.get(file) ?? c.files[file]), id: file }] as const);
    if (onPrepare) for (const [file, picture] of pictures) if (!known.current[file] && picture.dataURL) unsaved.set(file, picture);
    const prepare = async () => {
      for (const [file, f] of pictures) {
        if (known.current[file]) continue;
        if (!f?.dataURL) {
          if (onPrepare) throw new Error(t("notes.editor.canvas.keepPictureError", { error: file }));
          continue;
        }
        try {
          known.current[file] = { mimeType: f.mimeType, media: await storePicture(file, f.mimeType, f.dataURL), created: f.created };
        } catch (e) {
          if (onPrepare) throw e;
          toast.error(t("notes.editor.canvas.keepPictureError", { error: (e as Error).message }));
        }
      }
      return scene();
    };
    // Register the draft before the first media read, even when the pane is about to close.
    if (onPrepare) {
      return onPrepare(prepare, scene());
    }
    const ticket = Symbol();
    if (id) uploading.set(id, ticket);
    pending.current = pending.current.then(async () => {
      if (id && uploading.get(id) !== ticket) return;
      const ready = await prepare();
      if (id && uploading.get(id) !== ticket) return;
      if (id) uploading.delete(id);
      // Standalone consumers can still keep unrelated shapes without dangling image references.
      ready.elements = ready.elements.filter((el) => el.type !== "image" || !el.fileId || ready.files[String(el.fileId)]);
      commit(ready);
    });
  }, [id, onPrepare, unsaved, initialEls]);
}

/** Which shapes are drawn, in what order and at which version, as one number (53 bits, so an edit can't hide). */
function elementsHash(elements: readonly Record<string, unknown>[]) {
  let a = 5381;
  let b = 52711;
  const mix = (value: number) => {
    a = Math.imul(a ^ value, 0x01000193);
    a ^= a >>> 15;
    b = Math.imul(b ^ value, 0x5bd1e995);
    b ^= b >>> 13;
  };
  for (const e of elements) {
    if (e.isDeleted) continue;
    const id = String(e.id);
    for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    mix((e.version as number | undefined) ?? -1);
    mix((e.versionNonce as number | undefined) ?? -1);
  }
  return (a >>> 0) * 0x200000 + (b >>> 11);
}

export interface CanvasBoardProps {
  scene: CanvasScene;
  onChange(s: CanvasScene): void;
  onPrepare(prepare: () => Promise<CanvasScene>, draft: CanvasScene): void;
  /** File name for image exports. */
  name?: string;
  className?: string;
  /** Inside a page: a quieter toolbar and no main menu. */
  embedded?: boolean;
  /** Called with Excalidraw's API once it's up (exports, fit to content). */
  onApi?(api: ExcalidrawImperativeAPI): void;
  /** Shared with you as view only: Excalidraw's view mode (pan and zoom, no drawing). */
  readOnly?: boolean;
  /** In a shared folder: the note id, for others' pointers. */
  presenceNote?: string;
  /** Session key for restoring pan and zoom across tab switches. */
  stateKey?: string;
  canvasId?: string;
}

/** The board, with a quiet placeholder while Excalidraw loads. */
export function CanvasBoard(props: CanvasBoardProps) {
  const { t } = useI18n();
  const scheme = useScheme();
  const [data, setData] = useState<Awaited<ReturnType<typeof sceneForBoard>> | null>(null);
  const [Board, setBoard] = useState<BoardType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const fail = () => { if (live) setFailed(true); };
    void loadExcalidraw().catch(() => {});
    loadBoard().then((B) => live && setBoard(() => B), fail);
    sceneForBoard(props.scene).then((d) => live && setData(d), fail);
    return () => void (live = false);
    // The scene is only read once: after that Excalidraw owns it and reports changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saver = useSceneSaver(props.scene, props.onChange, props.canvasId ?? props.stateKey, props.onPrepare);
  if (failed) return (
    <div role="alert" className="note-canvas-loading gap-3">
      {t("shell.errorBoundary.title")}
      <button type="button" className="underline" onClick={() => location.reload()}>{t("shell.errorBoundary.reload")}</button>
    </div>
  );
  const loading = (w: string) => <div className="note-canvas-loading" data-wait={w}>{t("notes.editor.canvas.loading")}</div>;
  return (
    <div className={cn("note-canvas-board", props.embedded && "is-embedded", props.className)} data-canvas-board="">
      {data && Board ? <Board initial={data} theme={scheme} name={props.name} embedded={!!props.embedded} readOnly={!!props.readOnly} onChange={props.readOnly ? () => {} : saver} onApi={props.onApi} presenceNote={props.presenceNote} stateKey={props.stateKey} /> : loading(Board ? "scene" : "chunk")}
    </div>
  );
}

/** True when a key or pointer event happened inside a canvas (so app shortcuts leave it alone). */
export const inCanvas = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.(".note-canvas-board, .excalidraw");

/** Downloads the drawing as PNG or SVG (pictures included), on the theme's background. */
export async function exportBoard(xapi: ExcalidrawImperativeAPI, format: "png" | "svg", name: string, dark: boolean) {
  const m = await loadExcalidraw();
  const elements = xapi.getSceneElements();
  if (!elements.length) return void toast(t("notes.editor.canvas.emptyExport"));
  const appState = { ...xapi.getAppState(), exportBackground: true, exportWithDarkMode: dark };
  const files = xapi.getFiles();
  const blob = format === "png" ? await m.exportToBlob({ elements, appState, files, mimeType: "image/png", exportPadding: 24 }) : new Blob([new XMLSerializer().serializeToString(await m.exportToSvg({ elements, appState, files, exportPadding: 24 }))], { type: "image/svg+xml" });
  const filename = `${(name.trim() || t("notes.editor.canvas.defaultName")).replace(/[\\/:*?"<>|]+/g, " ").trim()}.${format}`;
  await saveBlobFile(blob, filename).catch((e: Error) => toast.error(t("media.download.saveFailed", { error: e.message })));
}

