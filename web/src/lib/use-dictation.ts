// The dictation lifecycle shared by Study, the desktop composer and phone Ask: one run holds the microphone from the
// tap to the transcript, and lets go of it when the screen, or the chat it belongs to, goes away.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { startVoiceRecording, transcribeAudio, type ActiveRecording } from "@/lib/voice-dictation";

export type VoiceState = "idle" | "recording" | "transcribing";
type Audio = { data: string; format: string };

/** Microphone levels, kept out of React state so only the bars redraw. */
export function createVoiceLevels(count: number) {
  const empty: number[] = Array(count).fill(0);
  let bars = empty;
  const listeners = new Set<() => void>();
  const set = (next: number[]) => {
    if (next === bars) return;
    bars = next;
    for (const fn of listeners) fn();
  };
  return {
    get: () => bars,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    push: (level: number) => set([...bars.slice(1), level]),
    reset: () => set(empty),
  };
}
export type VoiceLevels = ReturnType<typeof createVoiceLevels>;

export const useVoiceLevels = (levels: VoiceLevels) => useSyncExternalStore(levels.subscribe, levels.get);

/** The chat that owns a dictation. `seq` moves on whenever another chat opens. */
export interface DictationOwner {
  seq: React.RefObject<number>;
  conv(): string | null;
  /** Keeps words that arrive after the chat was left with that chat's draft. */
  stash(conv: string, text: string): void;
}

export interface DictationOptions {
  bars: number;
  /** Least time between two level updates. */
  levelMs?: number;
  owner?: DictationOwner;
  model(): string;
  onText(text: string, send: boolean): void;
  onStart?(): void;
  onStartError(error: unknown): void;
  /** Nothing was recorded, or no words were found in it. */
  onSilent(what: "audio" | "speech"): void;
  /** `retry` transcribes the same recording again. */
  onError(error: unknown, retry: () => void): void;
}

interface Run {
  seq: number | undefined;
  conv: string | null;
  model: string;
  abort: AbortController;
}

export function useDictation(options: DictationOptions) {
  const latest = useRef(options);
  latest.current = options;
  const [state, setState] = useState<VoiceState>("idle");
  /** Which button is finishing: it carries the spinner. */
  const [sending, setSending] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [levels] = useState(() => createVoiceLevels(options.bars));
  const active = useRef<Run | null>(null);
  const recorder = useRef<ActiveRecording | null>(null);

  const left = (run: Run) => run.seq !== latest.current.owner?.seq.current;
  const release = useCallback(() => {
    active.current = null;
    recorder.current?.cancel();
    recorder.current = null;
    levels.reset();
  }, [levels]);

  useEffect(() => () => {
    active.current?.abort.abort();
    release();
  }, [release]);

  // Another chat opened: the microphone closes. A transcript already on its way still reaches the chat it was meant for.
  useEffect(() => {
    if (!active.current || !left(active.current)) return;
    release();
    setState("idle");
  });

  const begin = useCallback(async () => {
    if (active.current) return;
    const run: Run = { seq: latest.current.owner?.seq.current, conv: null, model: "", abort: new AbortController() };
    active.current = run;
    levels.reset();
    let last = -Infinity;
    try {
      const rec = await startVoiceRecording((level) => {
        if (active.current !== run) return;
        const now = performance.now();
        if (now - last < (latest.current.levelMs ?? 0)) return;
        last = now;
        levels.push(level);
      });
      // Left, or put away, while the microphone was still being opened.
      if (active.current !== run || left(run)) {
        rec.cancel();
        if (active.current === run) active.current = null;
        return;
      }
      recorder.current = rec;
      latest.current.onStart?.();
      setStartedAt(Date.now());
      setState("recording");
    } catch (e) {
      if (active.current !== run) return;
      active.current = null;
      if (!left(run)) latest.current.onStartError(e);
    }
  }, [levels]);

  const cancel = useCallback(() => {
    active.current?.abort.abort();
    release();
    setState("idle");
  }, [release]);

  /** Ends the run. False when the screen has moved on and its result must stay off it. */
  const settle = useCallback((run: Run) => {
    if (active.current !== run) return false;
    active.current = null;
    levels.reset();
    setState("idle");
    return !left(run);
  }, [levels]);

  const transcribe = useCallback(async (run: Run, audio: Audio, send: boolean) => {
    if (active.current === run) setState("transcribing");
    try {
      const text = (await transcribeAudio({ ...audio, model: run.model }, run.abort.signal)).trim();
      if (run.abort.signal.aborted) return;
      if (settle(run)) {
        if (text) latest.current.onText(text, send);
        else latest.current.onSilent("speech");
      } else if (text && run.conv) latest.current.owner?.stash(run.conv, text);
    } catch (e) {
      if (run.abort.signal.aborted || !settle(run)) return;
      latest.current.onError(e, () => {
        if (active.current || run.abort.signal.aborted || left(run)) return;
        active.current = run;
        void transcribe(run, audio, send);
      });
    }
  }, [settle]);

  const finish = useCallback(async (send: boolean) => {
    const run = active.current;
    const rec = recorder.current;
    if (!run || !rec) return;
    recorder.current = null;
    run.model = latest.current.model();
    run.conv = latest.current.owner?.conv() ?? null;
    setSending(send);
    setState("transcribing");
    const audio = await rec.stop().catch(() => null);
    if (run.abort.signal.aborted) return;
    if (audio) return transcribe(run, audio, send);
    if (settle(run)) latest.current.onSilent("audio");
  }, [settle, transcribe]);

  return { state, sending, startedAt, levels, begin, cancel, finish };
}
