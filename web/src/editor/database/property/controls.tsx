import { AGGREGATIONS, DATE_FORMATS, databaseId, TIME_FORMATS } from "../../../../../src/core/database.ts";
import { Choice, dt, Glyph, MenuSelect, PropertyChoice, useDb, type DatabaseProperty } from "../shared";
import { COMMON_TIMEZONES, DATE_FORMAT_LABELS, type Props, TIME_FORMAT_LABELS, VERIFY_DEFAULT_OPTIONS } from "./constants";
import { Options } from "./options-editor";
import { Formula } from "./formula-editor";
import { NumberFormatControls } from "./number-format";
import { ButtonActionsBuilder } from "./button-actions";

export function Controls({ p, patch }: Props) {
  const { choices, note, db, target } = useDb();
  const rel = db.properties.find((x) => x.id === p.relationId);
  const relTarget = p.type === "relation" ? target(p) : undefined;

  switch (p.type) {
    case "status":
    case "select":
    case "multi_select":
      return <Options p={p} patch={patch} />;

    case "formula":
      return (
        <>
          <Formula p={p} patch={patch} />
          <details className="db-prop-more">
            <summary>{dt("numberFormat")}</summary>
            <NumberFormatControls p={p} patch={patch} />
          </details>
        </>
      );

    case "unique_id":
      return (
        <label>
          {dt("prefix")}
          <input value={p.prefix ?? ""} onChange={(e) => patch({ prefix: e.target.value })} />
        </label>
      );

    case "title":
    case "text":
    case "url":
    case "email":
    case "phone":
      return (
        <label>
          <input type="checkbox" checked={!!p.wrap} onChange={(e) => patch({ wrap: e.target.checked })} />
          {dt("wrap")}
        </label>
      );

    case "date":
    case "created_time":
    case "last_edited_time": {
      const tzOptions = [
        { value: "", label: dt("default") },
        ...[
          ...new Set([
            ...COMMON_TIMEZONES,
            ...(p.timeZone && !COMMON_TIMEZONES.includes(p.timeZone as (typeof COMMON_TIMEZONES)[number]) ? [p.timeZone] : []),
          ]),
        ].map((tz) => ({ value: tz, label: tz })),
      ];
      return (
        <>
          <label>
            {dt("dateFormat")}
            <MenuSelect
              name={dt("dateFormat")}
              value={p.dateFormat ?? (p.type === "date" ? "short" : "short")}
              options={DATE_FORMATS.map((f) => ({ value: f, label: DATE_FORMAT_LABELS[f] }))}
              change={(v) => patch({ dateFormat: v as DatabaseProperty["dateFormat"] })}
            />
          </label>
          <label>
            {dt("timeFormat")}
            <MenuSelect
              name={dt("timeFormat")}
              value={p.timeFormat ?? "12_hour"}
              options={TIME_FORMATS.map((f) => ({ value: f, label: TIME_FORMAT_LABELS[f] }))}
              change={(v) => patch({ timeFormat: v as DatabaseProperty["timeFormat"] })}
            />
          </label>
          <label>
            {dt("timeZone")}
            <MenuSelect
              name={dt("timeZone")}
              value={p.timeZone ?? ""}
              options={tzOptions}
              change={(v) => patch({ timeZone: v || undefined })}
            />
          </label>
          {p.type === "date" && (
            <label>
              <input
                type="checkbox"
                checked={p.showInAgenda !== false}
                onChange={(e) => patch({ showInAgenda: e.target.checked })}
              />
              {dt("showInAgenda")}
            </label>
          )}
        </>
      );
    }

    case "relation": {
      const targetShowable = (relTarget?.properties ?? []).filter((x) => x.type !== "title" && x.type !== "button");
      const shownSet = new Set(p.showProperties ?? []);
      return (
        <>
          <label>
            {dt("database")}
            <MenuSelect
              name={dt("database")}
              value={p.databaseId ?? "self"}
              options={[
                { value: "self", label: dt("thisDatabase") },
                ...choices
                  .filter((n) => n.id !== note.id)
                  .map((n) => ({ value: n.id, label: n.title || dt("untitled") })),
              ]}
              change={(databaseId) =>
                patch({ databaseId, inverseId: undefined, inverseName: undefined, showProperties: undefined })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!p.inverseId}
              onChange={(e) =>
                patch(
                  e.target.checked
                    ? { inverseId: databaseId(), inverseName: note.title || dt("related") }
                    : { inverseId: undefined, inverseName: undefined },
                )
              }
            />
            {dt("twoWay")}
          </label>
          {p.inverseId && (
            <label>
              {dt("inverse")}
              <input value={p.inverseName ?? ""} onChange={(e) => patch({ inverseName: e.target.value })} />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={p.limit === 1}
              onChange={(e) => patch({ limit: e.target.checked ? 1 : undefined })}
            />
            {dt("limitToOnePage")}
          </label>
          {targetShowable.length > 0 && (
            <details className="db-prop-more">
              <summary>{dt("showPropertiesOnLinks")}</summary>
              <div className="db-checklist">
                {targetShowable.map((tp) => (
                  <label key={tp.id}>
                    <input
                      type="checkbox"
                      checked={shownSet.has(tp.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...shownSet, tp.id]
                          : [...shownSet].filter((id) => id !== tp.id);
                        patch({ showProperties: next.length ? next : undefined });
                      }}
                    />
                    <Glyph p={tp} />
                    <span className="truncate">{tp.name}</span>
                  </label>
                ))}
              </div>
            </details>
          )}
        </>
      );
    }

    case "rollup":
      return (
        <>
          <label>
            {dt("relation")}
            <PropertyChoice
              name={dt("relation")}
              value={p.relationId}
              options={db.properties.filter((x) => x.type === "relation")}
              change={(relationId) => patch({ relationId, targetId: undefined })}
            />
          </label>
          <label>
            {dt("property")}
            <PropertyChoice
              name={dt("property")}
              value={p.targetId}
              options={rel ? target(rel)?.properties ?? [] : []}
              change={(targetId) => patch({ targetId })}
            />
          </label>
          <label>
            {dt("calculate")}
            <Choice
              name={dt("calculate")}
              value={p.aggregation ?? "show_original"}
              options={AGGREGATIONS.filter((x) => x !== "none")}
              change={(aggregation) => patch({ aggregation })}
            />
          </label>
          <details className="db-prop-more">
            <summary>{dt("numberFormat")}</summary>
            <NumberFormatControls p={p} patch={patch} />
          </details>
        </>
      );

    case "number":
      return <NumberFormatControls p={p} patch={patch} showBounds />;

    case "person":
      return (
        <>
          <label>
            <input
              type="checkbox"
              checked={p.limit === 1}
              onChange={(e) => patch({ limit: e.target.checked ? 1 : undefined })}
            />
            {dt("limitToOnePerson")}
          </label>
          <label>
            {dt("default")}
            <MenuSelect
              name={dt("default")}
              value={p.defaultPerson ?? ""}
              options={[
                { value: "", label: dt("none") },
                { value: "created_by", label: dt("created_by") },
                ...(db.people ?? []).map((person) => ({ value: person.id, label: person.name })),
              ]}
              change={(v) => patch({ defaultPerson: v || undefined })}
            />
          </label>
        </>
      );

    case "button":
      return <ButtonActionsBuilder p={p} patch={patch} />;

    case "verification":
      return (
        <>
          <label>
            {dt("defaultExpiry")}
            <MenuSelect
              name={dt("defaultExpiry")}
              value={p.verificationDefaultDays == null ? "" : String(p.verificationDefaultDays)}
              options={VERIFY_DEFAULT_OPTIONS.map((o) => ({ value: o.value, label: dt(o.key) }))}
              change={(v) => patch({ verificationDefaultDays: v ? Number(v) : null })}
            />
          </label>
          <label>
            {dt("ownerProperty")}
            <PropertyChoice
              nullable
              name={dt("ownerProperty")}
              value={p.ownerPropertyId}
              options={db.properties.filter((x) => ["person", "created_by", "last_edited_by"].includes(x.type))}
              change={(v) => patch({ ownerPropertyId: v || undefined })}
            />
          </label>
        </>
      );

    default:
      return null;
  }
}
