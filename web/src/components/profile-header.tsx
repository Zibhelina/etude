// Settings → Profile. The same banner artwork and picker are also used in profile dialogs.
import { useEffect, useId, useRef, useState } from "react";
import { Image as ImageIcon, Pencil } from "lucide-react";
import { toast } from "sonner";
import { AvatarPic } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { openAvatarDialog, useAvatar, useMyName, type Avatar } from "@/lib/avatar";
import { BANNER_PRESETS, readBannerImage, sameBanner, saveBanner, uploadBannerImage, useBanner, type Banner } from "@/lib/banner";
import { useEtudeSrc } from "@/lib/local-url";
import { useNarrow } from "@/lib/device";
import type { AccountStatus } from "@/lib/account";
import { cn } from "@/lib/utils";

/** A banner being picked: saved kinds, or an image not uploaded yet (`blob`) or already in the media. */
type Draft = Banner | null | { kind: "image"; src: string; blob: Blob; y: number };
type Pattern = (typeof BANNER_PRESETS)[number]["pattern"];

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- drawing it

/** Sparkles as [x %, y %, size]: the prototype's ten, kept clear of the edges. */
const SPARKS: [number, number, number][] = [[10, 25, 3], [23, 66, 2], [35, 20, 2.5], [50, 53, 3.5], [63, 22, 2], [75, 74, 2.5], [88, 32, 3], [94, 78, 2], [17, 82, 2], [42, 80, 2]];

export function PatternSvg({ pattern, ink }: { pattern: Pattern; ink: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const common = { className: "pointer-events-none absolute inset-0 size-full", viewBox: "0 0 600 132", preserveAspectRatio: "xMidYMid slice", "aria-hidden": true } as const;
  // Sparkles and stars are placed in % of the box at a fixed size, so no box's shape crops them at its edge.
  if (pattern === "spark")
    return (
      <span aria-hidden className="pointer-events-none absolute inset-0" style={{ opacity: 0.55 }}>
        {SPARKS.map(([x, y, r], i) => (
          <svg key={i} viewBox="-1 -1 2 2" className="absolute" style={{ left: `${x}%`, top: `${y}%`, width: r * 4.8, height: r * 4.8, transform: "translate(-50%, -50%)" }}>
            <path d="M0 -1Q0 0 1 0Q0 0 0 1Q0 0 -1 0Q0 0 0 -1Z" fill={ink} />
          </svg>
        ))}
      </span>
    );
  if (pattern === "dots")
    return (
      <svg {...common} style={{ opacity: 0.55 }}>
        <defs>
          <pattern id={`d${id}`} width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="4" cy="4" r="2" fill={ink} />
          </pattern>
        </defs>
        <rect width="600" height="132" fill={`url(#d${id})`} opacity={0.9} />
      </svg>
    );
  if (pattern === "lines")
    return (
      <svg {...common} style={{ opacity: ink === "#fff" ? 0.28 : 0.13 }}>
        <defs>
          <pattern id={`l${id}`} width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <rect width="3" height="16" fill={ink} />
          </pattern>
        </defs>
        <rect width="600" height="132" fill={`url(#l${id})`} />
      </svg>
    );
  if (pattern === "waves")
    return (
      <svg {...common} fill="none" stroke={ink} strokeWidth={3} style={{ opacity: 0.5 }}>
        {[20, 50, 80, 110].map((y) => (
          <path key={y} d={`M0 ${y}q25-14 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0`} />
        ))}
      </svg>
    );
  if (pattern === "stars")
    return (
      <span aria-hidden className="pointer-events-none absolute inset-0">
        {Array.from({ length: 46 }, (_, i) => {
          const r = i % 5 ? 1 : 1.8;
          return <span key={i} className="absolute rounded-full" style={{ left: `${3 + ((i * 137) % 600) / 6.2}%`, top: `${8 + ((i * 71) % 132) / 1.57}%`, width: r * 2, height: r * 2, background: ink, opacity: 0.4 + (i % 3) * 0.2 }} />;
        })}
      </span>
    );
  return null;
}

/** "Match my picture": the characters' poster blue, an emoji's colour, a blurred copy of your photo, a soft green. */
function MatchArt({ avatar }: { avatar: Avatar | null }) {
  const photo = useEtudeSrc(avatar?.kind === "photo" ? `/media/${avatar.media}` : null);
  if (avatar?.kind === "photo")
    return (
      <div className="absolute inset-0 overflow-hidden bg-muted" data-banner-art="photo">
        {photo && <img src={photo} alt="" draggable={false} className="absolute -inset-[30px] size-[calc(100%+60px)] max-w-none object-cover opacity-90 [filter:blur(22px)_saturate(1.25)]" />}
      </div>
    );
  if (!avatar)
    return <div className="absolute inset-0 bg-[linear-gradient(120deg,color-mix(in_oklab,var(--primary)_16%,var(--card)),color-mix(in_oklab,var(--primary)_42%,var(--background)))] dark:bg-[linear-gradient(120deg,color-mix(in_oklab,var(--primary)_34%,var(--card)),color-mix(in_oklab,var(--primary)_62%,var(--background)))]" data-banner-art="initial" />;
  return (
    <div className="absolute inset-0" style={{ background: avatar.kind === "emoji" ? avatar.bg : "#3d5fb8" }} data-banner-art={avatar.kind}>
      <PatternSvg pattern="spark" ink="#fff" />
    </div>
  );
}

function ImageArt({ src, y }: { src: string | undefined; y: number }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-muted" data-banner-art="image">
      {src && <img src={src} alt="" draggable={false} data-banner-img className="pointer-events-none absolute inset-0 size-full object-cover select-none" style={{ objectPosition: `50% ${y}%` }} />}
    </div>
  );
}

function SavedImageArt({ media, y }: { media: string; y: number }) {
  const src = useEtudeSrc(`/media/${media}`);
  return <ImageArt src={src} y={y} />;
}

/** One banner, filling its box. */
export function BannerArt({ value, avatar }: { value: Draft; avatar: Avatar | null }) {
  if (!value) return <MatchArt avatar={avatar} />;
  if (value.kind === "image") return "blob" in value ? <ImageArt src={value.src} y={value.y} /> : <SavedImageArt media={value.media} y={value.y} />;
  const p = BANNER_PRESETS.find((x) => x.id === value.id) ?? BANNER_PRESETS[0];
  return (
    <div className="absolute inset-0" style={{ background: p.bg }} data-banner-art={`preset-${p.id}`}>
      <PatternSvg pattern={p.pattern} ink={p.ink} />
      {p.light && <span aria-hidden className="absolute inset-0 shadow-[inset_0_0_0_1px_var(--border)]" />}
    </div>
  );
}

/** What a banner looks like, as a key: two banners with the same key look the same. */
function artKey(v: Draft, avatar: Avatar | null): string {
  if (!v) return `match:${avatar ? JSON.stringify(avatar) : "initial"}`;
  if (v.kind === "image") return "blob" in v ? `draft:${v.src}` : `image:${v.media}`;
  return `preset:${v.id}`;
}

/**
 * Cross-fades to a new banner: the new one fades in over the old (~240 ms), then the old one goes. Only the art
 * changes; an image moving inside the same banner just moves. Reduced motion swaps at once.
 */
function BannerFade({ value, avatar, className }: { value: Draft; avatar: Avatar | null; className?: string }) {
  const key = artKey(value, avatar);
  const seq = useRef(0);
  const [layers, setLayers] = useState<{ key: string; n: number; value: Draft; avatar: Avatar | null; fresh: boolean }[]>(() => [{ key, n: 0, value, avatar, fresh: false }]);
  const top = layers[layers.length - 1];
  if (top.key !== key) {
    const next = { key, n: ++seq.current, value, avatar, fresh: true };
    setLayers(reduced() ? [{ ...next, fresh: false }] : [top, next]);
  } else if (top.value !== value || top.avatar !== avatar) {
    setLayers((ls) => ls.map((l, i) => (i === ls.length - 1 ? { ...l, value, avatar } : l)));
  }
  const done = (n: number) => setLayers((ls) => (ls[ls.length - 1].n === n ? [{ ...ls[ls.length - 1], fresh: false }] : ls));
  useEffect(() => {
    if (!top.fresh) return;
    const t = window.setTimeout(() => done(top.n), 400);
    return () => window.clearTimeout(t);
  }, [top.n, top.fresh]);
  return (
    <div className={cn("absolute inset-0 overflow-hidden", className)} data-banner>
      {layers.map((l) => (
        <div key={l.n} data-banner-layer className={cn("absolute inset-0", l.fresh && "bn-in")} onAnimationEnd={(e) => e.target === e.currentTarget && done(l.n)}>
          <BannerArt value={l.value} avatar={l.avatar} />
        </div>
      ))}
    </div>
  );
}

/** Profile is a destination, not a cover above every Settings screen. The shared
 * picture dialog edits the local name and picture together. */
export function ProfileHeader({ acct }: { acct: AccountStatus | null }) {
  const { t } = useI18n();
  const avatar = useAvatar();
  const banner = useBanner();
  const name = useMyName() || acct?.me?.displayName || acct?.me?.email || "";
  const letter = name.trim().charAt(0).toUpperCase();
  const [bannerOpen, setBannerOpen] = useState(false);
  return (
    <div data-profile-header>
      <button type="button" className="settings-profile-row" data-settings-row data-profile-picture onClick={openAvatarDialog}>
        <AvatarPic value={avatar} size={48} initial={letter || undefined} />
        <span className="min-w-0 flex-1">
          <span data-settings-title>{t("settings.profile.avatar.dialogTitle")}</span>
          <span className="block truncate text-sm font-normal text-muted-foreground" data-profile-name>{name || t("settings.profile.addYourName")}</span>
        </span>
        <Pencil className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <button type="button" className="settings-profile-row" data-settings-row data-banner-pill onClick={() => setBannerOpen(true)}>
        <span className="relative h-9 w-12 shrink-0 overflow-hidden rounded-[10px]" data-profile-cover>
          <BannerFade value={banner} avatar={avatar} />
        </span>
        <span className="flex-1" data-settings-title>{t("settings.profile.changeBanner")}</span>
        <Pencil className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <BannerDialog open={bannerOpen} onOpenChange={setBannerOpen} avatar={avatar} saved={banner} letter={letter} />
    </div>
  );
}

// ---------------------------------------------------------------- "Your banner"

function Tile({ on, onClick, label, children, wide, dashed, data }: { on: boolean; onClick(): void; label: string; children: React.ReactNode; wide?: boolean; dashed?: boolean; data?: Record<string, string> }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} onClick={onClick} {...data} className={cn("bn-tile relative h-[46px] rounded-[14px]", wide && "col-span-2", on && "is-on", dashed && "border-[1.5px] border-dashed border-foreground/25")}>
      <span className="absolute inset-0 overflow-hidden rounded-[14px] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.22)]">{children}</span>
    </button>
  );
}

export function BannerDialog({ open, onOpenChange, avatar, saved, letter }: { open: boolean; onOpenChange(o: boolean): void; avatar: Avatar | null; saved: Banner | null; letter: string }) {
  const { t } = useI18n();
  const phone = useNarrow();
  const [draft, setDraftState] = useState<Draft>(saved);
  // The last image you had here (saved or uploaded), so its tile can bring it back after trying a colour.
  const [image, setImage] = useState<Extract<Draft, { kind: "image" }> | null>(saved?.kind === "image" ? saved : null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const blobs = useRef<string[]>([]);
  useEffect(() => {
    if (!open) return;
    setDraftState(saved);
    setImage(saved?.kind === "image" ? saved : null);
  }, [open]);
  // Draft image URLs live until the dialog closes.
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(() => (blobs.current.forEach((u) => URL.revokeObjectURL(u)), (blobs.current = [])), 400);
    return () => window.clearTimeout(t);
  }, [open]);
  const setDraft = (d: Draft) => {
    setDraftState(d);
    if (d?.kind === "image") setImage(d);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const { blob, src } = await readBannerImage(f);
      blobs.current.push(src);
      setDraft({ kind: "image", src, blob, y: 50 });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const unchanged = draft?.kind === "image" && "blob" in draft ? false : sameBanner(draft as Banner | null, saved);
  const save = async () => {
    setBusy(true);
    try {
      let b: Banner | null = draft as Banner | null;
      if (draft?.kind === "image" && "blob" in draft) b = { kind: "image", media: await uploadBannerImage(draft.blob), y: draft.y };
      await saveBanner(b);
      toast.success(t("settings.profile.bannerSaved"));
      onOpenChange(false);
    } catch (e) {
      toast.error(t("settings.profile.bannerSaveFailed"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  // Dragging an image up or down sets where it sits.
  const drag = useRef<{ y0: number; s0: number; h: number } | null>(null);
  const isImage = draft?.kind === "image";
  const sameDraft = (d: Draft) => artKey(d, avatar) === artKey(draft, avatar);

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent data-banner-dialog className="flex max-h-[86dvh] sm:max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-[600px] sm:rounded-[24px] sm:p-0 sm:data-[state=closed]:slide-out-to-bottom-3 sm:data-[state=open]:slide-in-from-bottom-3">
        <div aria-hidden className="mx-auto mt-2 h-[5px] w-[38px] shrink-0 rounded-full bg-border desktop:hidden" />
        <div className="shrink-0 px-5 pt-[3px] pb-3 pr-12 sm:px-[22px] sm:pt-[14px] sm:pr-14">
          <DialogTitle className="score-serif text-[22px] leading-tight font-semibold">{t("settings.profile.bannerDialog.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("settings.profile.bannerDialog.description")}</DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 pb-1 sm:px-[22px]">
          <div
            data-banner-preview
            className={cn("relative mt-1 mb-[30px] h-[110px] touch-none rounded-[14px]", isImage && "cursor-ns-resize")}
            onPointerDown={(e) => {
              if (draft?.kind !== "image") return;
              drag.current = { y0: e.clientY, s0: draft.y, h: e.currentTarget.offsetHeight };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {}
            }}
            onPointerMove={(e) => {
              const g = drag.current;
              if (!g || draft?.kind !== "image") return;
              const y = Math.round(Math.max(0, Math.min(100, g.s0 - ((e.clientY - g.y0) / g.h) * 120)) * 10) / 10;
              if (y !== draft.y) setDraft({ ...draft, y });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          >
            <BannerFade value={draft} avatar={avatar} className="rounded-[14px]" />
            <span className="absolute -bottom-6 left-4 z-[1] rounded-full shadow-[0_0_0_4px_var(--background)]">
              <AvatarPic value={avatar} size={64} initial={letter || undefined} />
            </span>
            {isImage && <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-black/45 px-2.5 py-1 text-[12px] font-semibold text-white" data-banner-drag>{t("settings.profile.bannerDialog.dragToMove")}</span>}
          </div>

          <div className="score-kicker mb-2">{t("settings.profile.bannerDialog.fromPicture")}</div>
          <div role="radiogroup" aria-label={t("settings.profile.bannerDialog.fromPicture")} className={cn("grid gap-2.5", phone ? "grid-cols-3" : "grid-cols-6")}>
            <Tile on={sameDraft(null)} onClick={() => setDraft(null)} label={t("settings.profile.bannerDialog.matchPicture")} wide data={{ "data-banner-tile": "match" }}>
              <MatchArt avatar={avatar} />
              <span aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,rgb(0_0_0/0.35)_0%,rgb(0_0_0/0.24)_28%,rgb(0_0_0/0.11)_55%,rgb(0_0_0/0.03)_80%,transparent_100%)]" />
              <span className="absolute inset-y-0 left-2 flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.4)]">
                <span className="rounded-full shadow-[0_0_0_1.5px_rgb(255_255_255/0.85)]"><AvatarPic value={avatar} size={24} initial={letter || undefined} /></span>
                {t("settings.profile.bannerDialog.matchPicture")}
              </span>
            </Tile>
          </div>

          <div className="score-kicker mt-[18px] mb-2">{t("settings.profile.bannerDialog.coloursPatterns")}</div>
          <div role="radiogroup" aria-label={t("settings.profile.bannerDialog.coloursPatterns")} className={cn("grid gap-2.5", phone ? "grid-cols-3" : "grid-cols-6")}>
            {BANNER_PRESETS.map((p) => {
              const v: Banner = { kind: "preset", id: p.id };
              return (
                <Tile key={p.id} on={sameDraft(v)} onClick={() => setDraft(v)} label={p.id} data={{ "data-banner-tile": p.id }}>
                  <BannerArt value={v} avatar={avatar} />
                </Tile>
              );
            })}
          </div>

          <div className="score-kicker mt-[18px] mb-2 flex items-center gap-3">
            <span>{t("settings.profile.bannerDialog.yourOwnImage")}</span>
            {image && (
              <button type="button" onClick={() => file.current?.click()} className="text-[12px] font-semibold tracking-normal text-primary normal-case hover:underline" data-banner-replace>
                {t("settings.profile.chooseAnother")}
              </button>
            )}
          </div>
          <div className={cn("grid gap-2.5 pb-1", phone ? "grid-cols-3" : "grid-cols-6")}>
            <input ref={file} type="file" accept="image/*" hidden aria-label={t("settings.profile.bannerDialog.imageAria")} data-banner-file onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ""))} />
            {image ? (
              <Tile on={isImage} onClick={() => (isImage ? file.current?.click() : setDraft(image))} label={t("settings.profile.bannerDialog.yourImage")} wide data={{ "data-banner-tile": "image" }}>
                <BannerArt value={image} avatar={avatar} />
              </Tile>
            ) : (
              <Tile on={false} onClick={() => file.current?.click()} label={t("settings.profile.bannerDialog.uploadImage")} wide dashed data={{ "data-banner-tile": "upload" }}>
                <span className="absolute inset-0 flex items-center justify-center gap-2 text-[13.5px] font-semibold text-muted-foreground">
                  <ImageIcon className="size-4" /> {t("settings.profile.bannerDialog.uploadImage")}
                </span>
              </Tile>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-4 pb-4 sm:px-[22px] sm:pb-[22px]">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{t("settings.common.cancel")}</Button>
          <Button onClick={() => void save()} disabled={busy || unchanged} data-banner-save>{busy ? t("settings.common.saving") : t("settings.common.save")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
