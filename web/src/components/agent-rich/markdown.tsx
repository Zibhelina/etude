import { memo, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Markdown } from "@/components/markdown";
import { navigate } from "@/lib/router";
import { api, type LocalFolder } from "@/lib/api";
import { isLocalPath, localFileLinks } from "@/lib/agent-rich";
import { toast } from "sonner";
import { t as translate } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { OPEN_NOTE_EVENT, type OpenNoteDetail, RichContext, type RichHost, shownUrl } from "./host.ts";
import { markCitations } from "./citations.tsx";

/** Markdown inside a reply: pictures written as local paths load through the chat. */
function localImages(text: string, host: RichHost): string {
  return text.replace(/(!\[[^\]]*\]\()<?([^)\s>]+)>?/g, (all, open: string, src: string) => (isLocalPath(src) ? `${open}${shownUrl(host, src)}` : all));
}

let folderCache: { folders: LocalFolder[]; at: number } | null = null;
let folderFlight: Promise<LocalFolder[]> | null = null;

function loadLocalFolders(): Promise<LocalFolder[]> {
  if (folderCache && Date.now() - folderCache.at < 10_000) return Promise.resolve(folderCache.folders);
  if (folderFlight) return folderFlight;
  folderFlight = api
    .folders()
    .then((r) => {
      const folders = r.available && Array.isArray(r.folders) ? r.folders.filter((f) => !f.missing && !f.elsewhere) : [];
      folderCache = { folders, at: Date.now() };
      return folders;
    })
    .catch(() => folderCache?.folders ?? [])
    .finally(() => {
      folderFlight = null;
    });
  return folderFlight;
}

/**
 * Splits a growing streaming Markdown string at safe completed top-level block boundaries (`\n\n` outside
 * open code fences and display math blocks) so completed blocks freeze inside memoized `RichMarkdown`
 * instances and only the active tail block re-parses on each streamed delta.
 */
function splitStreamingBlocks(text: string): string[] | null {
  if (text.length < 320) return null;
  // Reference-style link definitions require whole-document parsing to resolve cleanly.
  if (/^\s*\[[^\]]+\]:\s/m.test(text)) return null;
  const lines = text.split("\n");
  const blocks: string[] = [];
  let buf: string[] = [];
  let fence: string | null = null;
  let inMath = false;

  const flush = () => {
    if (!buf.length) return;
    const chunk = buf.join("\n").trim();
    if (chunk) blocks.push(chunk);
    buf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const fm = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fm) {
      if (!fence) fence = fm[1][0].repeat(fm[1].length);
      else if (trimmed.startsWith(fence) && /^\s*(`{3,}|~{3,})\s*$/.test(line)) fence = null;
      buf.push(line);
      continue;
    }
    if (!fence) {
      if (trimmed === "$$" || trimmed === "\\[" || trimmed === "\\]") {
        inMath = !inMath;
      }
      if (!inMath && trimmed === "" && buf.length > 0) {
        const nextLine = lines[i + 1];
        // Avoid splitting indented list continuations or mid-block blank lines before indented code.
        if (nextLine !== undefined && !/^[ \t]/.test(nextLine)) {
          flush();
          continue;
        }
      }
    }
    buf.push(line);
  }
  flush();
  return blocks.length > 1 ? blocks : null;
}

/** A run of the reply's Markdown; when `live` is true, completed blocks are memoized independently of the streaming tail. */
export const RichMarkdown = memo(function RichMarkdown({ text, className, live = false }: { text: string; className?: string; live?: boolean }) {
  const streamedBlocks = useMemo(() => (live ? splitStreamingBlocks(text) : null), [text, live]);
  const host = useContext(RichContext);
  const hasFileLink = !streamedBlocks && /file:\/\//i.test(text);
  const [folders, setFolders] = useState<LocalFolder[]>(() => (hasFileLink && folderCache ? folderCache.folders : []));
  useEffect(() => {
    if (!hasFileLink) return;
    let alive = true;
    void loadLocalFolders().then((f) => {
      if (alive) setFolders(f);
    });
    return () => {
      alive = false;
    };
  }, [hasFileLink]);
  const body = useMemo(() => (streamedBlocks ? "" : localFileLinks(localImages(text, host), folders)), [streamedBlocks, text, host, folders]);
  const onClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a) return;
      const raw = a.getAttribute("href") ?? "";
      if (!raw.startsWith("/notes?")) return;
      let id: string | null = null;
      try {
        id = new URL(a.href, window.location.href).searchParams.get("id");
      } catch {
        return;
      }
      if (!id) return;
      e.preventDefault();
      const detail: OpenNoteDetail = { note: id, side: "right", conv: host.conv, mode: "tab", background: false };
      window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT, { detail }));
      if (!detail.handled) navigate(`/notes?id=${encodeURIComponent(id)}`);
    },
    [host.conv],
  );
  if (streamedBlocks) {
    return (
      <>
        {streamedBlocks.map((chunk, i) => (
          <RichMarkdown key={i} className={className} text={chunk} />
        ))}
      </>
    );
  }
  return <Markdown className={className} decorate={decorateReply} onClick={onClick}>{body}</Markdown>;
});

function decorateReply(el: HTMLElement) {
  markCitations(el);
  addCodeCopy(el);
}

/** Wrap every fenced code or text block in a slim header with its language and a one-click copy button. */
function addCodeCopy(root: HTMLElement) {
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const pre = code.parentElement!;
    if (pre.parentElement?.classList.contains("m-code")) continue;
    // Highlighting rewrites the block afterwards; copy what the reply said.
    const text = (code.textContent ?? "").replace(/\n$/, "");
    if (!text) continue;
    const box = document.createElement("div");
    box.className = "m-code";
    const head = document.createElement("div");
    head.className = "m-code-head";
    const lang = document.createElement("span");
    lang.textContent = /language-([\w#+.-]+)/.exec(code.className)?.[1] ?? "";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = translate("agent.phone.code.copy");
    let timer = 0;
    button.addEventListener("click", () => {
      void navigator.clipboard.writeText(text).then(
        () => {
          haptic("success");
          button.textContent = translate("agent.message.copied");
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            button.textContent = translate("agent.phone.code.copy");
          }, 1600);
        },
        () => toast.error(translate("agent.phone.code.copyFailed")),
      );
    });
    head.append(lang, button);
    pre.replaceWith(box);
    box.append(head, pre);
  }
}
