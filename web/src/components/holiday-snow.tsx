// Lightweight snowfall overlay split out of holiday.tsx so App.tsx does not pull settings-ui / Radix into boot.
import { useMemo, type CSSProperties } from "react";
import { useHoliday } from "@/lib/holiday";

/** A few slow flakes over the page (never on the study screen). */
export function HolidaySnow({ hidden }: { hidden?: boolean }) {
  const h = useHoliday();
  const flakes = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const r = (n: number) => ((Math.sin((i + 1) * 9301 + n * 49297) * 233280) % 1 + 1) % 1; // stable per flake
        const z = 2 + r(1) * 3;
        return {
          left: `${r(2) * 100}%`,
          width: z,
          height: z,
          "--o": 0.35 + r(3) * 0.35,
          "--dx": `${(r(4) - 0.5) * 80}px`,
          animationDuration: `${14 + r(5) * 12}s`,
          animationDelay: `${-r(6) * 26}s`,
        } as CSSProperties;
      }),
    [],
  );
  if (hidden || !h.active || !h.holidaySnow) return null;
  return (
    <div className="holiday-snow" aria-hidden>
      {flakes.map((s, i) => (
        <i key={i} style={s} />
      ))}
    </div>
  );
}
