import { t } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NodeViewProps } from "@tiptap/react";
import { Download, Ellipsis, FileAudio, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { VoiceDictationDialog } from "@/components/voice-dictation-dialog";
import { getSavedSttModel, saveSttModel, transcribeSavedAudio } from "@/lib/voice-dictation";
import "./note-audio.css";

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
const rates = [1, 1.25, 1.5, 1.75, 2, 0.75];
export function NoteAudio({ src, file, editor, getPos }: Pick<NodeViewProps, "editor" | "getPos"> & { src?: string; file: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState("");
  const task = useRef<AbortController | null>(null);
  const close = useCallback(() => setPicker(false), []);
  useEffect(() => () => task.current?.abort(), []);
  async function transcribe(model: string) {
    if (!src || task.current || !editor.isEditable) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(t("notes.lecture.loading"));
    try {
      const parts = await transcribeSavedAudio(src, model, controller.signal, setBusy);
      if (controller.signal.aborted || editor.isDestroyed || !editor.isEditable) return;
      if (!parts.length) return void toast(t("notes.lecture.silent"));
      const pos = getPos();
      const node = pos == null ? undefined : editor.state.doc.nodeAt(pos);
      if (pos == null || node?.type.name !== "noteVideo" || node.attrs.src !== file) throw new Error(t("notes.lecture.changed"));
      const transcript = editor.schema.nodeFromJSON({ type: "details", attrs: { open: true }, content: [
        { type: "detailsSummary", content: [{ type: "text", text: t("notes.lecture.transcript") }] },
        { type: "detailsContent", content: parts.map(text => ({ type: "paragraph", content: [{ type: "text", text }] })) },
      ] });
      editor.view.dispatch(editor.state.tr.insert(pos + node.nodeSize, transcript));
      toast.success(t("notes.lecture.transcribed"));
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : String(error));
    } finally { task.current = null; setBusy(""); }
  }
  function play() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) el.pause();
    else void el.play().catch(() => toast.error(t("notes.lecture.unavailable")));
  }
  function changeVolume(v: number) {
    if (audio.current) audio.current.volume = v;
    setVolume(v);
  }
  return <div className="note-audio" contentEditable={false} onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
    <audio ref={audio} src={src} preload="metadata" onDurationChange={e => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d); }} onTimeUpdate={e => setNow(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    <button type="button" disabled={!src} onClick={play} aria-label={playing ? t("notes.lecture.pauseAudio") : t("notes.lecture.play")}>{playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
    <time>{clock(now)}</time>
    <input type="range" aria-label={t("notes.lecture.seek")} aria-valuetext={clock(now)} min={0} max={duration || 1} step={0.05} value={Math.min(now, duration)} disabled={!duration} style={{ backgroundSize: `${duration ? now / duration * 100 : 0}% 3px,100% 3px` }} onChange={e => { const value = e.currentTarget.valueAsNumber; if (audio.current) audio.current.currentTime = value; setNow(value); }} />
    <time>{duration ? clock(duration) : "–:––"}</time>
    <button type="button" title={t("notes.lecture.speed")} aria-label={t("notes.lecture.speed")} onClick={() => { const v = rates[(rates.indexOf(rate) + 1) % rates.length]; if (audio.current) audio.current.playbackRate = v; setRate(v); }}>{rate}×</button>
    {editor.isEditable && (busy ? <button type="button" title={busy} aria-label={t("notes.lecture.cancel")} onClick={() => task.current?.abort()}><X size={14} /><span>{busy}</span></button> : <button type="button" disabled={!src} aria-label={t("notes.lecture.transcribe")} title={t("notes.lecture.transcribe")} onClick={() => setPicker(true)}><FileAudio size={15} /><span>{t("notes.lecture.transcribe")}</span></button>)}
    <Popover>
      <PopoverTrigger asChild><button type="button" aria-label={t("notes.lecture.audio")}><Ellipsis size={16} /></button></PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-2 text-sm">
        <div className="flex items-center gap-2 p-2"><button type="button" aria-label={volume ? t("notes.lecture.mute") : t("notes.lecture.unmute")} onClick={() => changeVolume(volume ? 0 : 1)}>{volume ? <Volume2 size={16}/> : <VolumeX size={16}/>}</button><input type="range" aria-label={t("notes.lecture.volume")} min={0} max={1} step={0.01} value={volume} onChange={e => changeVolume(e.currentTarget.valueAsNumber)} className="min-w-0 flex-1 accent-foreground" /></div>
        <a download={`recording.${file.split(".").pop()}`} className="flex items-center gap-2 rounded-md p-2 hover:bg-accent" href={src}><Download size={16}/> {t("notes.lecture.download")}</a>
      </PopoverContent>
    </Popover>
    {picker && <VoiceDictationDialog purpose="existing" open selectedModel={getSavedSttModel()} startOnPick onSelectModel={saveSttModel} onStart={model => void transcribe(model)} onClose={close} />}
  </div>;
}
