import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { agentApi, type Attachment } from "@/lib/agent";
import { t } from "@/lib/i18n";
import type { ComposerEditorHandle } from "./composer-editor";

type Draft = { text: string; quote: string | null; files: Attachment[] };

function useDraftField<T>(initial: T, revision: React.RefObject<number>) {
  const [value, update] = useState(initial);
  const set = useCallback((next: React.SetStateAction<T>) => {
    // Invalidate pending side questions immediately, even before React renders the change.
    revision.current++;
    update(next);
  }, [revision]);
  return [value, set] as const;
}

export function useChatDraft({ convId, connected, mounted, openSeq, ensureConv }: {
  convId: string | null;
  connected: boolean;
  mounted: React.RefObject<boolean>;
  openSeq: React.RefObject<number>;
  ensureConv(): Promise<string | null>;
}) {
  const revision = useRef(0);
  const [text, setText] = useDraftField("", revision);
  const [quote, setQuote] = useDraftField<string | null>(null, revision);
  const [atts, setAtts] = useDraftField<(Attachment | { uploading: string; key: string })[]>([], revision);
  const nextUploadKey = useRef(0);
  const input = useRef<ComposerEditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Keep completed attachments with their own conversation. Upload placeholders cannot be resumed.
  const saved = useRef(new Map<string, Draft>());
  const current = useRef({ text, quote, atts });
  current.current = { text, quote, atts };
  const switchDraft = useCallback((from: string | null, to: string | null) => {
    const previous = current.current;
    if (from) {
      const files = previous.atts.filter((a): a is Attachment => !("uploading" in a));
      if (previous.text || previous.quote || files.length) saved.current.set(from, { text: previous.text, quote: previous.quote, files });
      else saved.current.delete(from);
    }
    const next = to ? saved.current.get(to) : null;
    // Keep the snapshot until a later switch saves or clears it. Opening can be superseded.
    setText(next?.text ?? "");
    setQuote(next?.quote ?? null);
    setAtts(next?.files ?? []);
  }, []);

  const clearSideQuestion = () => {
    setText("");
    const cleared = revision.current;
    return { unchanged: () => revision.current === cleared, restore: () => setText(text) };
  };

  const addFiles = async (files: File[]) => {
    if (!connected || !files.length) return;
    const seq = openSeq.current;
    const batch = files.filter((f) => {
      if (f.size <= 50 * 1024 * 1024) return true;
      toast.error(t("agent.attach.tooLarge", { name: f.name }));
      return false;
    }).map((file) => ({ file, key: `upload-${nextUploadKey.current++}` }));
    if (!batch.length) return;
    setAtts((a) => [...a, ...batch.map(({ file, key }) => ({ uploading: file.name || t("agent.attach.pastedImage"), key }))]);
    let id: string | null;
    try {
      id = await ensureConv();
    } catch (e) {
      if (!mounted.current || seq !== openSeq.current) return;
      setAtts((a) => a.filter((x) => !("key" in x && batch.some((f) => f.key === x.key))));
      toast.error((e as Error).message);
      return;
    }
    for (const { file: f, key } of batch) {
      if (!id || !mounted.current || seq !== openSeq.current) return;
      try {
        const meta = await agentApi.upload(id, f);
        if (!mounted.current || seq !== openSeq.current) return;
        setAtts((a) => a.map((x) => ("key" in x && x.key === key ? meta : x)));
      } catch (e) {
        if (!mounted.current || seq !== openSeq.current) return;
        setAtts((a) => a.filter((x) => !("key" in x && x.key === key)));
        toast.error(t("agent.attach.failed", { name: f.name }), { description: (e as Error).message });
      }
    }
  };

  const ready = atts.every((a) => !("uploading" in a));
  const replyTo = useCallback((excerpt: string) => {
    const clean = excerpt.trim();
    if (!clean) return;
    setQuote(clean);
    requestAnimationFrame(() => input.current?.focus());
  }, []);

  return {
    switchDraft, clearSideQuestion, nextUploadKey,
    forgetDraft: (id: string) => saved.current.delete(id),
    hasOtherDrafts: saved.current.size > (convId && saved.current.has(convId) ? 1 : 0),
    view: { text, setText, quote, setQuote, atts, setAtts, ready, addFiles, replyTo, input, fileInput },
  };
}
