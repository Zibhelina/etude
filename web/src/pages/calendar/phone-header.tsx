import { ChevronDown, ChevronLeft, ChevronRight, ListTodo, Plus, SlidersHorizontal } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { PhoneAskButton, PhoneGlassButton, PhoneMenuButton } from "@/components/phone-shell";
import type { PhoneAgendaMode } from "./calendar-prefs";
import { PhoneMonthGrid, PhoneViewPicker } from "./phone-month-grid";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";

interface PhoneCalendarHeaderProps {
  t: (key: string, params?: TranslateParams) => string;
  isPhone: boolean;
  tag: string;
  anchor: Date;
  railOpen: boolean;
  plannerOpen: boolean;
  plannerRemaining: number;
  phoneMode: PhoneAgendaMode;
  phoneMonthOpen: boolean;
  setPhoneMonthOpen: Dispatch<SetStateAction<boolean>>;
  phoneHeaderRef: RefObject<HTMLElement | null>;
  setPhoneMode: (next: PhoneAgendaMode) => void;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  setMobileSearchOpen: Dispatch<SetStateAction<boolean>>;
  todayKey: string;
  toggleRail: () => void;
  togglePlanner: () => void;
  handleNewEvent: () => void;
  hasHiddenFilter: boolean;
  anchorDayKey: string;
  phoneMonthHeading: string;
  goToPhoneDay: (d: Date) => void;
  stepPhoneMonth: (dir: -1 | 1) => void;
  phoneBusyDays: Set<string>;
}

export function PhoneCalendarHeader({ t, isPhone, tag, anchor, railOpen, plannerOpen, plannerRemaining, phoneMode, phoneMonthOpen, setPhoneMonthOpen, phoneHeaderRef, setPhoneMode, setSearchOpen, setMobileSearchOpen, todayKey, toggleRail, togglePlanner, handleNewEvent, hasHiddenFilter, anchorDayKey, phoneMonthHeading, goToPhoneDay, stepPhoneMonth, phoneBusyDays }: PhoneCalendarHeaderProps) {
  return (
    <header ref={phoneHeaderRef} className="cal-phone-toolbar" data-phone-agenda-header>
      <div className="cal-phone-nav-row">
        <div className="cal-phone-nav-left">
          {isPhone && <PhoneMenuButton />}
        </div>

        <div className="cal-phone-nav-right">
          <button
            type="button"
            className="cal-phone-new-btn"
            onClick={() => {
              haptic("light");
              handleNewEvent();
            }}
            aria-label={t("calendar.newEvent")}
          >
            <Plus className="size-[20px]" strokeWidth={2.2} />
          </button>

          <PhoneGlassButton
            label={t("calendar.planner.title")}
            aria-expanded={plannerOpen}
            data-active={plannerOpen ? "true" : undefined}
            onClick={() => {
              setMobileSearchOpen(false);
              setSearchOpen(false);
              togglePlanner();
            }}
            className="cal-phone-btn"
          >
            <ListTodo className="size-[18px]" strokeWidth={1.9} />
            {!plannerOpen && plannerRemaining > 0 && <span aria-hidden="true" className="cal-phone-filter-dot" />}
          </PhoneGlassButton>

          <PhoneGlassButton
            label={t("calendar.filters")}
            aria-expanded={railOpen}
            data-active={railOpen || hasHiddenFilter ? "true" : undefined}
            onClick={() => {
              setMobileSearchOpen(false);
              setSearchOpen(false);
              toggleRail();
            }}
            className="cal-phone-btn"
          >
            <SlidersHorizontal className="size-[18px]" strokeWidth={1.9} />
            {!railOpen && hasHiddenFilter && <span aria-hidden="true" className="cal-phone-filter-dot" />}
          </PhoneGlassButton>

          <PhoneAskButton />
        </div>
      </div>

      <div className="cal-p-mast">
        <div className="cal-p-mast-left">
          <h1 className="cal-p-mast-title">
            <button
              type="button"
              className="cal-p-month-toggle"
              aria-expanded={phoneMonthOpen}
              onClick={() => {
                haptic("light");
                setPhoneMonthOpen((v) => !v);
              }}
            >
              <span className="truncate">{phoneMonthHeading}</span>
              <ChevronDown className="cal-p-month-chev size-4 shrink-0" strokeWidth={2.3} aria-hidden="true" />
            </button>
          </h1>
        </div>

        {anchorDayKey !== todayKey && (
          <button
            type="button"
            className="cal-p-today-btn"
            onClick={() => {
              haptic("light");
              goToPhoneDay(new Date());
            }}
          >
            {t("home.upcoming.today")}
          </button>
        )}

        {phoneMonthOpen && (
          <div className="cal-p-month-inline-steps">
            <button
              type="button"
              className="cal-p-month-step"
              aria-label={t("home.calendar.previousMonth")}
              onClick={() => {
                haptic("selection");
                stepPhoneMonth(-1);
              }}
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              className="cal-p-month-step"
              aria-label={t("home.calendar.nextMonth")}
              onClick={() => {
                haptic("selection");
                stepPhoneMonth(1);
              }}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
        <PhoneViewPicker
          view={phoneMonthOpen ? "month" : phoneMode}
          iconOnly={phoneMonthOpen}
          onChange={(next) => {
            setPhoneMonthOpen(next === "month");
            if (next !== "month") setPhoneMode(next);
          }}
        />
      </div>

      <PhoneMonthGrid
        anchor={anchor}
        todayKey={todayKey}
        expanded={phoneMonthOpen}
        locale={tag}
        busyDays={phoneBusyDays}
        onSelectDay={goToPhoneDay}
        onStep={(dir) => {
          if (phoneMonthOpen) stepPhoneMonth(dir);
          else goToPhoneDay(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dir * 7));
        }}
      />
    </header>
  );
}
