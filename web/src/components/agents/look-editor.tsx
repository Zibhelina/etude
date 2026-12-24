import { useEffect, useRef, useState } from "react";
import { Check, Film, ImageMinus, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { AgentAvatar } from "@/components/agent-avatar";
import { PhotoPanel, readPhoto, savePhoto, type PhotoDraft } from "@/components/avatar";
import { api } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { mediaUrl, profilesApi, type ProfileView } from "@/lib/agent-profiles";
import { usePhone } from "@/lib/phone";
import { CLIP_FILE_NAMES, CLIP_NAMES, clipProblem, type AgentClips, type ClipName, type ClipRef } from "../../../../src/core/agent-profiles.ts";
import { ProfileClips, clipsOk } from "@/components/minimi-clips";
import { run } from "./run.ts";

const CLIP_LABEL_KEY: Record<ClipName, string> = {
  read: "settings.agents.look.clip.read",
  lookUp: "settings.agents.look.clip.lookUp",
  look: "settings.agents.look.clip.look",
  lookDown: "settings.agents.look.clip.lookDown",
};
const CLIP_HINT_KEY: Record<ClipName, string> = {
  read: "settings.agents.look.clipHint.read",
  lookUp: "settings.agents.look.clipHint.lookUp",
  look: "settings.agents.look.clipHint.look",
  lookDown: "settings.agents.look.clipHint.lookDown",
};

/** Picture, body and animation, each saved as soon as it's picked. */
export function LookEditor({ p }: { p: ProfileView }) {
  const phone = usePhone();
  const { t } = useI18n();
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [clips, setClips] = useState<Partial<AgentClips>>(p.clips ?? {});
  useEffect(() => setClips(p.clips ?? {}), [JSON.stringify(p.clips)]);
  const avatarInput = useRef<HTMLInputElement>(null);
  const bodyInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const bodyPicture = !!p.body && p.body !== "minimi";
  const edit = async (patch: Parameters<typeof profilesApi.edit>[1], done: string) => {
    setBusy(true);
    await run(() => profilesApi.edit(p.id, patch), done);
    setBusy(false);
  };
  const pickAvatar = async (f: File | undefined) => {
    if (!f) return;
    try {
      setDraft(await readPhoto(f));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const useDraft = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const saved = await savePhoto(draft);
      if (saved.kind === "photo") await profilesApi.edit(p.id, { avatar: saved.media });
      toast.success(t("settings.agents.look.pictureSaved"));
      setDraft(null);
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const pickBody = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|webp)$/.test(f.type) && !/\.(png|webp)$/i.test(f.name)) return toast.error(t("settings.agents.look.bodyFormatError"));
    setBusy(true);
    try {
      const m = await api.uploadMedia(f);
      await profilesApi.edit(p.id, { body: m.file });
      toast.success(t("settings.agents.look.bodySaved"));
    } catch (e) {
      toast.error(t("settings.agents.look.uploadFailed"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const pickBanner = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast.error(t("settings.agents.look.bannerFormatError"));
    setBusy(true);
    try {
      const m = await api.uploadMedia(f);
      await profilesApi.edit(p.id, { banner: m.file });
      toast.success(t("settings.agents.look.bannerSaved"));
    } catch (e) {
      toast.error(t("settings.agents.look.uploadFailed"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const onClips = (next: Partial<AgentClips>) => {
    setClips(next);
    const set = CLIP_NAMES.filter((k) => next[k]);
    if (set.length === CLIP_NAMES.length) void edit({ clips: next as AgentClips }, t("settings.agents.look.animationSaved"));
    else if (!set.length && p.clips) void edit({ clips: null }, t("settings.agents.look.animationRemoved"));
  };

  return (
    <div className="flex flex-col gap-5 px-4 pt-1 pb-4 sm:px-5" data-agent-look>
      {draft ? (
        <div className="flex flex-col items-center gap-3" data-agent-crop>
          <PhotoPanel draft={draft} onDraft={setDraft} saved={null} onRemove={() => setDraft(null)} />
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(null)}>
              {t("settings.common.cancel")}
            </Button>
            <Button size="sm" disabled={busy} onClick={useDraft} data-agent-crop-save>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t("settings.agents.look.usePicture")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
          <Field label={t("settings.agents.look.pictureLabel")}>
            <div className="flex items-center gap-3">
              <AgentAvatar profile={p} size={64} />
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => avatarInput.current?.click()} data-agent-avatar-upload>
                  <Upload className="size-3.5" />
                  {t("settings.agents.look.upload")}
                </Button>
                <div className="flex gap-1">
                  {p.avatar && p.avatar !== "minimi" && (
                    <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ avatar: null }, t("settings.common.saved"))}>
                      <ImageMinus className="size-3.5" />
                      {t("settings.agents.look.letter")}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <input ref={avatarInput} type="file" accept="image/*" hidden aria-label={t("settings.agents.look.pictureFileAria")} onChange={(e) => (void pickAvatar(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
          {!phone && (
          <Field label={t("settings.agents.look.bodyLabel")} hint={p.body ? t("settings.agents.look.bodyHintSet") : t("settings.agents.look.bodyHintNone")}>
            <div className="flex items-end gap-3">
              <div className="agent-body-well grid h-[124px] w-[84px] place-items-end overflow-hidden rounded-xl" data-agent-body-preview>
                {p.body && p.body !== "minimi" ? (
                  <EtudeImg src={mediaUrl(p.body)} alt="" className="size-full object-contain object-bottom" />
                ) : null}
              </div>
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => bodyInput.current?.click()} data-agent-body-upload>
                  <Upload className="size-3.5" />
                  PNG
                </Button>
                {p.body && p.body !== "minimi" && (
                  <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ body: null }, t("settings.common.saved"))}>
                    <ImageMinus className="size-3.5" />
                    {t("settings.common.none")}
                  </Button>
                )}
              </div>
            </div>
            <input ref={bodyInput} type="file" accept="image/png,image/webp" hidden aria-label={t("settings.agents.look.bodyFileAria")} onChange={(e) => (void pickBody(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
          )}
          <Field label={t("settings.agents.look.bannerLabel")} hint={p.banner ? t("settings.agents.look.bannerHintSet") : t("settings.agents.look.bannerHintNone")}>
            <div className="flex items-end gap-3">
              <div className="agent-body-well grid h-[84px] w-[200px] place-items-center overflow-hidden rounded-xl" data-agent-banner-preview>
                {p.banner ? <EtudeImg src={mediaUrl(p.banner)} alt="" className="size-full object-cover" /> : null}
              </div>
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => bannerInput.current?.click()} data-agent-banner-upload>
                  <Upload className="size-3.5" />
                  {t("settings.agents.look.upload")}
                </Button>
                {p.banner && (
                  <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ banner: null }, t("settings.common.saved"))}>
                    <ImageMinus className="size-3.5" />
                    {t("settings.common.none")}
                  </Button>
                )}
              </div>
            </div>
            <input ref={bannerInput} type="file" accept="image/*" hidden aria-label={t("settings.agents.look.bannerFileAria")} onChange={(e) => (void pickBanner(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
        </div>
      )}
      {!draft && bodyPicture && <AnimationField clips={clips} poster={p.body!} onClips={onClips} busy={busy} />}
    </div>
  );
}

/** Which clip and height a file is, from its name: read-loop-248.webm, look-up-533.webm, look-loop.webm… */
function clipOf(name: string): { k: ClipName; h: "248" | "533" | null } | null {
  const n = name.toLowerCase().replace(/\.webm$/, "");
  for (const k of CLIP_NAMES) {
    const base = CLIP_FILE_NAMES[k];
    if (n === base) return { k, h: null };
    const m = n.match(new RegExp(`^${base}-(248|533)$`));
    if (m) return { k, h: m[1] as "248" | "533" };
  }
  return null;
}

/**
 * The body's animation: four slots (reading, looking up, looking at you, looking down), each one WebM or the two
 * sizes Minimi's come in (pick both files at once). "Choose all…" takes a folder's eight files and sorts them by
 * name. The preview plays them as the corner will: hover it to make the body look up.
 */
function AnimationField({ clips, poster, onClips, busy }: { clips: Partial<AgentClips>; poster: string; onClips(c: Partial<AgentClips>): void; busy: boolean }) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState<ClipName | "all" | null>(null);
  const [hover, setHover] = useState(false);
  const one = useRef<HTMLInputElement>(null);
  const all = useRef<HTMLInputElement>(null);
  const slot = useRef<ClipName>("read");
  const complete = CLIP_NAMES.every((k) => clips[k]);
  const playable = clipsOk();

  const upload = async (f: File) => {
    const why = clipProblem(new Uint8Array(await f.arrayBuffer()));
    if (why) throw new Error(`${f.name}: ${why}`);
    return (await api.uploadMedia(f)).file;
  };
  /** Files for one clip: one WebM, or two (the smaller and bigger sizes, by name or by file size). */
  const refFor = async (files: File[]): Promise<ClipRef> => {
    if (files.length === 1) return upload(files[0]);
    const named = (h: string) => files.find((f) => clipOf(f.name)?.h === h);
    const [small, big] = named("248") && named("533") ? [named("248")!, named("533")!] : [...files].sort((a, b) => a.size - b.size);
    return { "248": await upload(small), "533": await upload(big) };
  };
  const pickOne = async (list: FileList | null) => {
    const files = [...(list ?? [])].slice(0, 2);
    if (!files.length) return;
    const k = slot.current;
    setUploading(k);
    try {
      onClips({ ...clips, [k]: await refFor(files) });
    } catch (e) {
      toast.error(t("settings.agents.look.addClipFailed"), {
        description: (e as Error).message,
      });
    } finally {
      setUploading(null);
    }
  };
  const pickAll = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    const by = new Map<ClipName, File[]>();
    for (const f of files) {
      const c = clipOf(f.name);
      if (c) by.set(c.k, [...(by.get(c.k) ?? []), f]);
    }
    if (!by.size)
      return toast.error(t("settings.agents.look.clipNamesMismatch"), {
        description: "read-loop, look-up, look-loop, look-down (-248/-533).webm",
      });
    setUploading("all");
    try {
      const next = { ...clips };
      for (const [k, fs] of by) next[k] = await refFor(fs.slice(0, 2));
      onClips(next);
      const left = CLIP_NAMES.filter((k) => !next[k]);
      if (left.length) toast(t("settings.agents.look.stillMissingClips", { clips: left.map((k) => t(CLIP_LABEL_KEY[k])).join(", ") }));
    } catch (e) {
      toast.error(t("settings.agents.look.addClipsFailed"), {
        description: (e as Error).message,
      });
    } finally {
      setUploading(null);
    }
  };

  return (
    <Field
      label={t("settings.agents.look.animationLabel")}
      hint={
        complete
          ? playable
            ? t("settings.agents.look.animationHintPlayable")
            : t("settings.agents.look.animationHintFallback")
          : t("settings.agents.look.animationHintEmpty")
      }
    >
      <div className="flex flex-col gap-3 @[30rem]/agent:flex-row @[30rem]/agent:items-start" data-agent-animation>
        <div
          className="minimi agent-body-well relative h-[124px] w-[84px] shrink-0 self-start overflow-hidden rounded-xl transform-none!"
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
          data-agent-clip-preview
        >
          <div className="minimi-btn relative size-full">
            {complete ? (
              <ProfileClips clips={clips as AgentClips} poster={poster} attention={hover} />
            ) : (
              <EtudeImg src={mediaUrl(poster)} alt="" className="size-full object-contain object-bottom opacity-50" />
            )}
          </div>
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-1">
          <ul className="flex flex-col">
            {CLIP_NAMES.map((k) => (
              <li key={k} className="flex min-h-8 items-center gap-2 py-1 text-[13px] @[30rem]/agent:py-0.5" data-clip-slot={k}>
                {clips[k] ? <Check className="size-3.5 shrink-0 text-primary" aria-label={t("settings.agents.look.clipAddedAria")} /> : <Film className="size-3.5 shrink-0 text-muted-foreground opacity-60" aria-hidden />}
                {/* One line on a wide card; on a narrow one what the clip does goes under its name. */}
                <span className="min-w-0 flex-1 @[30rem]/agent:truncate">
                  {t(CLIP_LABEL_KEY[k])} <span className="block text-[12px] text-muted-foreground @[30rem]/agent:inline @[30rem]/agent:text-[13px]"><span className="hidden @[30rem]/agent:inline">· </span>{t(CLIP_HINT_KEY[k])}</span>
                </span>
                {uploading === k ? (
                  <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[12.5px]"
                    disabled={busy || !!uploading}
                    onClick={() => {
                      slot.current = k;
                      one.current?.click();
                    }}
                  >
                    {clips[k] ? t("settings.agents.look.clipReplace") : t("settings.agents.look.clipAdd")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy || !!uploading} onClick={() => all.current?.click()} data-agent-clips-all>
              {uploading === "all" ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
              {t("settings.agents.look.chooseAll")}
            </Button>
            {CLIP_NAMES.some((k) => clips[k]) && (
              <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-[12.5px]" disabled={busy || !!uploading} onClick={() => onClips({})}>
                <X className="size-3.5" />
                {t("settings.common.remove")}
              </Button>
            )}
          </div>
        </div>
        <input ref={one} type="file" accept="video/webm,.webm" multiple hidden aria-label={t("settings.agents.look.clipFileAria")} onChange={(e) => (void pickOne(e.target.files), (e.target.value = ""))} />
        <input ref={all} type="file" accept="video/webm,.webm" multiple hidden aria-label={t("settings.agents.look.clipFilesAria")} data-agent-clips-input onChange={(e) => (void pickAll(e.target.files), (e.target.value = ""))} />
      </div>
    </Field>
  );
}
