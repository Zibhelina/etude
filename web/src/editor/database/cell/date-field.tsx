import { useState } from "react";
import { DATE_REMINDS, type DatabaseDate, type DatabaseDateRemind } from "../../../../../src/core/database.ts";
import { dt, MenuSelect } from "../shared";
import { COMMON_TIMEZONES, REMIND_KEYS, dateValue, localTimeZone } from "./date-value";
import type { FieldProps } from "./value";

export function DateField({ p, value, change, close }: FieldProps) {
  const date = dateValue(value);
  const [start, setStart] = useState(date?.start ?? "");
  const [hasEnd, setHasEnd] = useState(Boolean(date?.end));
  const [end, setEnd] = useState(date?.end ?? "");
  const [time, setTime] = useState(date?.includeTime ?? !!start.includes("T"));
  const [remind, setRemind] = useState<DatabaseDateRemind>(date?.remind ?? "none");
  const [timeZone, setTimeZone] = useState(date?.timeZone ?? "");

  const fmt = (s: string, withTime = time) =>
    s && withTime ? (s.includes("T") ? s.slice(0, 16) : s + "T09:00") : s.slice(0, 10);
  const type = time ? "datetime-local" : "date";

  const localTz = localTimeZone();
  const tzOptions = [
    { value: "", label: `${dt("default")} (${localTz})` },
    ...[...new Set([...COMMON_TIMEZONES, ...(timeZone && !COMMON_TIMEZONES.includes(timeZone as (typeof COMMON_TIMEZONES)[number]) ? [timeZone] : [])])].map(
      (tz) => ({ value: tz, label: tz }),
    ),
  ];

  const effectiveEnd = hasEnd ? end : "";
  const invalidRange = Boolean(effectiveEnd && fmt(start) > fmt(effectiveEnd));

  return (
    <>
      <label>
        {p.name}
        <input autoFocus type={type} value={fmt(start)} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={hasEnd}
          onChange={(e) => {
            setHasEnd(e.target.checked);
            if (!e.target.checked) setEnd("");
            else if (!end && start) setEnd(fmt(start));
          }}
        />
        {dt("endDate")}
      </label>
      {hasEnd && (
        <label>
          {dt("end")}
          <input type={type} min={fmt(start)} value={fmt(end)} onChange={(e) => setEnd(e.target.value)} />
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={time}
          onChange={() => {
            const nextTime = !time;
            setTime(nextTime);
            setStart(fmt(start, nextTime));
            if (hasEnd) setEnd(fmt(end, nextTime));
          }}
        />
        {dt("includeTime")}
      </label>
      <label>
        {dt("remind")}
        <MenuSelect
          name={dt("remind")}
          value={remind}
          options={DATE_REMINDS.map((r) => ({ value: r, label: dt(REMIND_KEYS[r]) }))}
          change={(next) => setRemind(next as DatabaseDateRemind)}
        />
      </label>
      {time && (
        <label>
          {dt("timeZone")}
          <MenuSelect name={dt("timeZone")} value={timeZone} options={tzOptions} change={setTimeZone} />
        </label>
      )}
      <div className="db-line db-end">
        <button
          type="button"
          onClick={() => {
            change(null);
            close();
          }}
        >
          {dt("clear")}
        </button>
        <button
          type="button"
          className="db-primary"
          disabled={!start || invalidRange}
          onClick={() => {
            const next: DatabaseDate = {
              start: fmt(start),
              ...(effectiveEnd ? { end: fmt(effectiveEnd) } : {}),
              ...(time ? { includeTime: true } : { includeTime: false }),
              ...(remind !== "none" ? { remind } : {}),
              ...(time && timeZone ? { timeZone } : {}),
            };
            change(next);
            close();
          }}
        >
          {dt("apply")}
        </button>
      </div>
    </>
  );
}
