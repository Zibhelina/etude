import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { CardResult } from "@/components/card-frame";
import { notifyEtudeAiQuotaExhausted } from "@/lib/ai-quota-toast";
import type { StudyCard } from "@/lib/api";
import { agentApi } from "@/lib/agent";
import { appPath } from "@/lib/router";
import { currentView } from "@/lib/screen";
import { studyScroller, reducedMotion, type ChatMsg } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { clip } from "./session";

// Once per session the page dips toward the follow-up chat, to show there's more below the feedback.
let nudged = false;

interface ChatOptions {
  card: StudyCard | null;
  result: CardResult | null;
  feedback: { text?: string } | null;
  hasAsk: boolean;
  phone: boolean;
  cardGenRef: React.RefObject<number>;
  askAbortRef: React.RefObject<AbortController | null>;
  slotRef: React.RefObject<HTMLDivElement | null>;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

export function useStudyChat({ card, result, feedback, hasAsk, phone, cardGenRef, askAbortRef, slotRef, rootRef }: ChatOptions) {
  const { t } = useI18n();
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatting, setChatting] = useState(false);
  const [sawChat, setSawChat] = useState(false);
  const [asking, setAsking] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string } | null>(null);
  const conv = useRef<{ id: string; model: string | null; primed: boolean } | null>(null);
  const fbRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const askInput = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const quiet = useRef(0);
  const scroller = () => studyScroller(rootRef.current);
  const scrollPage = (top: number, behavior?: ScrollBehavior) => (scroller() ?? window).scrollTo({ top, behavior });
  const headerH = () => rootRef.current?.querySelector<HTMLElement>(".st-top")?.offsetHeight ?? 64;
  const scrollY = () => scroller()?.scrollTop ?? window.scrollY;
  const viewTop = () => scroller()?.getBoundingClientRect().top ?? 0;
  const viewH = () => scroller()?.clientHeight ?? window.innerHeight;
  const maxScroll = () => {
    const sc = scroller();
    return Math.max(0, sc ? sc.scrollHeight - sc.clientHeight : document.documentElement.scrollHeight - window.innerHeight);
  };
  const chatPos = () => {
    const el = fbRef.current;
    return el ? Math.max(0, el.getBoundingClientRect().top - viewTop() + scrollY() - headerH() - 14) : 0;
  };
  const chatTop = () => Math.min(chatPos(), maxScroll());
  // The page ends where the chat starts: scrolled to the bottom, the feedback sits under the header.
  const sizePad = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    let h = 0;
    // Resizing the pad can clamp the scroll position; that isn't the reader scrolling back up.
    quiet.current = Math.max(quiet.current, Date.now() + 250);
    pad.style.height = "0px";
    for (let i = 0; i < 8; i++) {
      const need = chatPos() - maxScroll();
      if (Math.abs(need) < 1) break;
      h = Math.max(0, h + need);
      pad.style.height = `${h}px`;
    }
  }, []);
  const glide = (top: number) => {
    quiet.current = Date.now() + 700;
    scrollPage(top, reducedMotion() ? "auto" : "smooth");
  };
  const openChat = useCallback(() => {
    setChatting(true);
    setSawChat(true);
    requestAnimationFrame(() => {
      sizePad();
      glide(chatTop());
      if (!phone) askInput.current?.focus({ preventScroll: true });
    });
  }, [phone, sizePad]);
  const backToRating = useCallback(() => {
    setChatting(false);
    askInput.current?.blur();
    glide(0);
  }, []);

  useLayoutEffect(() => {
    if (hasAsk) sizePad();
  }, [hasAsk, chat.length, feedback?.text, sizePad]);
  useEffect(() => {
    if (!hasAsk) return;
    const onScroll = () => {
      if (Date.now() < quiet.current) return;
      const fb = fbRef.current;
      if (!fb) return;
      const slotH = slotRef.current?.offsetHeight ?? 96;
      const bottom = fb.getBoundingClientRect().bottom - viewTop() + scrollY();
      const T = Math.min(chatTop(), Math.max(30, bottom - (viewH() - slotH) + 30));
      const y = scrollY();
      setChatting((on) => {
        if (!on && y >= T) {
          setSawChat(true);
          return true;
        }
        if (on && y < Math.max(8, T - 80)) return false;
        return on;
      });
    };
    const onResize = () => sizePad();
    const target: EventTarget = scroller() ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    if (!nudged && !reducedMotion()) {
      nudged = true;
      let t2: number | undefined;
      const t1 = window.setTimeout(() => {
        quiet.current = Date.now() + 1600;
        scrollPage(Math.min(120, chatTop()), "smooth");
        t2 = window.setTimeout(() => scrollPage(0, "smooth"), 650);
      }, 700);
      return () => {
        window.clearTimeout(t1);
        if (t2 !== undefined) window.clearTimeout(t2);
        target.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
      };
    }
    return () => {
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [hasAsk, sizePad]);

  const ensureConv = async () => {
    if (conv.current) return conv.current;
    const gen = cardGenRef.current;
    const m = await agentApi.models();
    if (gen !== cardGenRef.current) throw new Error("cancelled");
    if (!m.configured || !m.default) throw new Error(t("study.chat.aiNotConfigured"));
    const c = await agentApi.create(m.default);
    if (gen !== cardGenRef.current) throw new Error("cancelled");
    conv.current = { id: c.id, model: m.default, primed: false };
    return conv.current;
  };

  const askSend = useCallback(async (q: string) => {
    if (!card || asking) return;
    const gen = cardGenRef.current;
    askAbortRef.current?.abort();
    const ctl = new AbortController();
    askAbortRef.current = ctl;
    setAsking(true);
    quiet.current = Date.now() + 900;
    setChat((m) => [...m, { me: true, text: q }, { text: "", typing: true }]);
    requestAnimationFrame(() => {
      if (gen !== cardGenRef.current) return;
      sizePad();
      glide(maxScroll());
    });
    const setLast = (f: (m: ChatMsg) => ChatMsg) => {
      if (gen !== cardGenRef.current) return;
      setChat((all) => (all.length ? [...all.slice(0, -1), f(all[all.length - 1])] : all));
    };
    try {
      const c = await ensureConv();
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      let text = q;
      if (!c.primed) {
        // The first question carries the card, so the assistant knows what's being asked about.
        text = [
          "I'm in a study session and just answered this card. Answer my question about it briefly and plainly.",
          `Deck: ${card.deck}. Card type: ${card.type}.`,
          `Card: ${clip(card.view, 1500)}`,
          result ? `Answer key: ${clip(result.key, 1500)}` : "",
          result ? `My answer: ${clip(result.answer, 800)}` : "",
          result?.grade.verdict ? `Verdict: ${result.grade.verdict}.` : "",
          feedback?.text ? `Feedback I got: ${feedback.text}` : "",
          "",
          `My question: ${q}`,
        ].filter(Boolean).join("\n");
      }
      let acc = "";
      let failed = "";
      let turnId = "";
      await agentApi.send(
        c.id,
        { text, attachments: attached ? [attached.id] : [], model: c.model, page: appPath() + location.search, view: currentView() },
        (e) => {
          if (gen !== cardGenRef.current || ctl.signal.aborted) return;
          if (e.type === "start") {
            turnId = e.turnId;
          } else if (e.type === "confirm" && e.item.question && turnId) {
            void agentApi.answerQuestion(turnId, e.item.id, { action: "decline" }).catch(() => {});
          } else if (e.type === "text") {
            acc += e.delta;
            setLast((m) => ({ ...m, text: acc }));
          } else if (e.type === "error") failed = e.error;
          else if (e.type === "done") {
            const content = e.message.content as { text?: string; error?: string };
            if (content.text) acc = content.text;
            if (content.error && !acc) failed = content.error;
          }
        },
        ctl.signal,
      );
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      c.primed = true;
      setAttached(null);
      if (failed && !acc) notifyEtudeAiQuotaExhausted(failed);
      setLast(() => (failed && !acc ? { text: t("study.chat.answerError", { error: failed }), rawError: failed, error: true } : { text: acc || "…" }));
    } catch (e) {
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      const msg = (e as Error).message;
      notifyEtudeAiQuotaExhausted(msg);
      setLast(() => ({ text: msg, error: true }));
    } finally {
      if (askAbortRef.current === ctl) askAbortRef.current = null;
      if (gen === cardGenRef.current) {
        setAsking(false);
        requestAnimationFrame(() => {
          if (gen !== cardGenRef.current) return;
          sizePad();
          glide(maxScroll());
        });
      }
    }
  }, [card, asking, attached, result, feedback?.text, sizePad]);

  const askAttach = useCallback(async (f: File) => {
    const gen = cardGenRef.current;
    try {
      const c = await ensureConv();
      const meta = await agentApi.upload(c.id, f);
      if (gen !== cardGenRef.current) return;
      setAttached({ id: meta.id, name: meta.name });
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      toast.error((e as Error).message);
    }
  }, []);

  const usedChips = new Set(chat.filter((m) => m.me).map((m) => m.text));
  const chips = (result?.grade.verdict === "correct"
    ? [t("study.chat.chipSimpler"), t("study.chat.chipExample")]
    : [t("study.chat.chipMissed"), t("study.chat.chipSimpler"), t("study.chat.chipExample")]
  ).filter((c) => !usedChips.has(c));

  const reset = useCallback(() => {
    setAsking(false);
    setChat([]);
    setChatting(false);
    setSawChat(false);
    setAttached(null);
    conv.current = null;
  }, []);

  return { reset, chat, chatting, sawChat, asking, attached, fbRef, padRef, askInput, chips, askSend, askAttach, openChat, backToRating };
}

export type StudyChat = ReturnType<typeof useStudyChat>;
