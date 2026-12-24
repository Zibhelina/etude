import { createContext, useContext } from "react";
import { apiToken } from "@/lib/transport";
import { navigate } from "@/lib/router";
import { isLocalPath } from "@/lib/agent-rich";

/** Where the reply is: its chat (for files it names) and how a widget talks back. */
export interface RichHost {
  conv: string;
  /** The saved reply, so a file it showed comes from the copy kept with it. */
  message?: number;
  /** A widget or a finished card session sends this as the user's next message. */
  send?(text: string): void;
  /** True when this chat is docked inside the full-screen Etudex room rather than the right-side sidebar. */
  docked?: boolean;
}

export const RichContext = createContext<RichHost>({ conv: "" });

// ------------------------------------------------------------------ files

/** The address a reply's file loads from. */
export function shownUrl(host: RichHost, src: string): string {
  if (!isLocalPath(src)) return src;
  const token = apiToken();
  return `/api/agent/conversations/${host.conv}/shown?path=${encodeURIComponent(src)}${host.message ? `&m=${host.message}` : ""}${token ? `&token=${encodeURIComponent(token)}` : ""}`;
}

export function useSend() {
  const host = useContext(RichContext);
  return (t: unknown) => {
    const text = String(t ?? "").trim();
    if (text) host.send?.(text.slice(0, 8000));
  };
}

export const NO_LINKS = { pages: () => [], create: () => Promise.reject(new Error("read only")), open: (id: string) => navigate(`/notes?id=${encodeURIComponent(id)}`), titleOf: () => null };

export const OPEN_NOTE_EVENT = "etude:open-note";
export type OpenNoteDetail = {
  note: string;
  side: "left" | "right" | "top" | "bottom";
  conv: string;
  mode?: "split" | "tab";
  /** True when auto-opening from full-screen Etudex: prepares the tab silently in Notebook without navigating away. */
  background?: boolean;
  handled?: boolean;
};
