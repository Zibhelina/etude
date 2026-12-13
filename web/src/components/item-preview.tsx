// The live preview in the item inspector: the card as the learner sees it, on a sheet of paper that flips
// to its answer. While the item has unsaved edits it previews the draft, so the card follows the fields.
import { useEffect, useMemo, useRef, useState } from "react";
import { Dices } from "lucide-react";
import { Button } from "@/components/ui/button";
import { occlusionFaces } from "@/components/occlusion-editor";
import { CardFrame, type CardResult } from "@/components/card-frame";
import { builtinTypeName } from "@/components/type-editor/starter";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { api, type CardType, type ItemDetail } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { etudeFetch } from "@/lib/transport";

const frameUrl = (type: CardType) => `/frame/${encodeURIComponent(type.id)}?v=${encodeURIComponent(type.updated ?? "")}`;

// Use the same origin for the document and its CSP, even behind a dev proxy.
// Passing HTML rather than a saved-type src also disables preference writes.
async function previewDocument(type: CardType) {
  if (!type.updated) return (await api.frameHtml(type)).html;
  const response = await etudeFetch(frameUrl(type));
  return response.ok ? response.text() : null;
}

type Data = { view: Record<string, unknown>; key: Record<string, unknown>; seed: number };

function previewResult(data: Data): CardResult {
  return { grade: { score: null, verdict: "ungraded", suggested: null, grader: { kind: "preview" } }, key: data.key, answer: null, preview: true };
}

function draftFaces(type: CardType, fields: Record<string, unknown>) {
  if (type.id === "occlusion" && type.facesWhen && Array.isArray(fields.boxes)) {
    const boxes = fields.boxes.filter((b) => b && typeof b === "object" && (b.group || b.id));
    const faces = occlusionFaces(boxes).map(({ face }) => face).filter(Boolean);
    if (faces.length) return faces;
  }
  return type.faces?.length ? type.faces : ["main"];
}

/** The creator has no saved item. Keep the answer outside the frame until reveal,
 * including during edits, face changes and late replies from earlier drafts. */
export function DraftPreview({ type, fields }: { type: CardType; fields: Record<string, unknown> }) {
  const { t, fmtNumber } = useI18n();
  const faces = draftFaces(type, fields);
  const [selected, setSelected] = useState("");
  const face = faces.includes(selected) ? selected : faces[0];
  const live = JSON.stringify(fields);
  const request = useMemo(() => ({ type, face, live }), [type, face, live]);
  const [response, setResponse] = useState<{ request: typeof request; data: Data | null }>();
  const [revealed, setRevealed] = useState<Data>();
  const [frame, setFrame] = useState<{ type: CardType; html: string | null }>();
  const [failed, setFailed] = useState<Data>();
  const empty = !Object.values(fields).some((v) => typeof v === "string" ? v.trim() : Array.isArray(v) ? v.length : v != null);

  // The document is independent of the fields and can be reused across edits.
  useEffect(() => {
    let active = true;
    previewDocument(type).then((html) => {
      if (active) setFrame({ type, html });
    }).catch(() => { if (active) setFrame({ type, html: null }); });
    return () => { active = false; };
  }, [type]);

  useEffect(() => {
    if (empty) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const draft = JSON.parse(request.live);
        const result = await api.previewType(request.type, draft, { seed: 1, face: request.face });
        if (!active) return;
        // Never copy errors or raw private fields to the frame. A custom prepare
        // can accidentally spread all fields into view. Keep prepared projections
        // (e.g. boxes without labels), not the private originals.
        const view = result.view;
        if (view) {
          for (const spec of request.type.fields) {
            if (!spec.private || !Object.hasOwn(view, spec.name)) continue;
            const value = draft[spec.name] ?? spec.default;
            if (value == null || (Array.isArray(value) && !value.length)) continue;
            if (JSON.stringify(view[spec.name]) === JSON.stringify(value)) delete view[spec.name];
          }
        }
        const data = view ? { view, key: result.key ?? {}, seed: result.seed ?? 1 } : null;
        setResponse({ request, data });
      } catch {
        if (active) setResponse({ request, data: null });
      }
    }, 280);
    return () => { active = false; clearTimeout(timer); };
  }, [request, empty]);

  const data = response?.request === request ? response.data : undefined;
  const html = frame?.type === type ? frame.html : undefined;
  const error = html === null || data === null || (data && failed === data);
  const flipped = !!data && revealed === data;
  return (
    <section className="browse-paper flex min-w-0 flex-col gap-4 p-5" aria-label={t("editor.typeEditor.preview")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="stats-kicker text-muted-foreground">{t("editor.typeEditor.preview")}</span>
        {faces.length > 1 && (
          <select className="min-h-11 max-w-full rounded-lg bg-muted px-2 text-sm tabular-nums" aria-label={t("editor.typeEditor.preview")}
            value={faces.indexOf(face)} onChange={(e) => setSelected(faces[Number(e.target.value)])}>
            {faces.map((_, i) => <option key={i} value={i}>{t("pasteGrid.face", { n: fmtNumber(i + 1), total: fmtNumber(faces.length) })}</option>)}
          </select>
        )}
      </div>
      <div className="grid min-h-32 min-w-0 items-center" aria-busy={!empty && !error && (!data || !html)}>
        {empty || error ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {empty ? t("pasteGrid.emptyPreview") : data === null ? t("pasteGrid.incompletePreview") : t("editor.preview.failed")}
          </p>
        ) : data && html ? (
          <CardFrame
            key={flipped ? "result" : "front"} frameKey={flipped ? "result" : "front"}
            html={html} view={data.view} mode={flipped ? "result" : "preview"}
            result={flipped ? previewResult(data) : null} autoFocus={false}
            onError={() => setFailed(data)}
          />
        ) : null}
      </div>
      <Button type="button" variant="outline" className="min-h-11 self-center" disabled={!data || !html || !!error}
        onClick={() => setRevealed(flipped ? undefined : data ?? undefined)}>
        {flipped ? t("pasteGrid.showFront") : t("study.showAnswer")}
      </Button>
    </section>
  );
}

export function ItemPreview({ item, type, fields, dirty, flipped, onFlip }: {
  item: ItemDetail;
  type: CardType;
  fields: Record<string, unknown>;
  dirty: boolean;
  flipped: boolean;
  onFlip(): void;
}) {
  const { t } = useI18n();
  const faces = type.facesWhen ? item.cards.map((c) => c.face) : type.faces;
  const [face, setFace] = useState(faces?.[0] ?? "main");
  const [seed, setSeed] = useState(1);
  const [data, setData] = useState<(Data & { revision: number }) | null>(null);
  const [error, setError] = useState(false);
  // What the frame shows lags `flipped` by half a turn: the sheet turns edge-on, swaps sides, turns back.
  const [shown, setShown] = useState(flipped);
  const [turning, setTurning] = useState(false);
  const live = JSON.stringify(dirty ? fields : null);
  const [debounced, setDebounced] = useState(live);

  useEffect(() => {
    if (faces?.length && !faces.includes(face)) setFace(faces[0]);
  }, [faces?.join()]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(live), live === "null" ? 0 : 320);
    return () => clearTimeout(t);
  }, [live]);

  useEffect(() => {
    let on = true;
    const draft = JSON.parse(debounced) as Record<string, unknown> | null;
    const req = draft
      ? api.previewType(type, draft, { seed, face }).then((r) => {
          if (!r.view) throw new Error(t("editor.preview.failed"));
          return { view: r.view, key: r.key ?? {}, seed: r.seed ?? seed };
        })
      : api.previewItem(item.id, seed, face);
    req.then((d) => {
      if (!on) return;
      // The frame reads its view on mount. Change its key together with the
      // completed preview, including when sync refreshes a clean editor.
      setData((previous) => ({ ...d, revision: (previous?.revision ?? 0) + 1 }));
      setError(false);
    }).catch(() => on && setError(true));
    return () => { on = false; };
  }, [item, seed, face, debounced, type.updated]);

  // The card doesn't focus itself here (it remounts on every edit), but its own script still can. In Browse that
  // would swallow the list's keys, so focus only stays in the card when you clicked into it.
  const box = useRef<HTMLDivElement>(null);
  const hover = useRef(false);
  const tabbed = useRef(0);
  useEffect(() => {
    const onBlur = () => setTimeout(() => {
      const f = document.activeElement;
      if (f instanceof HTMLIFrameElement && box.current?.contains(f) && !hover.current && Date.now() - tabbed.current > 1000) f.blur();
    }, 0);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Tab") tabbed.current = Date.now(); };
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("blur", onBlur); window.removeEventListener("keydown", onKey); };
  }, []);

  useEffect(() => {
    if (flipped === shown) return setTurning(false);
    if (prefersReducedMotion()) return setShown(flipped);
    setTurning(true);
    const t = setTimeout(() => { setShown(flipped); setTurning(false); }, 190);
    return () => clearTimeout(t);
  }, [flipped]);

  // Reserve the same space before the request, while the frame boots and after
  // it measures a short card. Otherwise the inspector tabs jump under the pointer.
  const minHeight = 96;
  const result = shown && data ? previewResult(data) : null;
  const generated = typeof fields.generator === "string";

  return (
    <div ref={box} className="browse-flip [perspective:1600px]" onMouseEnter={() => (hover.current = true)} onMouseLeave={() => (hover.current = false)}>
      <div
        className={cn("browse-paper relative flex flex-col px-[26px] pt-5 pb-6 transition-transform duration-[190ms] ease-in max-md:px-5 max-md:pt-4 max-md:pb-5", turning && "[transform:rotateY(90deg)]")}
        onClick={(e) => { if (e.target === e.currentTarget) onFlip(); }}
      >
        <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-2">
          <span className="stats-kicker block min-w-0 truncate text-muted-foreground">{builtinTypeName(type, t)}</span>
          {faces && faces.length > 1 && (
            <div className="flex max-w-full flex-wrap gap-1">
              {faces.map((f) => (
                <button key={f} onClick={() => setFace(f)} className={cn("min-h-8 min-w-8 max-w-full truncate rounded-full px-2 text-xs font-medium", f === face ? "bg-foreground text-background" : "text-muted-foreground border hover:text-foreground")}>{f}</button>
              ))}
            </div>
          )}
          <div className="flex-1" />
          {generated && (
            <button className="flex items-center gap-1 text-[12px] font-semibold text-muted-foreground hover:text-foreground" onClick={() => setSeed(Math.floor(Math.random() * 1e9))} title={t("editor.preview.newVariant")}>
              <Dices className="size-3.5" /><span className="max-sm:hidden">{t("editor.preview.newVariant")}</span>
            </button>
          )}
          <button className="text-[13px] font-medium text-muted-foreground hover:text-foreground" onClick={onFlip} aria-pressed={flipped}>
            {shown ? t("editor.preview.backFlip") : t("editor.preview.frontFlip")}
          </button>
        </div>
        {error && <p className="text-sm text-destructive">{t("editor.preview.failed")}</p>}
        {!data && !error && <div aria-hidden="true" style={{ minHeight }} />}
        {data && !error && (
          <CardFrame
            minHeight={minHeight}
            key={shown ? "result" : "front"}
            src={`/frame/${encodeURIComponent(item.type)}?v=${encodeURIComponent(type.updated ?? "")}`}
            frameKey={`${item.id}:${data.revision}:${shown}`}
            view={data.view}
            mode={result ? "result" : "answer"}
            result={result}
            autoFocus={false}
            onKey={(k) => k === " " && onFlip()}
          />
        )}
        {/* In the sheet's bottom padding, so the fields below don't move when an edit starts or is saved. */}
        {dirty && <span className="pointer-events-none absolute inset-x-0 bottom-[3px] truncate px-[26px] text-[12px] leading-[18px] text-muted-foreground max-md:bottom-px max-md:px-5">{t("editor.preview.unsavedEdits")}</span>}
      </div>
    </div>
  );
}
