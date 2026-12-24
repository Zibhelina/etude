import { useEffect } from "react";
import type { CalendarOccurrence } from "@/lib/api";
import { stepAnchor, type CalendarView } from "./calendar-utils";
import { isTypingTarget } from "./calendar-prefs";
import type { Dispatch, RefObject, SetStateAction } from "react";

interface CalendarKeysInput {
  view: CalendarView;
  setAnchor: Dispatch<SetStateAction<Date>>;
  railOpen: boolean;
  setRailOpen: Dispatch<SetStateAction<boolean>>;
  plannerOpen: boolean;
  setPlannerOpen: Dispatch<SetStateAction<boolean>>;
  popover: { event: CalendarOccurrence; rect: DOMRect; } | null;
  setPopover: Dispatch<SetStateAction<{ event: CalendarOccurrence; rect: DOMRect; } | null>>;
  searchOpen: boolean;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  mobileSearchOpen: boolean;
  setMobileSearchOpen: Dispatch<SetStateAction<boolean>>;
  searchRef: RefObject<HTMLInputElement | null>;
  shellRef: RefObject<HTMLDivElement | null>;
  isRailOverlay: boolean;
  isPlannerOverlay: boolean;
  isCompactSearch: boolean;
  isCompactWeek: boolean;
  setView: (next: CalendarView) => void;
  togglePlanner: () => void;
  handleNewEvent: () => void;
}

export function useCalendarKeys({ view, setAnchor, railOpen, setRailOpen, plannerOpen, setPlannerOpen, popover, setPopover, searchOpen, setSearchOpen, mobileSearchOpen, setMobileSearchOpen, searchRef, shellRef, isRailOverlay, isPlannerOverlay, isCompactSearch, isCompactWeek, setView, togglePlanner, handleNewEvent }: CalendarKeysInput) {
  // Keyboard shortcuts (inactive while typing, unfocused in split view, or when a dialog is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
      if (shellRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const hasOverlay = !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])');
      if (e.key === "Escape") {
        if (popover) {
          e.preventDefault();
          setPopover(null);
          return;
        }
        if (hasOverlay) return;
        if (searchOpen || mobileSearchOpen) {
          e.preventDefault();
          setSearchOpen(false);
          setMobileSearchOpen(false);
          searchRef.current?.blur();
          return;
        }
        if (isPlannerOverlay && plannerOpen) {
          e.preventDefault();
          setPlannerOpen(false);
          return;
        }
        if (isRailOverlay && railOpen) {
          e.preventDefault();
          setRailOpen(false);
        }
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (hasOverlay) return;

      const low = e.key.toLowerCase();
      if (low === "d") {
        e.preventDefault();
        setView("day");
      } else if (low === "w") {
        e.preventDefault();
        setView("week");
      } else if (low === "m") {
        e.preventDefault();
        setView("month");
      } else if (low === "y") {
        e.preventDefault();
        setView("year");
      } else if (low === "a") {
        e.preventDefault();
        setView("agenda");
      } else if (low === "t") {
        e.preventDefault();
        setAnchor(new Date());
      } else if (e.key === "ArrowLeft" || low === "k") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, -1, isCompactWeek));
      } else if (e.key === "ArrowRight" || low === "j") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, 1, isCompactWeek));
      } else if (low === "p") {
        e.preventDefault();
        togglePlanner();
      } else if (low === "c" || low === "n") {
        e.preventDefault();
        handleNewEvent();
      } else if (e.key === "/") {
        e.preventDefault();
        if (isCompactSearch) setMobileSearchOpen(true);
        window.setTimeout(() => {
          searchRef.current?.focus();
          setSearchOpen(true);
        }, 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, popover, searchOpen, mobileSearchOpen, railOpen, plannerOpen, setView, isRailOverlay, isPlannerOverlay, isCompactWeek, isCompactSearch, togglePlanner, handleNewEvent]);
}
