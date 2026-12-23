// Which deck, note, study session or agenda the person came from when they opened Ask on a phone.
import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { addBeforeNavigate } from "@/lib/router";

export type AskOriginKind = "deck" | "study" | "note" | "agenda";
export interface AskOrigin {
  kind: AskOriginKind;
  /** The deck's full name or the note's id; empty when the screen isn't about one thing. */
  ref: string;
  /** What to call it; empty until a note's title loads. */
  title: string;
}

let origin: AskOrigin | null = null;
const listeners = new Set<() => void>();

function setOrigin(next: AskOrigin | null) {
  if (origin === next) return;
  origin = next;
  listeners.forEach((fn) => fn());
}

export const clearAskOrigin = () => setOrigin(null);

const leaf = (deck: string) => deck.split("::").pop() || deck;

export function askOriginFrom(href: string): AskOrigin | null {
  const url = new URL(href, "http://app");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const deck = url.searchParams.get("name") ?? url.searchParams.get("deck") ?? "";
  if (path === "/deck") return deck ? { kind: "deck", ref: deck, title: leaf(deck) } : null;
  if (path === "/study" || path === "/watch") return deck ? { kind: "study", ref: deck, title: leaf(deck) } : null;
  if (path === "/notes") {
    const id = url.searchParams.get("id");
    return id ? { kind: "note", ref: id, title: "" } : null;
  }
  if (path === "/agenda" || path === "/calendar") return { kind: "agenda", ref: "", title: "" };
  return null;
}

addBeforeNavigate((to, cur) => {
  if (to.split(/[?#]/)[0] === "/ask" && cur.split(/[?#]/)[0] !== "/ask") setOrigin(askOriginFrom(cur));
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useAskOrigin(): AskOrigin | null {
  const current = useSyncExternalStore(subscribe, () => origin);
  useEffect(() => {
    if (current?.kind !== "note" || current.title) return;
    const ctl = new AbortController();
    void api.note(current.ref, { signal: ctl.signal }).then(
      (note) => {
        const title = note.title.trim();
        if (origin === current && title) setOrigin({ ...current, title });
      },
      () => {},
    );
    return () => ctl.abort();
  }, [current]);
  return current;
}

/** The plain lines sent with each message, so the reply knows what the person was looking at. */
export function askOriginLines(o: AskOrigin | null): string[] | null {
  if (!o) return null;
  if (o.kind === "deck") return [`Came here from the deck "${o.ref}"`];
  if (o.kind === "study") return [`Came here while studying the deck "${o.ref}"`];
  if (o.kind === "note") return [`Came here from the note ${o.title ? `"${o.title}" ` : ""}(id ${o.ref})`];
  return ["Came here from the agenda"];
}
