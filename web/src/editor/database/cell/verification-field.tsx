import { useState } from "react";
import { formatDateValue } from "../../../../../src/core/database-query.ts";
import { verificationStatus } from "../../../../../src/core/database-structure.ts";
import { dayKey, dt, MenuSelect, personLabel, shift, toVerifyEndIso, useDb, verifyEndToDateInput } from "../shared";
import { activeLocale, localTimeZone } from "./date-value";
import { VerificationBadge, isVerificationObj } from "./rich-value";
import type { FieldProps } from "./value";

const VERIFY_PRESETS: readonly { value: string; days: number | null; key: string }[] = [
  { value: "7", days: 7, key: "verify7d" },
  { value: "30", days: 30, key: "verify30d" },
  { value: "90", days: 90, key: "verify90d" },
  { value: "180", days: 180, key: "verify6m" },
  { value: "365", days: 365, key: "verify1y" },
  { value: "none", days: null, key: "verifyIndefinitely" },
  { value: "custom", days: null, key: "verifyCustomDate" },
];

const VERIFY_PRESET_VALUES = new Set(VERIFY_PRESETS.map((item) => item.value));

export function VerificationField({ p, value, change, close, row, useVerifyAction }: FieldProps) {
  const { db, actor, verify } = useDb();
  const current = isVerificationObj(value) ? value : undefined;
  const status = verificationStatus(current);
  const defaultPreset = p.verificationDefaultDays != null && VERIFY_PRESET_VALUES.has(String(p.verificationDefaultDays))
    ? String(p.verificationDefaultDays)
    : p.verificationDefaultDays === null
      ? "none"
      : "90";
  const [preset, setPreset] = useState(defaultPreset);
  const [customEnd, setCustomEnd] = useState(() =>
    current?.end ? verifyEndToDateInput(current.end) : shift(dayKey(), 30),
  );

  const byName = current?.verifiedBy ? personLabel(db, current.verifiedBy).name : undefined;
  const formattedEnd = current?.end
    ? formatDateValue(current.end, { type: "date", dateFormat: "short", timeZone: localTimeZone() }, activeLocale())
    : "";

  const applyVerify = () => {
    const isCustom = preset === "custom";
    const days = preset === "none" ? null : isCustom ? undefined : Number(preset);
    const endIso = isCustom && customEnd ? toVerifyEndIso(customEnd) : undefined;
    if (useVerifyAction && row) {
      verify(row, p, isCustom ? { state: "verified", end: endIso ?? null } : { state: "verified", days });
    } else {
      const nowIso = new Date().toISOString();
      const computedEnd = isCustom
        ? endIso ?? null
        : days === null || days === undefined
          ? null
          : new Date(Date.now() + days * 86_400_000).toISOString();
      change({
        state: "verified",
        ...(actor ? { verifiedBy: actor } : {}),
        start: nowIso,
        end: computedEnd,
      });
    }
    close();
  };

  const removeVerify = () => {
    if (useVerifyAction && row) {
      verify(row, p, { state: "unverified" });
    } else {
      change({ state: "unverified" });
    }
    close();
  };

  return (
    <div className="db-verify-pop">
      <div className="db-verify-summary">
        <VerificationBadge raw={value} resolved={undefined} db={db} />
        {byName && <small>{dt("verifiedBy")}: {byName}</small>}
        {status !== "unverified" && (
          <small>{current?.end ? `${dt("expires")}: ${formattedEnd}` : dt("indefinitely")}</small>
        )}
      </div>
      <label>
        {dt("duration")}
        <MenuSelect
          name={dt("duration")}
          value={preset}
          options={VERIFY_PRESETS.map((item) => ({
            value: item.value,
            label: dt(item.key),
          }))}
          change={setPreset}
        />
      </label>
      {preset === "custom" && (
        <label>
          {dt("expires")}
          <input type="date" min={dayKey()} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
        </label>
      )}
      <div className="db-line db-end">
        {status !== "unverified" && (
          <button type="button" className="db-danger mr-auto" onClick={removeVerify}>
            {dt("removeVerification")}
          </button>
        )}
        <button
          type="button"
          className="db-primary"
          disabled={preset === "custom" && (!customEnd || customEnd < dayKey())}
          onClick={applyVerify}
        >
          {dt(status === "unverified" ? "verify" : "reverify")}
        </button>
      </div>
    </div>
  );
}
