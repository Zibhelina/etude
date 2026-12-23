import { t } from "@/lib/i18n";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { Check, ChevronDown, ChevronRight, Mic, Pause, Play, SlidersHorizontal, Square } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, type NoteDoc } from "@/lib/api";
import { holdReload } from "@/lib/live-reload";
import { VoiceDictationDialog } from "@/components/voice-dictation-dialog";
import { useAiConsent } from "@/components/ai-consent";
import { getSavedLocalSttUrl, getSavedSttModel, saveSttModel, sttProviderId } from "@/lib/voice-dictation";
import type { NoteEditorHandle } from "@/editor/note-editor";
import { isPhone } from "@/lib/device";
import { haptic } from "@/lib/haptics";
import { onLectureRequest, setLectureDock, takeLectureRequest } from "./lecture-host";
import { lectureClock, PhoneRecorder, type LectureMark } from "./phone-recorder";
import "./lecture.css";

const labels = { transcript: "notes.lecture.full", summary: "notes.lecture.summary", visuals: "notes.lecture.visuals" } as const;
type Options = Record<keyof typeof labels, boolean>;
type Target = { id: string; title: string; shared: boolean; editor: RefObject<NoteEditorHandle | null>; flush(): Promise<void> };
type Session = { target: Target; recorder?: { pause(): void; resume(): void; stop(): Promise<void> }; since: number; elapsed: number; phase: "starting" | "recording" | "paused" | "saving"; message: string; marks: LectureMark[] };
const key = "etude.lecture.outputs.v1";
function preferences(): Options {
  try {
    const o = JSON.parse(localStorage.getItem(key) ?? "null");
    if (o && Object.keys(labels).every(k => typeof o[k] === "boolean")) return { transcript: o.transcript, summary: o.summary, visuals: o.visuals };
  } catch { /* Storage is optional. */ }
  return { transcript: true, summary: false, visuals: false };
}
let outputs = preferences();
let active: Session | null = null;
/** Phones show the recorder full screen; hiding it leaves the small dock. */
let phoneOpen = false;
const listeners = new Set<() => void>();
const pages = new Set<Target>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function update(next: Session | null) {
  active = next;
  listeners.forEach(fn => fn());
}
const snapshot = () => active;
const phoneSnapshot = () => phoneOpen;
function showPhone(open: boolean) {
  phoneOpen = open;
  listeners.forEach(fn => fn());
}
function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
holdReload(() => !!active);
function finish(error?: unknown) {
  window.removeEventListener("beforeunload", warn);
  setLectureDock(null);
  phoneOpen = false;
  update(null);
  if (error) toast.error(error instanceof Error ? error.message : String(error), { duration: Infinity, closeButton: true });
}
/** The moments marked while recording go right under the audio. */
function markBlocks(marks: LectureMark[]): Record<string, unknown>[] {
  if (!marks.length) return [];
  return [{ type: "bulletList", content: marks.map(m => ({ type: "listItem", content: [{ type: "paragraph", content: [
    { type: "text", text: `${lectureClock(m.at)} · ${t(m.kind === "card" ? "notes.lecture.markCard" : "notes.lecture.bookmark")}` },
  ] }] })) }];
}
async function append(target: Target, blocks: Record<string, unknown>[]) {
  if (!blocks.length) return;
  const open = [...pages].find(p => p.id === target.id && p.editor === target.editor) ?? [...pages].find(p => p.id === target.id);
  if (open?.editor.current) {
    if (open.shared && !target.shared) throw new Error(t("notes.lecture.changed"));
    open.editor.current.appendLecture(blocks);
    await open.flush();
    return;
  }
  // The student may have switched tabs. Never follow a reused editor ref to another page.
  await target.flush();
  const page = await api.note(target.id);
  if (page.kind !== "page" || page.archived || (page.share && !target.shared)) throw new Error(t("notes.lecture.changed"));
  const doc = { ...page.doc, content: [...(page.doc.content ?? []), ...blocks] } as NoteDoc;
  await api.updateNote(target.id, { base: page.updated, doc });
}
function rescue(file: File) {
  toast.error(t("notes.lecture.rescue"), {
    duration: Infinity, action: { label: t("notes.lecture.download"), onClick() {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } },
  });
}
async function begin(target: Target, model: string | null) {
  if (active) return;
  const choices = outputs;
  if (target.shared && !window.confirm(t("notes.lecture.share"))) return;
  window.addEventListener("beforeunload", warn);
  phoneOpen = isPhone();
  setLectureDock(LectureDock);
  update({ target, phase: "starting", since: 0, elapsed: 0, message: t("notes.lecture.wait"), marks: [] });
  try {
    const { startLecture } = await import("@/lib/lecture-capture");
    const recorder = await startLecture(choices, {
      append: (blocks: Record<string, unknown>[]) => append(target, blocks[0]?.type === "noteVideo" ? [...blocks, ...markBlocks(active?.marks ?? [])] : blocks),
      status: (message: string) => { if (active) update({ ...active, message }); },
      interrupted: () => void stop(), rescue, warning: message => toast.warning(message),
    }, model);
    update({ target, phase: "recording", recorder, since: performance.now(), elapsed: 0, message: "", marks: [] });
  } catch (e) { finish(e); }
}
function elapsed(s: Session) { return s.elapsed + (s.phase === "recording" ? performance.now() - s.since : 0); }
function toggle() {
  const s = active;
  if (!s?.recorder) return;
  try {
    if (s.phase === "recording") {
      s.recorder.pause();
      update({ ...s, elapsed: elapsed(s), phase: "paused" });
    } else if (s.phase === "paused") {
      s.recorder.resume();
      update({ ...s, since: performance.now(), phase: "recording" });
    }
  } catch (e) { toast.error(String(e)); }
}
function mark(kind: LectureMark["kind"]) {
  const s = active;
  if (!s || (s.phase !== "recording" && s.phase !== "paused")) return;
  haptic("light");
  update({ ...s, marks: [...s.marks, { at: elapsed(s) / 1000, kind }] });
}
async function stop() {
  const s = active;
  if (!s?.recorder || s.phase === "saving") return;
  update({ ...s, phase: "saving", elapsed: elapsed(s), message: t("notes.lecture.saving") });
  try {
    await s.recorder.stop();
    finish();
    toast.success(t("notes.lecture.added", { title: s.target.title || t("notes.untitled.page") }));
  } catch (e) { finish(e); }
}
export function LectureButton(target: Target) {
  useLayoutEffect(() => { pages.add(target); return () => { pages.delete(target); }; }, [target]);
  const session = useSyncExternalStore(subscribe, snapshot);
  const options = useSyncExternalStore(subscribe, () => outputs);
  const consent = useAiConsent();
  const [picker, setPicker] = useState<"start" | "configure" | null>(null);
  const [menu, setMenu] = useState(false);
  const [ready, setReady] = useState(false);
  const { id } = target;
  useEffect(() => {
    const take = () => {
      if (!takeLectureRequest(id)) return;
      if (active) showPhone(isPhone());
      else setReady(true);
    };
    take();
    return onLectureRequest(take);
  }, [id]);
  // Phones open the recorder first, so what gets added to the page can be chosen there. Elsewhere it starts at once.
  useEffect(() => {
    if (ready && !isPhone()) {
      setReady(false);
      start();
    }
  });
  useEffect(() => { if (session) setReady(false); }, [session]);
  if (session) return null;
  const ai = Object.values(options).some(Boolean);
  const label = ai ? t("notes.lecture.startText") : t("notes.lecture.start");
  function start() {
    if (!ai) return void begin(target, null);
    const model = getSavedSttModel();
    if (!model) return setPicker("start");
    consent.confirm([sttProviderId(model, getSavedLocalSttUrl())], () => void begin(target, model));
  }
  function toggleOutput(k: keyof Options) {
    outputs = { ...options, [k]: !options[k] };
    try { localStorage.setItem(key, JSON.stringify(outputs)); } catch { /* Session-only preferences. */ }
    update(active);
  }
  return <span className="lecture-split">
    {consent.dialog}
    {ready && isPhone() && <PhoneRecorder phase="idle" title={target.title} marks={[]} elapsed={() => 0} onHide={() => setReady(false)} onMain={start}>
      <h2>{t("notes.lecture.addTo")}</h2>
      <div className="lr-opts">
        <div className="lr-opt"><span>{t("notes.lecture.original")}</span><small>{t("notes.graph.namesAlways")}</small></div>
        {(Object.keys(labels) as (keyof Options)[]).map(k => <button key={k} type="button" role="switch" aria-checked={options[k]} className="lr-opt" onClick={() => { haptic("selection"); toggleOutput(k); }}>
          <span>{t(labels[k])}</span><i className="lr-check" aria-hidden>{options[k] && <Check size={13} strokeWidth={2.6} />}</i>
        </button>)}
        {ai && <button type="button" className="lr-opt" onClick={() => setPicker("configure")}>
          <span>{t("notes.lecture.model")}</span><small>{getSavedSttModel() || t("notes.lecture.choose")}</small><ChevronRight size={16} aria-hidden />
        </button>}
      </div>
      <p className="lr-hint">{ai ? <>{t("notes.lecture.speech")}{(options.summary || options.visuals) && <> {t("notes.lecture.ai")}</>}</> : t("notes.lecture.audioOnly")}</p>
    </PhoneRecorder>}
    {picker && <VoiceDictationDialog purpose="lecture" open selectedModel={getSavedSttModel()} startOnPick={picker === "start"} onSelectModel={saveSttModel} onStart={model => void begin(target, model)} onClose={() => setPicker(null)} />}
    <button type="button" onClick={() => isPhone() ? setReady(true) : start()} aria-label={label} title={label}><Mic size={16} /></button>
    <Popover open={menu} onOpenChange={setMenu}>
      <PopoverTrigger asChild><button type="button" aria-label={t("notes.lecture.options")} title={t("notes.lecture.options")}><ChevronDown size={13} /></button></PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <button type="button" aria-label={t("notes.lecture.model")} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent" onClick={() => { setMenu(false); setPicker("configure"); }}>
          <SlidersHorizontal size={15} /><span className="min-w-0 flex-1">{t("notes.lecture.model")}<span className="block truncate text-xs text-muted-foreground">{getSavedSttModel() || t("notes.lecture.choose")}</span></span><ChevronRight size={15} />
        </button>
        <hr className="my-1" />
        <p className="px-2 py-1.5 text-xs font-medium">{t("notes.lecture.addTo")}</p>
        <div className="flex items-center gap-2 px-2 py-2 text-sm"><Check size={15} /> {t("notes.lecture.original")} <small className="ml-auto">{t("notes.graph.namesAlways")}</small></div>
        {(Object.keys(labels) as (keyof Options)[]).map(k => <button key={k} type="button" role="checkbox" aria-checked={options[k]} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-accent" onClick={() => toggleOutput(k)}><Check size={15} className={options[k] ? "" : "invisible"} />{t(labels[k])}</button>)}

        <p className="mt-1 border-t px-2 pt-2 pb-1 text-xs leading-relaxed">{ai ? <>{t("notes.lecture.speech")}{(options.summary || options.visuals) && <> {t("notes.lecture.ai")}</>}</> : t("notes.lecture.audioOnly")}</p>
      </PopoverContent>
    </Popover>
  </span>;
}
function LectureDock() {
  const s = useSyncExternalStore(subscribe, snapshot);
  const open = useSyncExternalStore(subscribe, phoneSnapshot);
  const [, tick] = useState(0);
  useEffect(() => {
    if (s?.phase !== "recording" || open) return;
    let timer: number | undefined;
    function syncClock() {
      window.clearInterval(timer);
      if (document.hidden) return;
      tick(n => n + 1);
      timer = window.setInterval(() => tick(n => n + 1), 1000);
    }
    syncClock();
    document.addEventListener("visibilitychange", syncClock);
    return () => {
      document.removeEventListener("visibilitychange", syncClock);
      window.clearInterval(timer);
    };
  }, [s?.phase, open]);
  if (!s) return null;
  if (open) return <PhoneRecorder phase={s.phase} title={s.target.title} message={s.message} marks={s.marks} elapsed={() => (active ? elapsed(active) : 0)}
    onHide={() => showPhone(false)} onMain={toggle} onMark={mark} onFinish={() => void stop()}>
    <h2>{t(Object.values(outputs).some(Boolean) ? "notes.lecture.transcript" : "notes.lecture.bookmarks")}</h2>
    {!s.marks.length && <p className="lr-hint">{Object.values(outputs).some(Boolean) ? t("notes.lecture.speech") : t("notes.lecture.audioOnly")}</p>}
  </PhoneRecorder>;
  const seconds = Math.floor(elapsed(s) / 1000);
  const paused = s.phase === "paused";
  return <div className="lecture-dock" role="group" aria-label={t("notes.lecture.dock")}>
    {s.phase === "saving" || s.phase === "starting" ? <span role="status">{s.message}</span> : <>
      <Mic size={16} className={paused ? "" : "text-destructive"} />
      {isPhone()
        ? <button type="button" className="lecture-dock-open" onClick={() => showPhone(true)}><span className="truncate">{paused ? t("sync.reason.nativePastDue") : s.target.title || t("notes.lecture.dock")}</span></button>
        : <span className="truncate">{paused ? t("sync.reason.nativePastDue") : s.target.title || t("notes.lecture.dock")}</span>}
      <time className="tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>
      <button type="button" onClick={toggle} aria-label={paused ? t("notes.lecture.resume") : t("notes.lecture.pause")}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>
      <button type="button" onClick={() => void stop()} aria-label={t("notes.lecture.stop")}><Square size={13} fill="currentColor" /> {t("agent.composer.stopAria")}</button>
    </>}
  </div>;
}
