// Page appearance: width, font and size choices, and the cover picture.
import { useEffect, useRef } from "react";
import { ImagePlus } from "lucide-react";
import { PatternSvg } from "@/components/profile-header";
import { Action } from "@/components/ui/workspace";
import { followPointer, type PointerSpot } from "@/editor/database/pointer-drag";
import type { NoteLook } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";

export const WIDTHS: [NonNullable<NoteLook["width"]>, string][] = [["normal", "notes.view.widthNormal"], ["wide", "notes.view.widthWide"], ["full", "notes.view.widthFull"]];
export const PAGE_FONTS: [NonNullable<NoteLook["font"]>, string][] = [["sans", "notes.view.fontSans"], ["serif", "notes.view.fontSerif"], ["mono", "notes.view.fontMono"]];
export const PAGE_SIZES: [NonNullable<NoteLook["size"]>, string][] = [["small", "notes.view.sizeSmall"], ["normal", "notes.view.sizeNormal"], ["large", "notes.view.sizeLarge"]];

export function CoverArt({ cover }: { cover: NonNullable<NoteLook["cover"]> }) {
  const src = useEtudeSrc(cover.kind === "image" ? `/media/${cover.media}` : null);
  if (cover.kind === "image")
    return <div className="absolute inset-0 bg-muted">{src && <img src={src} alt="" draggable={false} className="size-full object-cover select-none" style={{ objectPosition: `50% ${cover.y}%` }} />}</div>;
  const p = BANNER_PRESETS.find((x) => x.id === cover.id) ?? BANNER_PRESETS[0];
  return (
    <div className="absolute inset-0" style={{ background: p.bg }}>
      <PatternSvg pattern={p.pattern} ink={p.ink} />
    </div>
  );
}

export function CoverPicker({ onPick, onUpload, onRemove, hasCover }: { onPick(id: string): void; onUpload(f: File): void; onRemove?(): void; hasCover: boolean }) {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex w-[19rem] flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {BANNER_PRESETS.map((p) => (
          <button key={p.id} type="button" aria-label={t("notes.view.coverPresetAria", { name: p.id })} title={p.id} onClick={() => onPick(p.id)} className="relative h-12 overflow-hidden rounded-[8px] ring-1 ring-border transition-transform hover:scale-[1.04]">
            <CoverArt cover={{ kind: "preset", id: p.id }} />
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Action variant="outline" onClick={() => file.current?.click()} className="flex-1 justify-center gap-2">
          <ImagePlus className="size-4" /> {t("notes.view.uploadPicture")}
        </Action>
        {hasCover && onRemove && (
          <Action variant="ghost" onClick={onRemove} className="text-muted-foreground hover:text-foreground">{t("notes.view.removeCover")}</Action>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => (e.target.files?.[0] && onUpload(e.target.files[0]), (e.target.value = ""))} />
    </div>
  );
}

/** Drag the cover picture up or down to frame it; it saves when you let go. */
export function useCoverDrag(cover: NoteLook["cover"], onY: (y: number, done: boolean) => void) {
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanupRef.current?.(), []);
  return (e: React.PointerEvent<HTMLDivElement>) => {
    if (cover?.kind !== "image" || e.button !== 0) return;
    const el = e.currentTarget;
    const h = el.getBoundingClientRect().height;
    if (h <= 0) return;
    cleanupRef.current?.();
    const y0 = e.clientY;
    const start = cover.y;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    const at = (spot: PointerSpot) => Math.max(0, Math.min(100, start - ((spot.y - y0) / h) * 100));
    cleanupRef.current = followPointer(el, e, (spot) => onY(at(spot), false), (spot) => {
      cleanupRef.current = null;
      if (spot) onY(at(spot), true);
      else onY(start, false);
    });
  };
}
