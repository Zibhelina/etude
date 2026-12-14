import { memo, useState } from "react";
import { FileText, ImageIcon, Loader2, Package, X } from "lucide-react";
import { Zoom } from "@/components/agent-rich";
import { agentApi, type Attachment } from "@/lib/agent";
import { useI18n } from "@/lib/i18n";
import { EtudeImg } from "@/lib/local-url";
import { fmtBytes } from "./helpers";

export const AttachmentChip = memo(function AttachmentChip({ a, conv, onRemove }: { a: Attachment | { uploading: string; key: string }; conv?: string; onRemove?(): void }) {
  const { t, fmtNumber } = useI18n();
  const [zoom, setZoom] = useState(false);
  if ("uploading" in a)
    return (
      <span className="flex h-7 max-w-full items-center gap-1.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-2.5 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        <span className="truncate">{a.uploading}</span>
      </span>
    );
  const Icon = a.kind === "image" ? ImageIcon : a.kind === "anki" ? Package : FileText;
  const src = conv ? agentApi.attachmentUrl(conv, a.id) : null;
  // A picture shows itself: a thumbnail that opens full size, before sending and after.
  if (a.kind === "image" && src)
    return (
      <span data-agent-att="image" className="relative block size-16 shrink-0" title={a.name}>
        <button type="button" onClick={() => setZoom(true)} aria-label={t("agent.attach.previewAria", { name: a.name })} className="block size-full cursor-zoom-in overflow-hidden rounded-xl border bg-background outline-ring focus-visible:outline-2">
          <EtudeImg src={src} alt="" className="size-full object-cover" />
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={t("agent.attach.removeAria", { name: a.name })} className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground hover:text-foreground pointer-coarse:size-6">
            <X className="size-3" />
          </button>
        )}
        <Zoom open={zoom} src={src} alt={a.name} onClose={() => setZoom(false)} />
      </span>
    );
  return (
    <span className="flex h-7 max-w-full items-center gap-1.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] pr-1.5 pl-2.5 text-xs" title={a.name}>
      <Icon className="size-3.5 text-muted-foreground" />
      {a.kind === "pdf" && src ? (
        <a href={src} target="_blank" rel="noopener noreferrer" className="max-w-40 truncate hover:underline">{a.name}</a>
      ) : (
        <span className="max-w-40 truncate">{a.name}</span>
      )}
      <span className="text-muted-foreground">{a.pages ? t("agent.attach.pagesShort", { count: a.pages, n: fmtNumber(a.pages) }) : fmtBytes(a.bytes)}</span>
      {onRemove ? (
        <button onClick={onRemove} aria-label={t("agent.attach.removeAria", { name: a.name })} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
          <X className="size-3" />
        </button>
      ) : (
        <span className="w-1" />
      )}
    </span>
  );
});
