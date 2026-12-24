import type { CalendarOccurrence } from "@/lib/api";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { AgendaSweep } from "./phone-ui";
import type { PhoneTimedEntry } from "./calendar-utils";
import type { PhoneAgendaMode } from "./calendar-prefs";
import { PhoneDayDial } from "./phone-day-dial";
import { type PhoneAllDayRowItem, PhoneAllDaySection, PhoneHourlyTimeline, PhoneScheduleRows } from "./phone-schedule";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";

interface PhoneCalendarBodyProps {
  t: (key: string, params?: TranslateParams) => string;
  anchor: Date;
  phoneMode: PhoneAgendaMode;
  phoneMonthOpen: boolean;
  phoneDialKey: string | null;
  setPhoneDialKey: Dispatch<SetStateAction<string | null>>;
  phoneDoneKeys: ReadonlySet<string>;
  togglePhoneDone: (key: string) => boolean;
  phoneScrollRef: RefObject<HTMLDivElement | null>;
  todayKey: string;
  handleOpenStudy: (dk: string) => void;
  handleClickEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
  handleCreateRange: (startAt: string, endAt: string) => void;
  anchorDayKey: string;
  phoneDayLoaded: boolean;
  phoneTimedEntries: PhoneTimedEntry[];
  phoneDueCount: number;
  phoneAllDayItems: PhoneAllDayRowItem[];
  phoneNowMin: number;
  syncPhoneFade: () => void;
}

export function PhoneCalendarBody({ t, anchor, phoneMode, phoneMonthOpen, phoneDialKey, setPhoneDialKey, phoneDoneKeys, togglePhoneDone, phoneScrollRef, todayKey, handleOpenStudy, handleClickEvent, handleCreateRange, anchorDayKey, phoneDayLoaded, phoneTimedEntries, phoneDueCount, phoneAllDayItems, phoneNowMin, syncPhoneFade }: PhoneCalendarBodyProps) {
  return (
    <div ref={phoneScrollRef} className="cal-p-scroll" data-phone-agenda-body={phoneMode} onScroll={syncPhoneFade}>
      {!phoneDayLoaded ? (
        <AgendaSweep mode={phoneMode} label={t("decks.common.loading")} />
      ) : phoneMode === "dial" ? (
        <div key={anchorDayKey} className="cal-p-day">
          <PhoneDayDial
            timed={phoneTimedEntries}
            doneKeys={phoneDoneKeys}
            selectedKey={phoneDialKey}
            onSelectKey={setPhoneDialKey}
            onOpenEvent={handleClickEvent}
          />
          <PhoneAllDaySection items={phoneAllDayItems} showHeading={!phoneMonthOpen} />
          <PhoneScheduleRows
            timed={phoneTimedEntries}
            compact={false}
            doneKeys={phoneDoneKeys}
            selectedKey={phoneDialKey}
            onToggleDone={togglePhoneDone}
            onSelectKey={(key) => {
              setPhoneDialKey((prev) => {
                const next = prev === key ? null : key;
                if (next && phoneScrollRef.current && phoneScrollRef.current.scrollTop > 0) {
                  phoneScrollRef.current.scrollTo({
                    top: 0,
                    behavior: prefersReducedMotion() ? "auto" : "smooth",
                  });
                }
                return next;
              });
            }}
            onOpenEvent={handleClickEvent}
          />
        </div>
      ) : phoneMode === "timeline" ? (
        <div key={anchorDayKey} className="cal-p-day">
          <PhoneAllDaySection items={phoneAllDayItems} showHeading={false} />
          <PhoneHourlyTimeline
            timed={phoneTimedEntries}
            isToday={anchorDayKey === todayKey}
            nowMin={phoneNowMin}
            dueCount={phoneDueCount}
            doneKeys={phoneDoneKeys}
            onToggleDone={togglePhoneDone}
            onOpenEvent={handleClickEvent}
            onOpenStudy={() => handleOpenStudy(anchorDayKey)}
            onCreateAt={(min) => {
              const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, min);
              handleCreateRange(start.toISOString(), new Date(start.getTime() + 3_600_000).toISOString());
            }}
          />
        </div>
      ) : (
        <div key={anchorDayKey} className="cal-p-day">
          <PhoneAllDaySection items={phoneAllDayItems} showHeading={!phoneMonthOpen} />
          <PhoneScheduleRows
            timed={phoneTimedEntries}
            compact
            doneKeys={phoneDoneKeys}
            selectedKey={null}
            onToggleDone={togglePhoneDone}
            onSelectKey={() => {}}
            onOpenEvent={handleClickEvent}
          />
        </div>
      )}
    </div>
  );
}
