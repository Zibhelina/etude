import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { takePhoneNavDir, takePhoneTransitionOrigin, type PhoneNavDir } from "@/lib/phone-nav";
import { navScroll } from "@/lib/router";
import { screenKey } from "@/lib/screen-refresh";
import { cn } from "@/lib/utils";

export type RoomMode = "scroll" | "study" | "fill";

/** Which screen a path is, for the screen entrance animation: a deck and its Library are different screens, /types/x stays /types. */
const tabOf = (p: string) => (p.startsWith("/types") ? "/types" : p);
const isStudy = (s: string) => s === "/study" || s === "/watch";
export const isFillRoom = (s: string) => s === "/browse" || s === "/agenda" || s === "/calendar" || s === "/course" || s.startsWith("/games/") || s === "/agents/graph" || s.startsWith("/plugin/");

/**
 * Changing screens: swaps immediately with a crisp opacity-only fade (no spring rise or fade-out stall),
 * resetting scroll to top on screen change. On desktop, study/fill App Rooms fit 100dvh cleanly while normal
 * rooms scroll with the window.
 */
export const ScreenSwap = memo(function ScreenSwap({
  path,
  page,
  phone = false,
  dataKey = 0,
  roomMode = "scroll",
}: {
  path: string;
  page: React.ReactNode;
  phone?: boolean;
  dataKey?: number;
  roomMode?: RoomMode;
}) {
  // On phones, /types and /types/:id are distinct pushed screens so Card Type detail animates cleanly.
  const screen = phone ? path : tabOf(path);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  useEffect(() => {
    navScroll.top = (to) => {
      const next = tabOf(new URL(to, location.origin).pathname);
      if (next === screenRef.current || isStudy(next)) window.scrollTo(0, 0);
    };
    return () => {
      navScroll.top = () => {};
    };
  }, []);
  const navRef = useRef<{ key: string; prev: string; origin: { x: number; y: number } | null; dir: PhoneNavDir | null }>({ key: "", prev: "", origin: null, dir: null });
  if (phone && navRef.current.key !== screen) {
    navRef.current = { key: screen, prev: navRef.current.key, origin: takePhoneTransitionOrigin(), dir: takePhoneNavDir() };
  }
  const tileOrigin = phone ? navRef.current.origin : null;
  const navDir = phone ? navRef.current.dir : null;
  const flashcardsSiblingSwitch =
    phone &&
    !tileOrigin &&
    !navDir &&
    (navRef.current.prev === "/" || navRef.current.prev === "/decks" || navRef.current.prev === "/courses" || navRef.current.prev === "/browse" || navRef.current.prev === "/stats") &&
    (screen === "/" || screen === "/decks" || screen === "/courses" || screen === "/browse" || screen === "/stats");
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  // For a moment after a screen opens on phone, rows that arrive with its data fade in; later ones don't.
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    if (!phone) return;
    if (flashcardsSiblingSwitch) {
      setFresh(false);
      return;
    }
    setFresh(true);
    const t = setTimeout(() => setFresh(false), 2400);
    return () => clearTimeout(t);
  }, [phone, screen, flashcardsSiblingSwitch]);
  const content = <Fragment key={screenKey(screen, dataKey)}>{page}</Fragment>;
  if (phone) {
    const phoneCls = flashcardsSiblingSwitch
      ? ""
      : tileOrigin
        ? "m-screen-zoom"
        : navDir === "push"
          ? "m-nav-push"
          : navDir === "pop"
            ? "m-nav-pop"
            : "m-screen-in";
    return (
      <div
        key={screen}
        style={tileOrigin ? { transformOrigin: `${tileOrigin.x}% ${tileOrigin.y}%` } : undefined}
        className={cn(phoneCls, fresh && "is-fresh")}
      >
        {content}
      </div>
    );
  }
  if (roomMode === "study") {
    return (
      <div key={screen} className="page-in et-screen-in screen-study is-room" data-app-room={screen}>
        <div className="screen-study-scroll" data-study-scroll>{content}</div>
      </div>
    );
  }
  if (roomMode === "fill") {
    return (
      <div key={screen} className="page-in et-screen-in screen-fill is-room" data-app-room={screen}>
        {content}
      </div>
    );
  }
  return (
    <div key={screen} className="page-in et-screen-in" data-app-room={screen}>
      {content}
    </div>
  );
});
