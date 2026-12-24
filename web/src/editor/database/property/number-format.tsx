import { CURRENCIES } from "../../../../../src/core/database.ts";
import { Choice, colors, dt } from "../shared";
import type { Props } from "./constants";

export function NumberFormatControls({ p, patch, showBounds = false }: Props & { showBounds?: boolean }) {
  const invalidBounds =
    showBounds && p.numberMin !== undefined && p.numberMax !== undefined && p.numberMin > p.numberMax;
  return (
    <>
      <label>
        {dt("format")}
        <Choice
          name={dt("format")}
          options={["number", "integer", "percent", "currency"] as const}
          value={p.format ?? "number"}
          change={(format) => patch({ format })}
        />
      </label>
      {p.format === "currency" && (
        <label>
          {dt("currency")}
          <Choice
            raw
            name={dt("currency")}
            options={CURRENCIES}
            value={p.currency ?? "USD"}
            change={(currency) => patch({ currency })}
          />
        </label>
      )}
      <label>
        {dt("display")}
        <Choice
          name={dt("display")}
          options={["number", "bar", "ring"] as const}
          value={p.display ?? "number"}
          change={(display) => patch({ display })}
        />
      </label>
      {p.display && p.display !== "number" && (
        <>
          <label>
            {dt("divideBy")}
            <input
              type="number"
              min={0.01}
              step="any"
              value={p.max ?? 100}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                patch({ max: Number.isFinite(n) && n > 0 ? n : undefined });
              }}
            />
          </label>
          <label>
            {dt("color")}
            <Choice
              name={dt("color")}
              options={["primary", ...colors]}
              value={p.color ?? "primary"}
              change={(color) => patch({ color })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.showNumber !== false}
              onChange={(e) => patch({ showNumber: e.target.checked })}
            />
            {dt("showNumber")}
          </label>
        </>
      )}
      {showBounds && (
        <>
          <label>
            {dt("minValue")}
            <input
              type="number"
              step="any"
              placeholder={dt("none")}
              value={p.numberMin ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                patch({ numberMin: raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined });
              }}
            />
          </label>
          <label>
            {dt("maxValue")}
            <input
              type="number"
              step="any"
              placeholder={dt("none")}
              value={p.numberMax ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                patch({ numberMax: raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined });
              }}
            />
          </label>
          {invalidBounds && <small className="db-danger">{dt("minExceedsMax")}</small>}
        </>
      )}
    </>
  );
}
