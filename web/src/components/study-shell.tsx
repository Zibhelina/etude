// The study screen's fixed shell (Etude 3), shared by Study and Watch: the header, the card on its stage,
// the result layer (verdict, Minimi's feedback, the follow-up chat) and the bottom strip whose one main
// button changes its verb. Styles are the `st-*` block in index.css.
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Loader2, Plus, SendHorizontal } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Markdown } from "@/components/markdown";
import { ChatGptReauthNotice, isChatGptReauthError } from "@/components/settings-chatgpt";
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
import { prefersReducedMotion } from "@/lib/reduce-motion";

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

/** "Etude Showcase › Week 1 › Recall": the studied deck as the back button, the card's subdeck path beside it. */
export function StudyTop({ title, crumb, onBack, backLabel, children }: { title: string; crumb?: string[]; onBack(): void; backLabel?: string; children?: ReactNode }) {
  const { t } = useI18n();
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
      <i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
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

/** The pill reply field: attach on the left, the send circle turns green once there's text. */
export function Composer({ fun, chips, busy, onSend, onAttach, attached, onBack, inputRef }: {
  fun: boolean;
  chips: string[];
  busy?: boolean;
  onSend(text: string): void;
  onAttach?(file: File): void;
  attached?: string | null;
  onBack(): void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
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
          ref={inputRef}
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

/**
 * A card's one text field, shown on a phone at the bottom of the screen instead of in the card, with Check in
 * it: there it stays in view above the keyboard. The card hides its own and takes what is typed here
 * (runtime/dock.js), so it grades and shows the answer as usual. Check works with the field empty too, for
 * when you don't know. The card's hint goes just above the field when it's too long to read inside it.
 */
export function AnswerField({ field, value, onChange, onCheck, onTyping, checking, pinned, inputRef }: {
  field: DockField;
  value: string;
  onChange(value: string): void;
  onCheck(): void;
  /** The field took or lost the focus: the keyboard is coming up or going away. */
  onTyping(on: boolean): void;
  checking: boolean;
  /** The question shown pinned at the top while typing: a hint that only says it again isn't shown. */
  pinned?: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { t } = useI18n();
  const hint = field.placeholder;
  const [long, setLong] = useState(false);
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
  const above = long && !(pinned && sameWords(pinned, hint));
  return (
    <div className="st-answer-wrap">
      {above && <div className="st-answer-hint" id="st-answer-hint">{hint}</div>}
      <form className="st-answer" data-above-keyboard onSubmit={(e) => { e.preventDefault(); onCheck(); }}>
        <input
          ref={inputRef}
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

export function AskTab({ fun, onClick }: { fun: boolean; onClick(): void }) {
  const { t } = useI18n();
  return (
    <button className="st-docktab" onClick={onClick}>
      {fun ? <><img src={faceSrc(minimiFaceId())} alt="" />{t("study.chat.askMinimi")}</> : <span className="pl-2">{t("study.chat.askAboutIt")}</span>}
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

/** Rating style A: outlined keys with the real interval, a ring in the colour of the highlighted one. */
export function Ratings({ card, selected, practice, guide, showIntervals = true, onRate }: { card: StudyCard; selected: Rating | null; practice?: boolean; guide?: boolean; showIntervals?: boolean; onRate(r: Rating): void }) {
  const { t } = useI18n();
  return (
    <div className="st-rt" role="group" aria-label={t("study.rating.groupAria")}>
      {([1, 2, 3, 4] as Rating[]).map((r) => (
        <button key={r} className={cn("st-rb", `r${r}`, selected === r && "sel")} onClick={() => onRate(r)} aria-keyshortcuts={String(r)}>
          <span className="nm">{ratingLabel(r)}</span>
          {guide && <span className="st-guide-caption">{t(captions[r])}</span>}
          {(practice || showIntervals) && <small>{practice ? t("study.rating.practice") : humanInterval(card.intervals[r])}</small>}
          <kbd>{r}</kbd>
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
  el.style.height = `${fr.offsetHeight}px`;
  void el.offsetWidth;
  setSide("turning");
  el.style.height = `${Math.max(bk.offsetHeight, fr.offsetHeight * 0.6)}px`;
  await new Promise((ok) => setTimeout(ok, FLIP_MS));
  setSide("back");
  el.style.height = "";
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
