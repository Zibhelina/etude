import type { CSSProperties } from "react";
import { ArrowUpRight, Check, UserPlus } from "lucide-react";
import {
  rowTitle,
  type DatabaseDate,
  type DatabaseOption,
  type DatabaseProperty,
  type FormQuestion,
} from "../../../../../src/core/database.ts";
import { dateValue, FilePicker, Pill } from "../cell";
import { dt, MenuSelect, personLabel, Pop, strings, tone } from "../shared";
import type { FormDraft } from "./use-form-editor";
import type { FormAnswers } from "./use-form-response";

export function fillInput(
  draft: FormDraft,
  fill: FormAnswers,
  q: FormQuestion,
  p: DatabaseProperty,
  errId: string,
  hasError: boolean,
) {
  const { db, target, actor, addPersonOption, canEdit, uid } = draft;
  const {
    answers, rawNumbers, setRawNumbers, personDraft, setPersonDraft, relationQuery, setRelationQuery, setAnswer,
  } = fill;
  const val = answers[p.id];
  const fieldId = `db-form-${uid}-${q.id}`;
  const fieldName = `db_field_${q.propertyId}`;
  const invalidProps = {
    id: fieldId,
    name: fieldName,
    "aria-invalid": hasError || undefined,
    "aria-describedby": hasError ? errId : undefined,
  };

  switch (p.type) {
    case "title":
    case "text":
      if (p.type === "text" && q.longAnswer) {
        return (
          <textarea
            rows={4}
            value={typeof val === "string" ? val : ""}
            placeholder={dt("yourAnswer")}
            style={{ width: "100%", resize: "vertical" }}
            {...invalidProps}
            onChange={(e) => setAnswer(p.id, e.target.value)}
          />
        );
      }
      return (
        <input
          type="text"
          value={typeof val === "string" ? val : ""}
          placeholder={dt("yourAnswer")}
          style={{ width: "100%" }}
          {...invalidProps}
          onChange={(e) => setAnswer(p.id, e.target.value)}
        />
      );

    case "number":
      return (
        <div className="db-line" style={{ gap: 8 }}>
          <input
            type="number"
            step="any"
            min={p.numberMin}
            max={p.numberMax}
            value={rawNumbers[p.id] ?? ""}
            placeholder={p.format === "percent" ? "0–100" : "0"}
            style={{ width: "100%" }}
            {...invalidProps}
            onChange={(e) => {
              const text = e.target.value;
              setRawNumbers((prev) => ({ ...prev, [p.id]: text }));
              const n = Number(text);
              setAnswer(p.id, text.trim() !== "" && Number.isFinite(n) ? n : null);
            }}
          />
          {p.format === "percent" && <span className="db-muted">%</span>}
          {p.format === "currency" && <span className="db-muted">{p.currency ?? "USD"}</span>}
        </div>
      );

    case "url":
      return (
        <input
          type="url"
          value={typeof val === "string" ? val : ""}
          placeholder="https://example.com"
          style={{ width: "100%" }}
          {...invalidProps}
          onChange={(e) => setAnswer(p.id, e.target.value)}
        />
      );

    case "email":
      return (
        <input
          type="email"
          value={typeof val === "string" ? val : ""}
          placeholder="name@example.com"
          style={{ width: "100%" }}
          {...invalidProps}
          onChange={(e) => setAnswer(p.id, e.target.value)}
        />
      );

    case "phone":
      return (
        <input
          type="tel"
          value={typeof val === "string" ? val : ""}
          placeholder="+1 (555) 000-0000"
          style={{ width: "100%" }}
          {...invalidProps}
          onChange={(e) => setAnswer(p.id, e.target.value)}
        />
      );

    case "checkbox":
      return (
        <label style={{ justifyContent: "flex-start", gap: 10, color: "var(--foreground)" }}>
          <input
            type="checkbox"
            checked={val === true}
            {...invalidProps}
            onChange={(e) => setAnswer(p.id, e.target.checked)}
          />
          <span>{q.label || p.name}</span>
          {q.required && (
            <span aria-hidden style={{ color: "var(--danger)", fontWeight: 600 }}>
              *
            </span>
          )}
        </label>
      );

    case "select":
    case "status": {
      const opts: DatabaseOption[] = p.options ?? [];
      if (q.optionsDisplay === "dropdown") {
        return (
          <MenuSelect
            name={q.label || p.name}
            value={typeof val === "string" ? val : ""}
            placeholder={dt("choose")}
            style={{ width: "100%" }}
            options={[
              { value: "", label: dt("none") },
              ...opts.map((o) => ({ value: o.id, label: <Pill option={o} /> })),
            ]}
            change={(next) => setAnswer(p.id, next || null)}
          />
        );
      }
      return (
        <div role="radiogroup" aria-label={q.label || p.name} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {opts.map((o) => {
            const selected = val === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={selected}
                style={{
                  border: `1px solid ${selected ? "var(--primary)" : "var(--et-tile-border)"}`,
                  background: selected ? "var(--active)" : "var(--et-input-bg)",
                  borderRadius: 8,
                  padding: "5px 10px",
                  color: "var(--foreground)",
                }}
                onClick={() => setAnswer(p.id, selected ? null : o.id)}
              >
                <Pill option={o} />
                {selected && <Check size={14} />}
              </button>
            );
          })}
          {!opts.length && <span className="db-muted">{dt("noOptions")}</span>}
        </div>
      );
    }

    case "multi_select": {
      const opts: DatabaseOption[] = p.options ?? [];
      const picked = strings(val);
      const toggle = (id: string) => {
        if (picked.includes(id)) {
          setAnswer(p.id, picked.filter((x) => x !== id));
        } else if (!q.maxSelections || picked.length < q.maxSelections) {
          setAnswer(p.id, [...picked, id]);
        }
      };
      if (q.optionsDisplay === "dropdown") {
        return (
          <Pop
            label={q.label || p.name}
            classes="db-select-trigger"
            body={() => (
              <div className="db-options">
                {opts.map((o) => {
                  const selected = picked.includes(o.id);
                  const maxed = !selected && !!q.maxSelections && picked.length >= q.maxSelections;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      className="db-action"
                      disabled={maxed}
                      onClick={() => toggle(o.id)}
                    >
                      <Pill option={o} />
                      {selected && <Check className="ml-auto" size={15} />}
                    </button>
                  );
                })}
                {!opts.length && <small>{dt("noOptions")}</small>}
              </div>
            )}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, flex: 1 }}>
              {picked.length ? (
                picked.map((id) => {
                  const o = opts.find((x) => x.id === id);
                  return o ? <Pill key={id} option={o} /> : null;
                })
              ) : (
                <span className="db-muted">{dt("choose")}</span>
              )}
            </div>
          </Pop>
        );
      }
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {opts.map((o) => {
              const selected = picked.includes(o.id);
              const maxed = !selected && !!q.maxSelections && picked.length >= q.maxSelections;
              return (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={maxed}
                  style={{
                    border: `1px solid ${selected ? "var(--primary)" : "var(--et-tile-border)"}`,
                    background: selected ? "var(--active)" : "var(--et-input-bg)",
                    borderRadius: 8,
                    padding: "5px 10px",
                    color: "var(--foreground)",
                  }}
                  onClick={() => toggle(o.id)}
                >
                  <Pill option={o} />
                  {selected && <Check size={14} />}
                </button>
              );
            })}
            {!opts.length && <span className="db-muted">{dt("noOptions")}</span>}
          </div>
          {q.maxSelections && (
            <small>
              {picked.length}/{q.maxSelections} {dt("selected")}
            </small>
          )}
        </div>
      );
    }

    case "date": {
      const d: DatabaseDate = dateValue(val) ?? { start: "" };
      const includeTime = !!d.includeTime || d.start.includes("T");
      const hasEnd = d.end !== undefined;
      const inputType = includeTime ? "datetime-local" : "date";
      const fmt = (s: string, withTime: boolean) =>
        !s ? "" : withTime ? (s.includes("T") ? s.slice(0, 16) : `${s}T09:00`) : s.slice(0, 10);
      const updateDate = (patch: Partial<DatabaseDate> & { clearEnd?: boolean }) => {
        const nextStart = patch.start !== undefined ? patch.start : d.start;
        const nextTime = patch.includeTime !== undefined ? patch.includeTime : includeTime;
        const nextEnd = patch.clearEnd ? undefined : patch.end !== undefined ? patch.end : d.end;
        if (!nextStart && !nextEnd) {
          setAnswer(p.id, null);
          return;
        }
        const out: DatabaseDate = { start: nextStart, ...(nextTime ? { includeTime: true } : {}) };
        if (nextEnd) out.end = nextEnd;
        setAnswer(p.id, out);
      };
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="db-line" style={{ gap: 8, flexWrap: "wrap" }}>
            <input
              type={inputType}
              value={fmt(d.start, includeTime)}
              style={{ flex: "1 1 180px" }}
              {...invalidProps}
              onChange={(e) => updateDate({ start: e.target.value })}
            />
            {hasEnd && (
              <input
                id={`${fieldId}-end`}
                name={`${fieldName}_end`}
                type={inputType}
                min={fmt(d.start, includeTime)}
                value={fmt(d.end ?? "", includeTime)}
                aria-label={dt("end")}
                style={{ flex: "1 1 180px" }}
                onChange={(e) => updateDate({ end: e.target.value })}
              />
            )}
          </div>
          <div className="db-line" style={{ gap: 14, flexWrap: "wrap" }}>
            <label className="db-form-check-label">
              <input
                id={`${fieldId}-has-end`}
                name={`${fieldName}_has_end`}
                type="checkbox"
                checked={hasEnd}
                onChange={(e) =>
                  e.target.checked
                    ? updateDate({ end: d.start ? fmt(d.start, includeTime) : "" })
                    : updateDate({ clearEnd: true })
                }
              />
              {dt("endDate")}
            </label>
            <label className="db-form-check-label">
              <input
                id={`${fieldId}-time`}
                name={`${fieldName}_time`}
                type="checkbox"
                checked={includeTime}
                onChange={(e) => {
                  const nextT = e.target.checked;
                  updateDate({
                    includeTime: nextT,
                    start: fmt(d.start, nextT),
                    ...(d.end ? { end: fmt(d.end, nextT) } : {}),
                  });
                }}
              />
              {dt("includeTime")}
            </label>
            {d.start && (
              <button type="button" className="db-form-mini-btn" onClick={() => setAnswer(p.id, null)}>
                {dt("clear")}
              </button>
            )}
          </div>
        </div>
      );
    }

    case "person": {
      const picked = strings(val);
      const candidateIds = [...new Set([...(actor ? [actor] : []), ...(db.people ?? []).map((x) => x.id), ...picked])];
      const togglePerson = (id: string) => {
        if (picked.includes(id)) {
          setAnswer(p.id, picked.filter((x) => x !== id));
        } else if (p.limit === 1) {
          setAnswer(p.id, [id]);
        } else {
          setAnswer(p.id, [...picked, id]);
        }
      };
      const draft = personDraft[p.id] ?? "";
      const handleAddPerson = () => {
        const clean = draft.trim();
        if (!clean) return;
        const added = addPersonOption(clean);
        setPersonDraft((prev) => ({ ...prev, [p.id]: "" }));
        setAnswer(p.id, p.limit === 1 ? [added.id] : [...new Set([...picked, added.id])]);
      };
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {candidateIds.map((id) => {
              const info = personLabel(db, id);
              const selected = picked.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selected}
                  style={{
                    border: `1px solid ${selected ? "var(--primary)" : "var(--et-tile-border)"}`,
                    background: selected ? "var(--active)" : "var(--et-input-bg)",
                    borderRadius: 9999,
                    padding: "3px 10px 3px 5px",
                    color: "var(--foreground)",
                    gap: 6,
                  }}
                  onClick={() => togglePerson(id)}
                >
                  <span
                    className="db-person-avatar"
                    style={{ "--tone": tone(info.color) } as CSSProperties}
                  >
                    {info.initials}
                  </span>
                  <span>{id === actor ? `${info.name} (${dt("me")})` : info.name}</span>
                  {selected && <Check size={13} />}
                </button>
              );
            })}
          </div>
          {canEdit && (
            <div className="db-line" style={{ gap: 6 }}>
              <input
                id={`${fieldId}-add-person`}
                name={`${fieldName}_add_person`}
                type="text"
                value={draft}
                placeholder={dt("addPerson")}
                aria-label={dt("addPerson")}
                className="db-grow"
                onChange={(e) => setPersonDraft((prev) => ({ ...prev, [p.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddPerson();
                  }
                }}
              />
              <button type="button" disabled={!draft.trim()} onClick={handleAddPerson}>
                <UserPlus size={14} />
                {dt("add")}
              </button>
            </div>
          )}
        </div>
      );
    }

    case "relation": {
      const relDb = target(p);
      const picked = strings(val);
      const qText = (relationQuery[p.id] ?? "").trim().toLowerCase();
      const rows = (relDb?.rows ?? []).filter((r) => !r.archived);
      const filtered = qText ? rows.filter((r) => (rowTitle(relDb!, r) || dt("untitled")).toLowerCase().includes(qText)) : rows;
      const toggleRel = (id: string) => {
        if (picked.includes(id)) setAnswer(p.id, picked.filter((x) => x !== id));
        else if (p.limit === 1) setAnswer(p.id, [id]);
        else setAnswer(p.id, [...picked, id]);
      };
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {rows.length > 5 && (
            <input
              id={`${fieldId}-rel-search`}
              name={`${fieldName}_search`}
              type="search"
              value={relationQuery[p.id] ?? ""}
              placeholder={dt("search")}
              aria-label={dt("search")}
              style={{ borderRadius: 9999, paddingInline: 12 }}
              onChange={(e) => setRelationQuery((prev) => ({ ...prev, [p.id]: e.target.value }))}
            />
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 168, overflowY: "auto" }}>
            {filtered.map((r) => {
              const selected = picked.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={selected}
                  style={{
                    border: `1px solid ${selected ? "var(--primary)" : "var(--et-tile-border)"}`,
                    background: selected ? "var(--active)" : "var(--et-input-bg)",
                    borderRadius: 8,
                    padding: "4px 10px",
                    color: "var(--foreground)",
                  }}
                  onClick={() => toggleRel(r.id)}
                >
                  <ArrowUpRight size={13} />
                  <span>{rowTitle(relDb!, r) || dt("untitled")}</span>
                  {selected && <Check size={13} />}
                </button>
              );
            })}
            {!filtered.length && <span className="db-muted">{relDb ? dt("noResults") : dt("unavailable")}</span>}
          </div>
        </div>
      );
    }

    case "files":
      return <FilePicker id={fieldId} name={fieldName} files={strings(val)} change={(paths) => setAnswer(p.id, paths)} />;

    case "verification": {
      const isVer = typeof val === "object" && val !== null && "state" in val && val.state === "verified";
      return (
        <label style={{ justifyContent: "flex-start", gap: 10, color: "var(--foreground)" }}>
          <input
            {...invalidProps}
            type="checkbox"
            checked={isVer}
            onChange={(e) =>
              setAnswer(p.id, e.target.checked ? { state: "verified", verifiedBy: actor, start: new Date().toISOString() } : { state: "unverified" })
            }
          />
          <span>{isVer ? dt("verified") : dt("unverified")}</span>
        </label>
      );
    }

    default:
      return null;
  }
}
