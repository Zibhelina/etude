import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye } from "lucide-react";
import { toast } from "sonner";
import { t, useI18n } from "@/lib/i18n";
import { CardPreview } from "@/components/card-preview";
import { api, type CardType, type MarketEntry, type MarketFile } from "@/lib/api";

/** Loads a card type's full file on demand for the phone detail page's interactive demo. */
export function PhoneTypePreviewLoader({ entry }: { entry: MarketEntry }) {
  const [file, setFile] = useState<MarketFile | null>(null);
  useEffect(() => {
    let live = true;
    api
      .marketEntry(entry.kind, entry.id)
      .then((f) => live && setFile(f))
      .catch((e) => toast.error(t("market.detail.loadTypeFailed"), { description: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [entry.kind, entry.id]);
  return <TypePreview file={file} />;
}

/** The type's first example card, running for real: try it before installing. */
export function TypePreview({ file }: { file: MarketFile | null }) {
  const { t } = useI18n();
  const def: CardType | undefined = file?.content.types?.[0];
  const sample = useMemo(() => file?.content.items?.find((i) => i.type === def?.id)?.fields ?? {}, [file, def?.id]);
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!def) return;
    api.frameHtml(def).then((r) => setHtml(r.html)).catch((e) => setErr((e as Error).message));
  }, [def]);
  const load = useCallback(async (seed: number, face: string) => {
    if (!def) return null;
    const r = await api.previewType(def, sample, { seed, face });
    if (!r.view) throw new Error(r.errors.join("\n"));
    return { view: r.view, key: r.key ?? {}, seed: r.seed ?? seed };
  }, [def, sample]);
  const grade = useCallback(async (answer: unknown, d: { seed: number }) => {
    if (!def) return null;
    const r = await api.previewType(def, sample, { seed: d.seed, answer });
    return r.grade ?? null;
  }, [def, sample]);
  if (err) return <div className="mk-callout text-destructive" role="alert">{err}</div>;
  if (!def || !html) return <div className="et-shimmer h-72 rounded-[18px]" />;
  return (
    <div data-type-preview>
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Eye className="size-3.5" /> {t("market.detail.typePreviewNote")}</div>
      <CardPreview html={html} version={`market:${def.id}`} load={load} faces={def.faces} generated={!!def.prepare} grade={def.grader.kind === "script" || def.grader.kind === "hybrid" ? grade : undefined} />
    </div>
  );
}
