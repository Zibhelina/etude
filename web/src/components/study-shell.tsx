// The study screen's fixed shell (Etude 3), shared by Study and Watch: the header, the card on its stage,
// the result layer (verdict, Minimi's feedback, the follow-up chat) and the bottom strip whose one main
// button changes its verb. Styles are the `st-*` block in index.css.
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Bold, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Code2, Eye, List, Loader2, Mic, Paperclip, Pencil, Plus, SendHorizontal, Sigma, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Markdown } from "@/components/markdown";
import { ChatGptReauthNotice, isChatGptReauthError } from "@/components/settings-chatgpt";
import { useReadableOn } from "@/components/agent/message-list";
import { api, humanInterval, type Rating, type StudyCard, type TypeSummary } from "@/lib/api";
import { t, useI18n } from "@/lib/i18n";
import { builtinTypeName } from "@/components/type-editor/starter";
import { cn } from "@/lib/utils";
import type { CardFrameHandle, CardResult, DockField } from "@/components/card-frame";
import { faceSrc, minimiFaceId, useMinimiFace } from "@/lib/minimi-face";
import sitBlink from "@/assets/minimi/sit-up-blink.webp";
import sitLeft from "@/assets/minimi/sit-up-L.webp";
import sitLegL from "@/assets/minimi/sit-legL.webp";
import sitLegR from "@/assets/minimi/sit-legR.webp";
import sitNeutral from "@/assets/minimi/sit-up-n.webp";
import sitRight from "@/assets/minimi/sit-up-R.webp";
import { useHolidayArt } from "@/lib/holiday";
import { isPhone } from "@/lib/device";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { useDictation } from "@/pages/study/use-dictation";
import "@/pages/phone-decks-rework.css";
import "@/pages/study/study-phone.css";

/** Translate only unchanged built-in types; custom and edited type identifiers stay as they are. */
export function useStudyTypeLabel() {
  const { locale, t: translate } = useI18n();
  const [types, setTypes] = useState<TypeSummary[]>([]);
  useEffect(() => {
    if (locale === "en") return;
    let alive = true;
    api.types().then((items) => { if (alive) setTypes(items); }).catch(() => {});
    return () => { alive = false; };
  }, [locale]);
  return (id: string) => {
    if (locale === "en") return id;
    const type = types.find((item) => item.id === id);
    return type && type.builtin && !type.edited ? builtinTypeName(type, translate) : id;
  };
}

/** The face Minimi wears right now (a snapshot; components that need live updates use useMinimiFace). */
export const minimiFace = () => faceSrc(minimiFaceId());
export const reducedMotion = () => prefersReducedMotion();
export const modKey = () => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl");

/** Where the card sits below what you're studying: the card's deck with the studied deck's path removed.
 *  Studying "University::Networking", a card in "University::Networking::Week 1::01 Delay" gives ["Week 1", "01 Delay"];
 *  studying everything (or a search) gives the whole path. */
export function crumbPath(cardDeck: string | undefined, scopeDeck?: string): string[] {
  if (!cardDeck) return [];
  const parts = cardDeck.split("::");
  if (!scopeDeck) return parts;
  const base = scopeDeck.split("::");
  const inside = base.every((b, i) => parts[i] === b);
  return inside ? parts.slice(base.length) : parts;
}

/** Splits a translated string at a `\0` sentinel so one interpolated slot can render as React JSX. */
export function splitSlot(text: string, node: ReactNode): ReactNode {
  const i = text.indexOf("\0");
  if (i === -1) return text;
  return (
    <>
      {text.slice(0, i)}
      {node}
      {text.slice(i + 1)}
    </>
  );
}

const RATING_KEY: Record<Rating, string> = {
  1: "study.rating.again",
  2: "study.rating.hard",
  3: "study.rating.good",
  4: "study.rating.easy",
};

export function ratingLabel(r: Rating): string {
  return t(RATING_KEY[r]);
}

/** "Etude Showcase › Week 1 › Recall": the studied deck as the back button, the card's subdeck path beside it.
 *  On phones, simplifies into a clutter-free Liquid Glass bar: circular back, centered leaf deck + tally, right capsule, hairline progress. */
export function StudyTop({
  title,
  crumb,
  onBack,
  backLabel,
  phoneMeta,
  progress,
  transparent,
  children,
}: {
  title: string;
  crumb?: string[];
  onBack(): void;
  backLabel?: string;
  phoneMeta?: ReactNode;
  progress?: number;
  transparent?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  if (isPhone()) {
    const label = crumb?.length ? crumb[crumb.length - 1] : title;
    return (
      <header className={cn("st-top st-top-phone", transparent && "is-transparent")}>
        <button
          type="button"
          className="m-glass-btn relative z-[1] shrink-0"
          onClick={() => {
            haptic("light");
            onBack();
          }}
          title={backLabel ?? t("study.backToLibrary")}
          aria-label={backLabel ?? t("study.backAria", { title })}
        >
          <ChevronLeft className="size-[21px]" strokeWidth={2} />
        </button>
        <div className="pointer-events-none absolute left-1/2 top-[env(safe-area-inset-top)] bottom-0 flex max-w-[calc(100%-192px)] -translate-x-1/2 flex-col items-center justify-center px-1 text-center">
          <span className="max-w-full truncate text-[15px] leading-tight font-semibold tracking-[-0.015em] text-foreground">
            {label}
          </span>
          {phoneMeta && <div className="mt-0.5 flex items-center justify-center">{phoneMeta}</div>}
        </div>
        <div className="relative z-[1] flex shrink-0 items-center gap-1.5">{children}</div>
        {!transparent && typeof progress === "number" && (
          <div className="st-phone-prog" aria-hidden>
            <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress))})` }} />
          </div>
        )}
      </header>
    );
  }
  return (
    <header className="st-top">
      <button className="st-back" onClick={onBack} title={backLabel ?? t("study.backToLibrary")} aria-label={backLabel ?? t("study.backAria", { title })}>
        <ChevronLeft className="size-4" strokeWidth={2} />
        <span>{title}</span>
      </button>
      {!!crumb?.length && (
        <span className="st-crumb max-md:hidden" title={crumb.join(" › ")}>
          {crumb.length > 1 && (
            <span className="st-crumb-seg st-crumb-more" aria-hidden>
              <ChevronRight className="st-crumb-sep" strokeWidth={1.8} />
              <span className="st-crumb-txt">…</span>
            </span>
          )}
          {crumb.map((c, i) => (
            <span key={i} className={cn("st-crumb-seg", i === crumb.length - 1 && "st-crumb-last")}>
              <ChevronRight className="st-crumb-sep" strokeWidth={1.8} aria-hidden />
              <span className="st-crumb-txt">{c}</span>
            </span>
          ))}
        </span>
      )}
      <div className="flex-1" />
      {children}
    </header>
  );
}

export function Track({ value }: { value: number }) {
  return (
    <span className="st-track max-md:hidden" aria-hidden>
      <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </span>
  );
}

export function IconButton({ label, onClick, disabled, children, className, ...rest }: { label: string; onClick?(): void; disabled?: boolean; children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={cn("st-ib", className)} onClick={onClick} disabled={disabled} aria-label={label} title={rest.title ?? label}>
      {children}
    </button>
  );
}

/** Which side of a self-graded card faces you: the question, turning over, or the answer (settled). */
export type FlipSide = "front" | "turning" | "back";

/** The card's place on the stage. Self-graded cards sit on paper with the deck behind them; with a `back`
 *  they're two-faced, and `flip` turns them over to it. */
export const CardStage = forwardRef<HTMLDivElement, { paper: boolean; eyebrow?: ReactNode; aside?: ReactNode; enter?: boolean; style?: React.CSSProperties; className?: string; children: ReactNode; back?: ReactNode; flip?: FlipSide }>(function CardStage(
  { paper, eyebrow, aside, enter = true, style, className, children, back, flip = "front" },
  ref,
) {
  const head = (eyebrow || aside) && (
    <div className="flex items-center justify-between gap-3">
      <div className="st-eyebrow">{eyebrow}</div>
      {aside}
    </div>
  );
  if (!paper) {
    return (
      <div ref={ref} style={style} className={cn("st-bare-card flex flex-col gap-4", enter && "st-in", className)}>
        {head}
        <div className="st-frame">{children}</div>
      </div>
    );
  }
  return (
    <div ref={ref} style={style} className={cn("st-stack", enter && "st-in", className)}>
      <div className="st-sheet s1" />
      <div className="st-sheet s2" />
      <div className={cn("st-flip", flip !== "front" && "flipped", flip === "back" && "settled")} data-paper>
        <div className="st-paper st-face" inert={flip === "back" || undefined}>
          {head && <div className="st-head">{head}</div>}
          <div className="st-frame">{children}</div>
        </div>
        {back && (
          <div className="st-paper st-face st-backface" inert={flip !== "back" || undefined} aria-hidden={flip !== "back" || undefined}>
            {head && <div className="st-head">{head}</div>}
            <div className="st-frame">{back}</div>
          </div>
        )}
      </div>
    </div>
  );
});

/** "NEW · BASIC · VARIANT": a dot-separated eyebrow; the first item is ink, the rest muted. */
export function Eyebrow({ items }: { items: { text: string; strong?: boolean; hl?: boolean; title?: string }[] }) {
  return (
    <>
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-2" title={it.title}>
          {i > 0 && <span aria-hidden>·</span>}
          {it.strong ? <b>{it.text}</b> : <span className={it.hl ? "hl" : undefined}>{it.text}</span>}
        </span>
      ))}
    </>
  );
}

export function cardEyebrow(card: StudyCard, extra: { ahead?: boolean; practice?: boolean; variant?: boolean; typeLabel?: string } = {}) {
  const items: { text: string; strong?: boolean; hl?: boolean; title?: string }[] = [];
  if (card.state === 0) items.push({ text: t("study.eyebrow.new"), strong: true });
  items.push({ text: extra.typeLabel ?? card.type });
  if (card.scheduler.id !== "fsrs") items.push({ text: card.scheduler.name });
  if (card.generated && extra.variant !== false) items.push({ text: t("study.eyebrow.variant"), title: t("study.eyebrow.variantTitle") });
  if (extra.ahead) items.push({ text: t("study.eyebrow.practicingAhead") });
  if (card.placement) items.push({ text: t("study.eyebrow.findingLevel"), hl: true });
  if (card.quickCheck) items.push({ text: t("study.eyebrow.quickCheck"), title: t("study.eyebrow.quickCheckTitle") });
  if (extra.practice) items.push({ text: t("study.eyebrow.practiceNotScheduled"), hl: true });
  return items;
}

const VERDICT: Record<string, { labelKey: string; cls: string; mark: string }> = {
  correct: { labelKey: "study.verdict.correct", cls: "ok", mark: "✓" },
  partial: { labelKey: "study.verdict.partial", cls: "mid", mark: "~" },
  incorrect: { labelKey: "study.verdict.incorrect", cls: "no", mark: "×" },
};

/** The grade's verdict when it's one the shell shows (correct, partial, incorrect), else null. */
export const shownVerdict = (v: string | null | undefined) => (v && VERDICT[v] ? v : null);

/** `late`: the card's own pieces are still clearing (the morph reported some leaving), so it pops a beat later. */
export function Verdict({ verdict, score, prefix, example, late }: { verdict?: string | null; score?: number | null; prefix?: string; example?: boolean; late?: boolean }) {
  const { t, fmtPercent } = useI18n();
  const v = verdict ? VERDICT[verdict] : null;
  if (!v) return null;
  const label = t(v.labelKey);
  return (
    <span className={cn("st-verdict", v.cls, late && "late")} role="status">
      <span aria-hidden>{v.mark}</span>
      {example ? t("study.watch.exampleVerdict", { verdict: label }) : (
        <>
          {prefix}
          {label}
        </>
      )}
      {score != null && verdict === "partial" && <span className="tabular font-medium opacity-80">{fmtPercent(score, { maximumFractionDigits: 0 })}</span>}
    </span>
  );
}

/** Minimi sitting on the feedback bubble: four drawn upper-body frames (neutral, blink, looking left,
 *  looking right) swap instantly on a 4.8 s loop while his hind legs swing; CSS only (`st-sit`). */
function SittingMinimi() {
  const art = useHolidayArt();
  return (
    <div className="st-sit" aria-hidden>
      <div className="up">
        <img className="fn" src={art(sitNeutral)} alt="" />
        <img className="fk" src={art(sitBlink)} alt="" />
        <img className="fL" src={art(sitLeft)} alt="" />
        <img className="fR" src={art(sitRight)} alt="" />
      </div>
      <img className="lL" src={sitLegL} alt="" />
      <img className="lR" src={sitLegR} alt="" />
    </div>
  );
}

/** The grader's feedback: from Minimi's mouth in Fun mode, a plain labelled message otherwise. */
export const Feedback = forwardRef<HTMLDivElement, { text: string; fun: boolean; label?: string }>(function Feedback({ text, fun, label }, ref) {
  const { t } = useI18n();
  return (
    <div ref={ref} className={cn("st-fb st-rise", fun && "sit")}>
      {fun && <SittingMinimi />}
      <div className="st-msg">
        <div className={cn("st-who", fun && "st-mini")}>{fun ? "Minimi" : (label ?? t("study.feedback.label"))}</div>
        <Markdown className="prose-etude">{text}</Markdown>
      </div>
    </div>
  );
});

export interface ChatMsg {
  me?: boolean;
  text: string;
  typing?: boolean;
  error?: boolean;
  rawError?: string;
}

export function Thread({ msgs, fun }: { msgs: ChatMsg[]; fun: boolean }) {
  const { t } = useI18n();
  if (!msgs.length) return null;
  return (
    <div className="st-thread">
      {msgs.map((m, i) =>
        m.me ? (
          <div key={i} className="st-me st-rise">{m.text}</div>
        ) : (
          <div key={i} className={cn("st-rise", fun ? "st-npc" : "")}>
            {fun && <img src={faceSrc(minimiFaceId())} alt="" />}
            {fun && <div className="st-who st-mini m-0">Minimi</div>}
            <div className={cn("st-msg", m.error && !isChatGptReauthError(m.rawError ?? m.text) && "text-danger")}>
              {m.typing && !m.text ? (
                <span className="st-dots" aria-label={t("study.chat.writing")}><i /><i /><i /></span>
              ) : m.error && isChatGptReauthError(m.rawError ?? m.text) ? (
                <ChatGptReauthNotice message={m.rawError ?? m.text.replace(/^Couldn't answer:\s*/i, "")} />
              ) : (
                <Markdown className="prose-etude">{m.text}</Markdown>
              )}
            </div>
          </div>
        ),
      )}
    </div>
  );
}

const STUDY_VOICE_BARS = 36;
const formatVoiceClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Phone Study AI composer: clean matte pill composer + studio-grade 2-row voice dictation deck. */
function PhoneStudyComposer({
  fun,
  chips,
  busy,
  onSend,
  onAttach,
  attached,
  onBack,
  inputRef,
}: {
  fun: boolean;
  chips: string[];
  busy?: boolean;
  onSend(text: string): void;
  onAttach?(file: File): void;
  attached?: string | null;
  onBack(): void;
  inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const sendInk = useReadableOn("--primary");

  const lastSendAtRef = useRef(0);
  const send = (t: string) => {
    const v = t.trim();
    const now = Date.now();
    if (!v || busy || now - lastSendAtRef.current < 150) return;
    lastSendAtRef.current = now;
    haptic("light");
    onSend(v);
    setText("");
  };

  const voice = useDictation({
    bars: STUDY_VOICE_BARS,
    onText: (said, now) => {
      const cur = textRef.current.trim();
      const merged = cur ? `${cur} ${said}` : said;
      if (now && !busy) {
        onSend(merged);
        setText("");
      } else setText(merged);
    },
  });
  const voiceState = voice.state;

  const hasText = text.trim().length > 0;

  return (
    <div className="st-composer w-full max-w-md mx-auto">
      {chips.length > 0 && voiceState === "idle" && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              disabled={busy}
              onClick={() => send(c)}
              className="m-glass-pill shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium text-foreground/90 transition-transform active:scale-95 disabled:opacity-45"
            >
              {c}
            </button>
          ))}
        </div>
      )}

      {onAttach && (
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAttach(f);
            e.target.value = "";
          }}
        />
      )}

      {voiceState !== "idle" ? (
        <div
          data-study-composer
          data-voice-bar
          className="w-full rounded-[22px] bg-muted px-3.5 py-3 dark:bg-card"
        >
          {/* Top row: live recording status / elapsed timer + full-width acoustic waveform */}
          <div className="flex items-center gap-3">
            {voiceState === "transcribing" ? (
              <div className="flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
                <span>{t("study.voice.transcribing")}</span>
              </div>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <span className="size-2 shrink-0 animate-pulse rounded-full bg-[var(--again)]" aria-hidden="true" />
                <span className="text-[13px] font-semibold tracking-[-0.01em] text-foreground tabular-nums">
                  {formatVoiceClock(voice.seconds)}
                </span>
              </div>
            )}

            <div
              className="flex h-8 min-w-0 flex-1 items-center justify-between gap-[2.5px] overflow-hidden"
              style={{
                WebkitMaskImage: "linear-gradient(90deg, transparent 0%, #000 7%, #000 93%, transparent 100%)",
                maskImage: "linear-gradient(90deg, transparent 0%, #000 7%, #000 93%, transparent 100%)",
              }}
              aria-hidden="true"
            >
              {voice.bars.map((lvl, idx) => {
                const h =
                  voiceState === "transcribing"
                    ? 4 + Math.round((Math.sin(idx * 0.6) + 1) * 3)
                    : Math.max(4, Math.min(28, Math.round(4 + lvl * 24)));
                return (
                  <span
                    key={idx}
                    className={cn(
                      "w-[2px] shrink-0 rounded-full transition-[height,opacity] duration-75",
                      voiceState === "transcribing"
                        ? "animate-pulse bg-foreground/50"
                        : lvl > 0.08
                          ? "bg-foreground/90"
                          : "bg-foreground/35",
                    )}
                    style={{ height: h }}
                  />
                );
              })}
            </div>
          </div>

          {/* Bottom row: unmistakable 3-control bar (Cancel, ✓ Text, ↑ Send) */}
          <div className="mt-2.5 flex items-center justify-between">
            <button
              type="button"
              aria-label={t("study.voice.cancelAria")}
              disabled={voiceState === "transcribing"}
              onClick={voice.cancel}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground/[0.08] text-foreground transition-transform active:scale-90 disabled:opacity-40"
            >
              <X className="size-[18px]" strokeWidth={2.2} />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t("study.voice.stopAria")}
                disabled={voiceState === "transcribing"}
                onClick={() => void voice.finish(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground/[0.09] px-3.5 text-[13px] font-semibold text-foreground transition-transform active:scale-95 disabled:opacity-50"
              >
                {voiceState === "transcribing" && !voice.sending ? (
                  <Loader2 className="size-[15px] animate-spin" />
                ) : (
                  <Check className="size-[15px]" strokeWidth={2.3} />
                )}
                <span>{t("editor.schema.kind.text")}</span>
              </button>

              <button
                type="button"
                aria-label={t("study.voice.sendAria")}
                disabled={voiceState === "transcribing"}
                onClick={() => void voice.finish(true)}
                style={sendInk ? { color: sendInk } : undefined}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-90 disabled:opacity-70"
              >
                {voiceState === "transcribing" && voice.sending ? (
                  <Loader2 className="size-[17px] animate-spin" />
                ) : (
                  <ArrowUp className="size-[19px]" strokeWidth={2.4} />
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-study-composer
          className="m-composer is-collapsed w-full"
        >
          {attached && (
            <div className="mb-1.5 flex items-center gap-1.5 px-2 text-[12px] font-medium text-primary">
              <Paperclip className="size-3.5 shrink-0" />
              <span className="truncate">{attached}</span>
            </div>
          )}

          <div className="relative flex min-h-[38px] items-center">
            <textarea
              ref={inputRef as React.RefObject<HTMLTextAreaElement | null>}
              value={text}
              rows={1}
              disabled={busy}
              onChange={(e) => setText(e.target.value)}
              onBeforeInput={(e) => {
                const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
                if (inputType === "insertLineBreak") {
                  e.preventDefault();
                  send(text);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onBack();
                } else if ((e.key === "Enter" || e.keyCode === 13) && !e.shiftKey && e.key !== "Process" && e.keyCode !== 229) {
                  e.preventDefault();
                  send(text);
                }
              }}
              placeholder={fun ? t("study.chat.placeholderFun") : t("study.chat.placeholder")}
              aria-label={t("study.chat.inputAria")}
              enterKeyHint="send"
              className={cn(
                "m-composer-input block max-h-28 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-left text-[16px] leading-[1.4] text-foreground outline-none placeholder:text-muted-foreground [field-sizing:content]",
                onAttach ? "pr-11 pl-11" : "pr-11 pl-3",
              )}
            />

            {onAttach && (
              <button
                type="button"
                aria-label={attached ? t("study.chat.attachedTitle", { name: attached }) : t("study.chat.attachTitle")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  haptic("light");
                  fileRef.current?.click();
                }}
                className={cn(
                  "absolute left-0 grid size-9 place-items-center rounded-full transition-transform active:scale-90 active:bg-foreground/12",
                  attached ? "text-primary" : "text-foreground/85",
                )}
              >
                <Plus className="size-[21px]" strokeWidth={2} />
              </button>
            )}

            {busy ? (
              <span
                style={sendInk ? { color: sendInk } : undefined}
                className="absolute right-0 grid size-9 place-items-center rounded-full bg-primary/80"
              >
                <Loader2 className="size-[17px] animate-spin" />
              </span>
            ) : hasText ? (
              <button
                type="button"
                aria-label={t("study.chat.send")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => send(text)}
                style={sendInk ? { color: sendInk } : undefined}
                className="absolute right-0 grid size-9 place-items-center rounded-full bg-primary transition-transform active:scale-90"
              >
                <ArrowUp className="size-[19px]" strokeWidth={2.4} />
              </button>
            ) : (
              <button
                type="button"
                aria-label={t("study.voice.dictate")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={voice.start}
                className="absolute right-0 grid size-9 place-items-center rounded-full text-foreground/85 transition-transform active:scale-90 active:bg-foreground/12"
              >
                <Mic className="size-[20px]" strokeWidth={1.9} />
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        className="st-backrate text-[13px] font-medium text-muted-foreground active:text-foreground"
        onClick={() => {
          haptic("light");
          onBack();
        }}
      >
        {t("study.chat.backToRating")}
      </button>
      {voice.dialog}
    </div>
  );
}

/** The pill reply field: attach on the left, the send circle turns green once there's text. */
export function Composer({ fun, chips, busy, onSend, onAttach, attached, onBack, inputRef }: {
  fun: boolean;
  chips: string[];
  busy?: boolean;
  onSend(text: string): void;
  onAttach?(file: File): void;
  attached?: string | null;
  onBack(): void;
  inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const phone = usePhone();
  const { t } = useI18n();
  const [text, setText] = useState("");
  if (phone) {
    return (
      <PhoneStudyComposer
        fun={fun}
        chips={chips}
        busy={busy}
        onSend={onSend}
        onAttach={onAttach}
        attached={attached}
        onBack={onBack}
        inputRef={inputRef}
      />
    );
  }
  const send = (t: string) => {
    const v = t.trim();
    if (!v || busy) return;
    onSend(v);
    setText("");
  };
  return (
    <div className="st-composer">
      {chips.length > 0 && (
        <div className="st-chips">
          {chips.map((c) => (
            <button key={c} className="st-chip" onClick={() => send(c)} disabled={busy}>{c}</button>
          ))}
        </div>
      )}
      <form className="st-pill" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {onAttach && (
          <label className="attach" title={attached ? t("study.chat.attachedTitle", { name: attached }) : t("study.chat.attachTitle")}>
            <Plus className={cn("size-5", attached && "text-primary")} strokeWidth={2} />
            <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onAttach(f); e.target.value = ""; }} />
          </label>
        )}
        <input
          ref={inputRef as React.RefObject<HTMLInputElement | null>}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onBack(); } }}
          placeholder={fun ? t("study.chat.placeholderFun") : t("study.chat.placeholder")}
          aria-label={t("study.chat.inputAria")}
          autoComplete="off"
        />
        <button type="submit" className={cn("send", text.trim() && "go")} title={t("study.chat.send")} aria-label={t("study.chat.send")} disabled={busy}>
          <SendHorizontal className="size-4" strokeWidth={2} />
        </button>
      </form>
      <button className="st-backrate" onClick={onBack}>{t("study.chat.backToRating")}</button>
    </div>
  );
}

const sameWords = (a: string, b: string) => {
  const norm = (s: string) => s.toLowerCase().replace(/[\s.?!:;…]+$/, "").replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
};

type AnswerFmtKind = "math" | "bold" | "list" | "code";

function applyAnswerFormat(
  kind: AnswerFmtKind,
  value: string,
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  onChange: (value: string) => void,
) {
  haptic("light");
  const el = inputRef.current;
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  const sel = value.slice(start, end);
  let insert = "";
  let caret = 0;
  if (kind === "math") {
    insert = sel ? `$${sel}$` : "$x$";
    caret = sel ? insert.length : 1;
  } else if (kind === "bold") {
    insert = sel ? `**${sel}**` : "****";
    caret = sel ? insert.length : 2;
  } else if (kind === "code") {
    insert = sel ? `\`${sel}\`` : "``";
    caret = sel ? insert.length : 1;
  } else {
    const nl = start > 0 && value[start - 1] !== "\n";
    insert = `${nl ? "\n" : ""}- ${sel}`;
    caret = insert.length;
  }
  const next = value.slice(0, start) + insert + value.slice(end);
  onChange(next);
  requestAnimationFrame(() => {
    const target = inputRef.current;
    if (!target) return;
    target.focus();
    const pos = start + caret;
    target.setSelectionRange(pos, pos);
  });
}

type MathKey = { id: string; label: string; before: string; after?: string };
/** Typed the way runtime/mathexpr.js reads it. `before` takes the selection, `after` follows it with the caret between. */
const MATH_KEYS: MathKey[] = [
  { id: "power", label: "$x^n$", before: "^" },
  { id: "fraction", label: "$\\frac{a}{b}$", before: "/" },
  { id: "root", label: "$\\sqrt{x}$", before: "sqrt(", after: ")" },
  { id: "exponential", label: "$e^x$", before: "e^(", after: ")" },
  { id: "pi", label: "$\\pi$", before: "pi" },
  { id: "constant", label: "$+C$", before: " + C" },
];

function insertMathKey(
  key: MathKey,
  value: string,
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  onChange: (value: string) => void,
) {
  haptic("light");
  const el = inputRef.current;
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  const picked = value.slice(start, end);
  // Around a selection when the key wraps one, after it otherwise.
  const insert = key.after === undefined ? picked + key.before : key.before + picked + key.after;
  const caret = start + (key.after === undefined || picked ? insert.length : key.before.length);
  onChange(value.slice(0, start) + insert + value.slice(end));
  requestAnimationFrame(() => {
    const field = inputRef.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(caret, caret);
  });
}

function MathKeys({ disabled, onKey }: { disabled: boolean; onKey(key: MathKey): void }) {
  const { t } = useI18n();
  return (
    <div className="st-math-keys" role="toolbar" aria-label={t("study.math.keysAria")}>
      {MATH_KEYS.map((key) => (
        // Pressed, it mustn't take the focus: the keyboard would close under the thumb.
        <button key={key.id} type="button" disabled={disabled} aria-label={t(`study.math.${key.id}`)} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => onKey(key)}>
          <Markdown className="st-math-key">{key.label}</Markdown>
        </button>
      ))}
    </div>
  );
}

const CANVAS_VOICE_BARS = 18;

/**
 * Open-canvas in-screen answer editor for long free-response cards on phone (Apple Notes DNA):
 * sits directly on `--background` below the question with a single hairline divider, quiet label,
 * Preview/Edit toggle, and a borderless auto-growing textarea (zero composer box).
 */
export function OpenCanvasAnswer({
  value,
  onChange,
  onCheck,
  onTyping,
  checking,
  previewOpen,
  setPreviewOpen,
  inputRef,
}: {
  value: string;
  onChange(value: string): void;
  onCheck(): void;
  onTyping(on: boolean): void;
  checking: boolean;
  previewOpen: boolean;
  setPreviewOpen(open: boolean): void;
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const { t } = useI18n();
  const placeholder = t("card.free.placeholderPlain");
  return (
    <section className="st-canvas-answer" aria-label={t("wave1.yourAnswer")}>
      <div className="st-canvas-head">
        <span className="st-canvas-label">{t("wave1.yourAnswer")}</span>
        <button
          type="button"
          className={cn(
            "st-canvas-toggle inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors",
            previewOpen
              ? "is-on bg-muted text-foreground"
              : "bg-muted/70 text-muted-foreground hover:text-foreground",
          )}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            haptic("selection");
            setPreviewOpen(!previewOpen);
          }}
        >
          {previewOpen ? <Pencil className="size-3.5" strokeWidth={1.85} /> : <Eye className="size-3.5" strokeWidth={1.85} />}
          <span>{t(previewOpen ? "editor.common.edit" : "editor.typeEditor.preview")}</span>
        </button>
      </div>
      {previewOpen ? (
        <div className="st-canvas-preview" role="region" aria-label={t("editor.typeEditor.preview")}>
          {value.trim().length > 0 ? (
            <Markdown className="prose-etude">{value}</Markdown>
          ) : (
            <p className="st-canvas-empty">{placeholder}</p>
          )}
        </div>
      ) : (
        <textarea
          ref={inputRef as React.RefObject<HTMLTextAreaElement | null>}
          className="st-canvas-textarea"
          rows={4}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => onTyping(true)}
          onBlur={() => onTyping(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onCheck();
            }
          }}
          placeholder={placeholder}
          aria-label={t("wave1.yourAnswer")}
          autoComplete="off"
          readOnly={checking}
        />
      )}
    </section>
  );
}

/** What was written on the open canvas, set like the card once it's checked. */
export function CanvasReview({ answer }: { answer: string }) {
  const { t } = useI18n();
  return (
    <section className="st-canvas-answer is-checked" aria-label={t("wave1.yourAnswer")}>
      <span className="st-canvas-label">{t("wave1.yourAnswer")}</span>
      {answer.trim() ? <Markdown className="prose-etude">{answer}</Markdown> : <p className="st-canvas-empty">{t("card.math.noAnswer")}</p>}
    </section>
  );
}

/** The reference answer under it: open when the learner grades themselves by it, folded under an AI's verdict. */
export function CanvasReference({ reference, explanation, open }: { reference: string; explanation: string; open: boolean }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(open);
  if (!reference.trim() && !explanation.trim()) return null;
  const body = (
    <div className="st-canvas-ref-body">
      {reference.trim() && <Markdown className="prose-etude">{reference}</Markdown>}
      {explanation.trim() && <Markdown className="prose-etude st-canvas-why">{explanation}</Markdown>}
    </div>
  );
  if (open) return (
    <section className="st-canvas-ref st-rise">
      <h3>{t("wave1.reference")}</h3>
      {body}
    </section>
  );
  return (
    <section className="st-canvas-ref is-folded st-rise">
      <button type="button" aria-expanded={shown} onClick={() => { haptic("selection"); setShown(!shown); }}>
        {t("study.canvas.compareReference")}
        <ChevronDown className="size-4" strokeWidth={2.1} />
      </button>
      {shown && body}
    </section>
  );
}

/**
 * Frameless transparent keyboard accessory bar for phone OpenCanvasAnswer:
 * quiet inline Markdown/LaTeX tools + vertical divider + voice dictation on the left,
 * monochrome 10px `Check ↑` button on the right.
 */
export function OpenCanvasBar({
  value,
  onChange,
  onCheck,
  checking,
  inputRef,
}: {
  value: string;
  onChange(value: string): void;
  onCheck(): void;
  checking: boolean;
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const { t } = useI18n();
  const valueRef = useRef(value);
  valueRef.current = value;

  const voice = useDictation({
    bars: CANVAS_VOICE_BARS,
    onText: (said) => {
      const cur = valueRef.current.trim();
      onChange(cur ? `${cur} ${said}` : said);
    },
  });
  const voiceState = voice.state;

  return (
    <div className="st-canvas-bar" data-above-keyboard>
      {voiceState === "idle" ? (
        <div className="st-canvas-tools" role="toolbar" aria-label={t("study.canvas.toolsAria")}>
          <button type="button" className="st-canvas-tool size-9 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => applyAnswerFormat("math", value, inputRef, onChange)} aria-label={t("study.canvas.math")}>
            <Sigma className="size-4" strokeWidth={1.85} />
          </button>
          <button type="button" className="st-canvas-tool size-9 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => applyAnswerFormat("bold", value, inputRef, onChange)} aria-label={t("shell.context.bold")}>
            <Bold className="size-4" strokeWidth={1.85} />
          </button>
          <button type="button" className="st-canvas-tool size-9 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => applyAnswerFormat("list", value, inputRef, onChange)} aria-label={t("editor.schema.kind.list")}>
            <List className="size-4" strokeWidth={1.85} />
          </button>
          <button type="button" className="st-canvas-tool size-9 rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground" onMouseDown={(e) => e.preventDefault()} onClick={() => applyAnswerFormat("code", value, inputRef, onChange)} aria-label={t("editor.schema.kind.code")}>
            <Code2 className="size-4" strokeWidth={1.85} />
          </button>
          <span className="st-canvas-div" aria-hidden="true" />
          <button
            type="button"
            className="st-canvas-dictate"
            disabled={checking}
            onMouseDown={(e) => e.preventDefault()}
            onClick={voice.start}
            aria-label={t("study.voice.dictate")}
          >
            <Mic className="size-4" strokeWidth={1.85} />
            <span aria-hidden="true">{t("study.voice.dictate")}</span>
          </button>
        </div>
      ) : (
        <div className="st-canvas-voice" data-voice-bar>
          <button
            type="button"
            className="st-canvas-voice-btn"
            disabled={voiceState === "transcribing"}
            onClick={voice.cancel}
            aria-label={t("study.voice.cancelAria")}
          >
            <X className="size-[17px]" strokeWidth={2.2} />
          </button>
          <div className="st-canvas-voice-bars" aria-hidden="true">
            {voice.bars.map((lvl, idx) => {
              const h =
                voiceState === "transcribing"
                  ? 4 + Math.round((Math.sin(idx * 0.65) + 1) * 2.5)
                  : Math.max(4, Math.min(20, Math.round(4 + lvl * 18)));
              return (
                <span
                  key={idx}
                  className={cn(
                    "w-[2.5px] shrink-0 rounded-full transition-[height,opacity] duration-75",
                    voiceState === "transcribing"
                      ? "animate-pulse bg-foreground/55"
                      : lvl > 0.08
                        ? "bg-foreground/90"
                        : "bg-foreground/42",
                  )}
                  style={{ height: h }}
                />
              );
            })}
          </div>
          <button
            type="button"
            className="st-canvas-voice-btn"
            disabled={voiceState === "transcribing"}
            onClick={() => void voice.finish(false)}
            aria-label={t("study.voice.stopAria")}
          >
            {voiceState === "transcribing" ? (
              <Loader2 className="size-[15px] animate-spin" />
            ) : (
              <Check className="size-[15px]" strokeWidth={2.3} />
            )}
          </button>
        </div>
      )}
      <button
        type="button"
        className="st-canvas-check"
        disabled={checking || voiceState !== "idle"}
        onClick={onCheck}
        aria-label={checking ? t("study.checkingAria") : t("study.check")}
      >
        {checking ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <>
            <span>{t("study.check")}</span>
            <ArrowUp className="size-4" strokeWidth={2.3} />
          </>
        )}
      </button>
      {voice.dialog}
    </div>
  );
}

/**
 * A card's one text field, shown on a phone at the bottom of the screen instead of in the card, with Check in
 * it: there it stays in view above the keyboard. The card hides its own and takes what is typed here
 * (runtime/dock.js), so it grades and shows the answer as usual. Check works with the field empty too, for
 * when you don't know. The card's hint goes just above the field when it's too long to read inside it.
 */
export function AnswerField({ field, value, onChange, onCheck, onTyping, checking, pinned, richAnswer = false, mathKeys = false, inputRef }: {
  field: DockField;
  value: string;
  onChange(value: string): void;
  onCheck(): void;
  /** The field took or lost the focus: the keyboard is coming up or going away. */
  onTyping(on: boolean): void;
  checking: boolean;
  /** The question shown pinned at the top while typing: a hint that only says it again isn't shown. */
  pinned?: string;
  /** Open-answer cards get a compact Markdown/LaTeX formatting strip and live preview toggle. */
  richAnswer?: boolean;
  /** A worked math answer gets a row of keys for what a phone's keyboard hides: powers, roots, fractions. */
  mathKeys?: boolean;
  inputRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
}) {
  const { t } = useI18n();
  const hint = field.placeholder;
  const [long, setLong] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setPreviewOpen(false);
  }, [field.id]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || !hint) return setLong(false);
    const ink = document.createElement("canvas").getContext("2d");
    const fit = () => {
      if (!ink || !input.clientWidth) return;
      const cs = getComputedStyle(input);
      ink.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setLong(ink.measureText(hint).width > input.clientWidth);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(input);
    return () => ro.disconnect();
  }, [hint, inputRef]);

  const applyFmt = (kind: AnswerFmtKind) => applyAnswerFormat(kind, value, inputRef, onChange);

  const above = long && !(pinned && sameWords(pinned, hint));
  return (
    <div className="st-answer-wrap">
      {richAnswer && previewOpen && value.trim().length > 0 && (
        <div className="st-open-preview" role="region" aria-label={t("editor.typeEditor.preview")}>
          <Markdown className="prose-etude">{value}</Markdown>
        </div>
      )}
      {richAnswer && (
        <div className="st-open-bar">
          <div className="st-open-fmt" role="toolbar" aria-label={t("study.canvas.toolsAria")}>
            <button type="button" className="st-open-fmt-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFmt("math")} aria-label={t("study.canvas.math")}><Sigma className="size-4" strokeWidth={1.85} /></button>
            <button type="button" className="st-open-fmt-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFmt("bold")} aria-label={t("shell.context.bold")}><Bold className="size-4" strokeWidth={1.85} /></button>
            <button type="button" className="st-open-fmt-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFmt("list")} aria-label={t("editor.schema.kind.list")}><List className="size-4" strokeWidth={1.85} /></button>
            <button type="button" className="st-open-fmt-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFmt("code")} aria-label={t("editor.schema.kind.code")}><Code2 className="size-4" strokeWidth={1.85} /></button>
          </div>
          <button
            type="button"
            className={cn("st-open-mode-btn inline-flex items-center gap-1.5", previewOpen && "is-on")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              haptic("selection");
              setPreviewOpen((v) => !v);
            }}
          >
            {previewOpen ? <Pencil className="size-3.5" strokeWidth={1.85} /> : <Eye className="size-3.5" strokeWidth={1.85} />}
            <span>{t(previewOpen ? "editor.common.edit" : "editor.typeEditor.preview")}</span>
          </button>
        </div>
      )}
      {mathKeys && <MathKeys disabled={checking} onKey={(key) => insertMathKey(key, value, inputRef, onChange)} />}
      {above && <div className="st-answer-hint" id="st-answer-hint">{hint}</div>}
      <form className={cn("st-answer", richAnswer && "is-multiline")} data-above-keyboard onSubmit={(e) => { e.preventDefault(); onCheck(); }}>
        {richAnswer ? (
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement | null>}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => onTyping(true)}
            onBlur={() => onTyping(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                onCheck();
              }
            }}
            placeholder={hint && !long ? hint : t("study.answer.placeholder")}
            aria-label={field.label || hint || t("study.answer.placeholder")}
            aria-describedby={above ? "st-answer-hint" : undefined}
            autoCapitalize={field.autocapitalize || undefined}
            autoComplete={field.autocomplete || "off"}
            autoCorrect={field.spellcheck ? undefined : "off"}
            spellCheck={field.spellcheck}
            maxLength={field.maxLength ?? undefined}
            readOnly={checking}
          />
        ) : (
          <input
            ref={inputRef as React.RefObject<HTMLInputElement | null>}
            type={field.type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => onTyping(true)}
            onBlur={() => onTyping(false)}
            placeholder={hint && !long ? hint : t("study.answer.placeholder")}
            aria-label={field.label || hint || t("study.answer.placeholder")}
            aria-describedby={above ? "st-answer-hint" : undefined}
            inputMode={(field.inputMode || undefined) as React.HTMLAttributes<HTMLInputElement>["inputMode"]}
            autoCapitalize={field.autocapitalize || undefined}
            autoComplete={field.autocomplete || "off"}
            autoCorrect={field.spellcheck ? undefined : "off"}
            spellCheck={field.spellcheck}
            maxLength={field.maxLength ?? undefined}
            enterKeyHint="send"
            readOnly={checking}
          />
        )}
        <button type="submit" disabled={checking} aria-label={checking ? t("study.checkingAria") : undefined}>
          {checking ? <Loader2 className="size-4 animate-spin" /> : t("study.check")}
        </button>
      </form>
    </div>
  );
}

/**
 * While you type a card's answer on a phone, its question pinned to the top of the screen in place of the
 * header, over the card's picture, with a button that puts the keyboard away.
 */
export function PinnedPrompt({ kicker, kickerColor, question, onHide }: { kicker: string; kickerColor: string; question: string; onHide(): void }) {
  const { t } = useI18n();
  return (
    <div className="st-pin">
      <div className="st-pin-text">
        {kicker && <div className="st-pin-kicker" style={kickerColor ? { color: kickerColor } : undefined}>{kicker}</div>}
        <div className="st-pin-q">{question}</div>
      </div>
      {/* Pressed, it mustn't take the focus first: the field would lose it and the screen change under the tap. */}
      <button type="button" className="st-pin-hide" aria-label={t("study.hideKeyboard")} onPointerDown={(e) => e.preventDefault()} onClick={onHide}>
        <ChevronDown className="size-5" />
      </button>
    </div>
  );
}

/**
 * Sticky scroll header for tall cards: once the card's question scrolls behind the top bar,
 * keeps it visible right below the header without shifting the scroll position.
 */
export function StickyPrompt({ kicker, kickerColor, question, visible, onJumpTop }: { kicker: string; kickerColor: string; question: string; visible: boolean; onJumpTop(): void }) {
  if (!kicker && !question) return null;
  return (
    <div className={cn("st-sticky-wrap", visible && "on")} aria-hidden={!visible}>
      <button type="button" className="st-sticky" tabIndex={visible ? 0 : -1} onClick={onJumpTop}>
        <div className="st-sticky-in">
          {kicker && (
            <div className={cn("st-sticky-kicker", !question && "solo")} style={kickerColor ? { color: kickerColor } : undefined}>
              {kicker}
            </div>
          )}
          {question && <div className="st-sticky-q">{question}</div>}
        </div>
      </button>
    </div>
  );
}

/** Oru, Etude's folded crane, in the colour of the text around it. */
export function OruMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true" data-oru-mark="cut">
      <path d="M0 11.6 3.7 8.4 5.3 9.1 8.3 14.5 14.4 3 14.94 11.3 8.5 14.5 6.05 19.1 3.8 10.7Z M6.45 21 9.15 15.7 14.7 21Z M10 15 24 8.3 15.95 18.8 22 14.1 16 21Z" />
    </svg>
  );
}

export function AskTab({ fun, onClick }: { fun: boolean; onClick(): void }) {
  const { t } = useI18n();
  return (
    <button className="st-docktab" onClick={onClick}>
      {fun ? <><img src={faceSrc(minimiFaceId())} alt="" />{t("study.chat.askMinimi")}</> : <><OruMark className="st-docktab-oru size-[15px]" /><span className="st-docktab-ask">{t("study.chat.askAboutIt")}</span></>}
      <ChevronDown className="size-4" strokeWidth={2.2} />
    </button>
  );
}

const captions: Record<Rating, string> = { 1: "reviewGuide.again", 2: "reviewGuide.hard", 3: "reviewGuide.good", 4: "reviewGuide.easy" };

export function RatingHelp() {
  const { t } = useI18n();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="st-guide-help" aria-label={t("reviewGuide.help")}><CircleHelp className="size-[18px]" /></button>
      </PopoverTrigger>
      <PopoverContent side="top" collisionPadding={12} className="st-guide-glossary text-sm" aria-label={t("reviewGuide.help")}>
        <p>{t("reviewGuide.prompt")}</p>
        <dl>{([1, 2, 3, 4] as Rating[]).map((rating) => (
          <div key={rating} className="contents"><dt>{ratingLabel(rating)}</dt><dd>{t(captions[rating])}</dd></div>
        ))}</dl>
      </PopoverContent>
    </Popover>
  );
}

/** Rating style A on desktop; pure monochrome R2 tiles with interval above & 16×2.5px micro semantic bottom dash on phone. */
export function Ratings({ card, selected, practice, guide, showIntervals = true, onRate }: { card: StudyCard; selected: Rating | null; practice?: boolean; guide?: boolean; showIntervals?: boolean; onRate(r: Rating): void }) {
  const { t } = useI18n();
  const phone = usePhone();
  return (
    <div className="st-rt" role="group" aria-label={t("study.rating.groupAria")}>
      {([1, 2, 3, 4] as Rating[]).map((r) => (
        <button
          key={r}
          className={cn("st-rb", `r${r}`, selected === r && "sel", phone && "st-rb-r2")}
          onClick={() => {
            haptic(r === 1 ? "warning" : r === 4 ? "success" : "light");
            onRate(r);
          }}
          aria-keyshortcuts={String(r)}
        >
          {phone ? (
            <>
              {(practice || showIntervals) && <small>{practice ? t("study.rating.practice") : humanInterval(card.intervals[r])}</small>}
              <span className="nm">{ratingLabel(r)}</span>
              {guide && <span className="st-guide-caption">{t(captions[r])}</span>}
              <i className="st-rb-dash" aria-hidden="true" />
            </>
          ) : (
            <>
              <span className="nm">{ratingLabel(r)}</span>
              {guide && <span className="st-guide-caption">{t(captions[r])}</span>}
              {(practice || showIntervals) && <small>{practice ? t("study.rating.practice") : humanInterval(card.intervals[r])}</small>}
            </>
          )}
        </button>
      ))}
    </div>
  );
}

export function Suggestion({ suggested, extra, showSpaceHint = true }: { suggested: Rating | null; extra?: ReactNode; showSpaceHint?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="st-sugg">
      <span>
        {suggested ? splitSlot(t("study.rating.suggests", { rating: "\0" }), <b>{ratingLabel(suggested)}</b>) : t("study.rating.howDidItGo")}
        {showSpaceHint && <span className="st-kbd">&nbsp;· {t("study.rating.spaceHint")}</span>}
        {extra}
      </span>
    </div>
  );
}

/** Turns a two-faced card (CardStage with a `back`) over to its back: the result goes on the back face first,
 *  then one continuous turn with the height easing to the back's. `sized` resolves once the back reported its
 *  new height; `setSide` must render synchronously (flushSync). Resolves false if there was nothing to turn. */
export async function turnOver(stage: HTMLElement | null | undefined, back: CardFrameHandle | null, res: CardResult, sized: () => Promise<void>, setSide: (side: FlipSide) => void, focus = true): Promise<boolean> {
  const el = stage?.querySelector<HTMLElement>(".st-flip");
  const fr = el?.firstElementChild as HTMLElement | null | undefined;
  const bk = el?.querySelector<HTMLElement>(".st-backface");
  if (!el || !fr || !bk || !back) return false;
  const ready = sized();
  back.showResult(res, { morph: false });
  await ready;
  await new Promise((ok) => requestAnimationFrame(ok));
  // The card may still be settling in from the deck; the turn starts from where it is.
  el.getAnimations().forEach((a) => a.cancel());
  // Batch layout reads before style writes, and lock a static height during the 3D turn so rotateY(180deg)
  // stays 100% GPU-composited without per-frame layout reflow.
  const frH = fr.offsetHeight;
  const bkH = bk.offsetHeight;
  el.style.willChange = "transform";
  el.style.height = `${Math.max(frH, bkH)}px`;
  setSide("turning");
  await new Promise((ok) => setTimeout(ok, FLIP_MS));
  setSide("back");
  el.style.height = "";
  el.style.willChange = "";
  if (focus) back.focus();
  return true;
}
export const FLIP_MS = 720;

/** Sends a card off the stage after it's done: paper is tossed to the left with a turn, a bare card slides
 *  away; both fade quickly (as in design round 06). `dir` -1 sends it to the right (going back in Watch). */
export function flyOff(el: HTMLElement, paper: boolean, dir: 1 | -1 = 1): Animation {
  const target = paper ? el.querySelector<HTMLElement>("[data-paper]") ?? el : el;
  const to = paper ? `translate(${-118 * dir}%,-18px) rotate(${-8 * dir}deg)` : `translateX(${-40 * dir}%)`;
  const move = target.animate([{ transform: "none" }, { transform: to }], { duration: 480, easing: "cubic-bezier(.45,0,.7,1)", fill: "forwards" });
  target.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: 60, easing: "ease-in", fill: "forwards" });
  el.querySelectorAll<HTMLElement>(".st-sheet").forEach((s) => s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" }));
  return move;
}

/** The bottom strip: same background as the page, no divider; a short fade above it. */
export const Slot = forwardRef<HTMLDivElement, { className?: string; children: ReactNode }>(function Slot({ className, children }, ref) {
  return (
    <footer ref={ref} className={cn("st-slot", className)}>
      {children}
    </footer>
  );
});

/** The box a study or watch screen scrolls in: its tab's scroll box on desktop, or null when the window scrolls. */
export const studyScroller = (el: Element | null | undefined) => el?.closest<HTMLElement>("[data-study-scroll]") ?? null;

/** Coordinates for a `position: fixed` leaving card, relative to its containing block (`.screen-study` or the viewport). */
export function fixedRect(el: HTMLElement): { left: number; top: number; width: number } {
  const r = el.getBoundingClientRect();
  const host = el.closest<HTMLElement>(".screen-study");
  if (!host) return { left: r.left, top: r.top, width: r.width };
  const hr = host.getBoundingClientRect();
  const z = parseFloat(getComputedStyle(host).getPropertyValue("zoom")) || 1;
  return { left: (r.left - hr.left) / z, top: (r.top - hr.top) / z, width: r.width / z };
}

/** Keeps the card from jumping when the column around it changes (the result appearing under it re-centres
 *  the column): call the returned `mark()` right before such a state change, and after that render the card
 *  glides from where it was. */
export function useGlide(getEl: () => HTMLElement | null | undefined) {
  const from = useRef<{ el: HTMLElement; top: number } | null>(null);
  const scrollYOf = (el: HTMLElement) => studyScroller(el)?.scrollTop ?? window.scrollY;
  useLayoutEffect(() => {
    const f = from.current;
    if (!f) return;
    from.current = null;
    if (!f.el.isConnected || reducedMotion()) return;
    const dy = f.top - (f.el.getBoundingClientRect().top + scrollYOf(f.el));
    if (Math.abs(dy) > 1) f.el.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 460, easing: "cubic-bezier(.2,.8,.2,1)" });
  });
  return () => {
    const el = getEl();
    if (el && !from.current) from.current = { el, top: el.getBoundingClientRect().top + scrollYOf(el) };
  };
}

/** Replays the strip's entrance whenever `k` changes (a new step: answer → result → next card). */
export function useSwapIn(k: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (first.current) { first.current = false; return; }
    el.classList.remove("swapin");
    void el.offsetWidth;
    el.classList.add("swapin");
  }, [k]);
  return ref;
}
