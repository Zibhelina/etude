import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil, SquarePen } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { NoteEditor, type NoteEditorHandle } from "@/editor/note-editor";
import { docToMarkdown, markdownToDoc } from "../../../../src/core/notes-md.ts";
import { safeJsonParse } from "@/lib/http";
import type { NoteDoc } from "@/lib/api";
import { answerSpec } from "@/lib/agent-rich";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { NO_LINKS, RichContext, useSend } from "./host.ts";

function hashStr(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

interface AnswerSaved {
  doc: NoteDoc;
  submitted: boolean;
}

function initialAnswerDoc(md: string): NoteDoc {
  const parsed = markdownToDoc(md) as NoteDoc;
  return Array.isArray(parsed.content) && parsed.content.length ? parsed : { type: "doc", content: [{ type: "paragraph" }] };
}

function readAnswerState(conv: string, message: number | undefined, hash: string): AnswerSaved | null {
  if (!conv) return null;
  try {
    const key = `etude.answer:${conv}:${message ?? "live"}:${hash}`;
    const raw = sessionStorage.getItem(key) ?? (message != null ? sessionStorage.getItem(`etude.answer:${conv}:live:${hash}`) : null);
    if (!raw) return null;
    const parsed = safeJsonParse<Partial<AnswerSaved> & { draft?: string }>(raw);
    if (!parsed) return null;
    if (parsed.doc && parsed.doc.type === "doc" && Array.isArray(parsed.doc.content)) {
      return { doc: parsed.doc, submitted: Boolean(parsed.submitted) };
    }
    if (typeof parsed.draft === "string") {
      return { doc: initialAnswerDoc(parsed.draft), submitted: Boolean(parsed.submitted) };
    }
    return null;
  } catch {
    return null;
  }
}

/** An inline answer card using the same rich TipTap Markdown/LaTeX editor as Etude notes, with a Submit button. */
export function AnswerCard({ body }: { body: string }) {
  const { t } = useI18n();
  const host = useContext(RichContext);
  const send = useSend();
  const spec = useMemo(() => answerSpec(body), [body]);
  const hash = useMemo(() => hashStr(body), [body]);
  const initialSaved = useMemo(() => readAnswerState(host.conv, host.message, hash), [host.conv, host.message, hash]);
  const [doc, setDoc] = useState<NoteDoc>(() => initialSaved?.doc ?? initialAnswerDoc(spec.initial));
  const [sentDoc, setSentDoc] = useState(() => initialSaved?.submitted ? initialSaved.doc : null);
  const submitted = !!sentDoc;
  const [editing, setEditing] = useState(() => !(initialSaved?.submitted ?? false));
  const editorRef = useRef<NoteEditorHandle | null>(null);
  const bodyKeyRef = useRef(`${host.conv}|${host.message ?? "live"}|${hash}`);

  // If the card's message or spec changes (e.g. reused slot across chats), reload its saved doc.
  useEffect(() => {
    const nextKey = `${host.conv}|${host.message ?? "live"}|${hash}`;
    if (nextKey === bodyKeyRef.current) return;
    const prevParts = bodyKeyRef.current.split("|");
    bodyKeyRef.current = nextKey;
    if (prevParts[0] === host.conv && prevParts[1] === "live" && prevParts[2] === hash) return;
    const saved = readAnswerState(host.conv, host.message, hash);
    const nextDoc = saved?.doc ?? initialAnswerDoc(spec.initial);
    setDoc(nextDoc);
    editorRef.current?.replace(nextDoc);
    setSentDoc(saved?.submitted ? nextDoc : null);
    setEditing(!(saved?.submitted ?? false));
  }, [host.conv, host.message, hash, spec.initial]);

  useEffect(() => {
    if (!host.conv) return;
    try {
      const key = `etude.answer:${host.conv}:${host.message ?? "live"}:${hash}`;
      sessionStorage.setItem(key, JSON.stringify({ doc: sentDoc ?? doc, submitted }));
      if (host.message != null) sessionStorage.removeItem(`etude.answer:${host.conv}:live:${hash}`);
    } catch {}
  }, [host.conv, host.message, hash, doc, submitted, sentDoc]);

  const markdown = useMemo(() => docToMarkdown(doc).trim(), [doc]);
  const canSend = Boolean(host.send && markdown.length > 0);
  const submit = useCallback(() => {
    const latest = editorRef.current ? editorRef.current.json() : doc;
    const text = docToMarkdown(latest).trim();
    if (!text || !host.send) return;
    setDoc(latest);
    send(text);
    setSentDoc(latest);
    setEditing(false);
  }, [doc, host.send, send]);

  const title = spec.title || t("agent.rich.answerTitle");
  const placeholder = spec.placeholder || t("agent.rich.answerPlaceholder");
  const submitLabel = spec.submit || t("agent.rich.answerSubmit");
  const lockedView = submitted && !editing;

  return (
    <div className={cn("achat-card achat-answer", lockedView && "is-submitted")} data-agent-answer data-answer-state={lockedView ? "submitted" : "edit"}>
      <div className="achat-answer-head">
        <div className="flex min-w-0 items-center gap-1.5">
          {lockedView ? <Check className="size-3.5 shrink-0 text-primary" /> : <SquarePen className="size-3.5 shrink-0" />}
          <span className="truncate">{title}</span>
          {lockedView && <span className="achat-answer-sent">{t("agent.rich.answerSubmitted")}</span>}
        </div>
        {lockedView && (
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              requestAnimationFrame(() => editorRef.current?.focusEnd());
            }}
            data-answer-edit
            className="achat-answer-ghost"
          >
            <Pencil className="size-3" />
            {t("agent.rich.answerEdit")}
          </button>
        )}
      </div>
      {spec.prompt && (
        <div className="achat-answer-prompt">
          <Markdown className="agent-prose text-[13.5px]">{spec.prompt}</Markdown>
        </div>
      )}
      <div className="achat-answer-note note-sheet" style={{ ["--answer-min-lines" as string]: String(spec.minLines) }}>
        <NoteEditor doc={doc} editable={editing} links={NO_LINKS} placeholder={placeholder} onChange={setDoc} onSubmit={submit} editorRef={editorRef} />
      </div>
      {!lockedView && (
        <div className="achat-answer-foot">
          {submitted && (
            <button type="button" onClick={() => {
              setDoc(sentDoc);
              editorRef.current?.replace(sentDoc);
              setEditing(false);
            }} className="achat-answer-ghost">
              {t("agent.rich.answerCancel")}
            </button>
          )}
          <button type="button" onClick={submit} disabled={!canSend} data-answer-submit className="achat-answer-submit">
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
}
