// Every running turn's events so far, so a window that reloads mid-reply can pick it up again.
import type { Turn } from "./agent-turn.ts";
import type { AgentEvent } from "./agent-types.ts";

/** What a turn has said so far (text and thought deltas run together) and who's listening. Kept a minute after `done`. */
interface TurnStream {
  log: AgentEvent[];
  toolIdx: Map<string, number>;
  singletonIdx: Map<string, number>;
  subs: Set<(e: AgentEvent) => void>;
  endSubs: Set<() => void>;
  over: boolean;
}

export class TurnStreams {
  private readonly streams = new Map<string, TurnStream>();

  /**
   * Follows a turn from another connection (the window reloaded mid-reply): `on` gets everything it said so far with
   * `replay` true, then each new event, ending with `done`. A look already answered isn't replayed. Null when the turn
   * is over and gone; call the returned function to stop listening.
   */
  follow(turnId: string, looks: Turn["looks"] | undefined, on: (e: AgentEvent, replay: boolean) => void, onEnd?: () => void): (() => void) | null {
    const s = this.streams.get(turnId);
    if (!s) return null;
    for (const e of s.log) if (e.type !== "look" || looks?.has(e.id)) on(e, true);
    if (s.over) {
      onEnd?.();
      return () => {};
    }
    const sub = (e: AgentEvent) => on(e, false);
    s.subs.add(sub);
    if (onEnd) s.endSubs.add(onEnd);
    return () => {
      s.subs.delete(sub);
      if (onEnd) s.endSubs.delete(onEnd);
    };
  }

  /** False once a turn sent `done` or was finished without it. */
  open(turnId: string): boolean {
    const s = this.streams.get(turnId);
    return !!s && !s.over;
  }

  finish(turnId: string) {
    const s = this.streams.get(turnId);
    if (!s || s.over) return;
    s.over = true;
    const enders = [...s.endSubs];
    s.subs.clear();
    s.endSubs.clear();
    for (const fn of enders) {
      try {
        fn();
      } catch {}
    }
    setTimeout(() => this.streams.delete(turnId), 60_000).unref?.();
  }

  /** Records a turn's events as they go out, so `follow` can replay them without retaining duplicate snapshots. */
  record(turnId: string, emit: (e: AgentEvent) => void): (e: AgentEvent) => void {
    const s: TurnStream = { log: [], toolIdx: new Map(), singletonIdx: new Map(), subs: new Set(), endSubs: new Set(), over: false };
    this.streams.set(turnId, s);
    return (e) => {
      const last = s.log[s.log.length - 1];
      if (e.type === "text" && last?.type === "text") s.log[s.log.length - 1] = { type: "text", delta: last.delta + e.delta };
      else if (e.type === "thought" && last?.type === "thought") s.log[s.log.length - 1] = { type: "thought", delta: last.delta + e.delta, ms: e.ms };
      else if ((e.type === "tool_start" || e.type === "tool_end" || e.type === "confirm") && e.item?.id) {
        const prev = s.toolIdx.get(e.item.id);
        if (prev !== undefined) s.log[prev] = e;
        else {
          s.toolIdx.set(e.item.id, s.log.length);
          s.log.push(e);
        }
      } else if (e.type === "plan" || e.type === "usage" || e.type === "controls") {
        const prev = s.singletonIdx.get(e.type);
        if (prev !== undefined) s.log[prev] = e;
        else {
          s.singletonIdx.set(e.type, s.log.length);
          s.log.push(e);
        }
      } else s.log.push(e);
      for (const f of s.subs)
        try {
          f(e);
        } catch {}
      emit(e);
      if (e.type === "done") this.finish(turnId);
    };
  }
}
