import { Plus, X } from "lucide-react";
import {
  isComputed,
  isSafeOpenTarget,
  type ActionPropValue,
  type DatabaseActionStep,
} from "../../../../../src/core/database.ts";
import {
  Choice,
  colors,
  dayKey,
  defaultActionPropValue,
  dt,
  MenuSelect,
  moved,
  Pop,
  PropertyChoice,
  Reorder,
  useDb,
  type DatabaseProperty,
} from "../shared";
import { type Props, VERIFY_DEFAULT_OPTIONS } from "./constants";

const ACTION_STEP_TYPES: readonly { type: DatabaseActionStep["type"]; key: string }[] = [
  { type: "edit_row", key: "actionEditProp" },
  { type: "add_row", key: "actionAddRow" },
  { type: "verify_row", key: "actionVerifyRow" },
  { type: "archive_row", key: "actionArchiveRow" },
  { type: "confirm", key: "actionConfirm" },
  { type: "open_page", key: "actionOpenPage" },
  { type: "notify", key: "actionNotify" },
];

function defaultStep(type: DatabaseActionStep["type"]): DatabaseActionStep {
  switch (type) {
    case "edit_row":
      return { type: "edit_row", mode: "set", props: {} };
    case "add_row":
      return { type: "add_row", databaseId: "self", props: {} };
    case "verify_row":
      return { type: "verify_row", state: "verified", days: 90 };
    case "archive_row":
      return { type: "archive_row" };
    case "confirm":
      return { type: "confirm", title: dt("confirmDefaultTitle") };
    case "open_page":
      return { type: "open_page", target: "this" };
    case "notify":
      return { type: "notify", message: dt("initial.done") };
  }
}

function ActionPropsEditor({
  propsMap,
  targetProperties,
  onChange,
}: {
  propsMap: Record<string, ActionPropValue>;
  targetProperties: DatabaseProperty[];
  onChange: (next: Record<string, ActionPropValue>) => void;
}) {
  const editable = targetProperties.filter((x) => !isComputed(x.type));
  const entries = Object.entries(propsMap);

  const setEntry = (oldKey: string, nextKey: string, nextVal: ActionPropValue) => {
    const copy: Record<string, ActionPropValue> = {};
    for (const [k, v] of Object.entries(propsMap)) {
      if (k === oldKey) copy[nextKey] = nextVal;
      else copy[k] = v;
    }
    onChange(copy);
  };

  const removeEntry = (key: string) => {
    const copy = { ...propsMap };
    delete copy[key];
    onChange(copy);
  };

  const addEntry = () => {
    const nextProp = editable.find((x) => !Object.hasOwn(propsMap, x.id)) ?? editable[0];
    if (!nextProp) return;
    onChange({ ...propsMap, [nextProp.id]: defaultActionPropValue(nextProp) });
  };

  return (
    <div className="db-action-props">
      {entries.map(([key, val]) => {
        const prop = editable.find((x) => x.id === key);
        const renderValueControl = () => {
          if (!prop) {
            return (
              <input
                className="db-grow"
                value={String(val ?? "")}
                onChange={(e) => setEntry(key, key, e.target.value)}
              />
            );
          }
          if (prop.type === "checkbox") {
            return (
              <Choice
                name={prop.name}
                options={["true", "false"] as const}
                value={val === true ? "true" : "false"}
                change={(v) => setEntry(key, key, v === "true")}
              />
            );
          }
          if (prop.options) {
            const cur = Array.isArray(val) ? String(val[0] ?? "") : String(val ?? "");
            return (
              <MenuSelect
                name={prop.name}
                value={cur}
                placeholder={dt("choose")}
                options={prop.options.map((o) => ({ value: o.id, label: o.name }))}
                change={(nextId) => setEntry(key, key, prop.type === "multi_select" ? (nextId ? [nextId] : []) : nextId)}
              />
            );
          }
          if (prop.type === "date") {
            const preset = val === "@today" || val === "@now" ? val : "custom";
            const dateStr =
              typeof val === "string" && val !== "@today" && val !== "@now"
                ? val
                : val && typeof val === "object" && "start" in val && typeof val.start === "string"
                  ? val.start
                  : "";
            return (
              <div className="db-line db-grow">
                <MenuSelect
                  name={prop.name}
                  value={preset}
                  options={[
                    { value: "@today", label: "@today" },
                    { value: "@now", label: "@now" },
                    { value: "custom", label: dt("customDate") },
                  ]}
                  change={(v) => setEntry(key, key, v === "custom" ? dayKey() : (v as "@today" | "@now"))}
                />
                {preset === "custom" && (
                  <input
                    type="date"
                    value={dateStr.slice(0, 10)}
                    onChange={(e) => setEntry(key, key, e.target.value ? { start: e.target.value } : null)}
                  />
                )}
              </div>
            );
          }
          if (prop.type === "person") {
            return (
              <MenuSelect
                name={prop.name}
                value={val === "@me" ? "@me" : ""}
                options={[
                  { value: "@me", label: "@me" },
                  { value: "", label: dt("clear") },
                ]}
                change={(v) => setEntry(key, key, v === "@me" ? "@me" : [])}
              />
            );
          }
          if (prop.type === "verification") {
            const state = typeof val === "object" && val !== null && "state" in val && val.state === "verified" ? "verified" : "unverified";
            return (
              <MenuSelect
                name={prop.name}
                value={state}
                options={[
                  { value: "verified", label: dt("verified") },
                  { value: "unverified", label: dt("unverified") },
                ]}
                change={(nextState) =>
                  setEntry(
                    key,
                    key,
                    nextState === "verified" ? { state: "verified", start: new Date().toISOString() } : { state: "unverified" },
                  )
                }
              />
            );
          }
          if (prop.type === "number") {
            return (
              <input
                type="number"
                step="any"
                className="db-grow"
                value={typeof val === "number" ? val : ""}
                onChange={(e) => setEntry(key, key, e.target.value.trim() ? Number(e.target.value) : null)}
              />
            );
          }
          return (
            <input
              className="db-grow"
              placeholder="@now, @today, @me…"
              value={String(val ?? "")}
              onChange={(e) => setEntry(key, key, e.target.value)}
            />
          );
        };

        return (
          <div className="db-line db-action-prop-row" key={key}>
            <PropertyChoice
              name={dt("property")}
              value={key}
              options={editable}
              change={(nextId) => {
                if (nextId === key || Object.hasOwn(propsMap, nextId)) return;
                const nextProp = editable.find((x) => x.id === nextId);
                setEntry(key, nextId, defaultActionPropValue(nextProp));
              }}
            />
            {renderValueControl()}
            <button type="button" title={dt("remove")} onClick={() => removeEntry(key)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
      {editable.length > 0 && (
        <button type="button" className="db-action" onClick={addEntry}>
          <Plus size={14} />
          {dt("setProperty")}
        </button>
      )}
    </div>
  );
}

export function ButtonActionsBuilder({ p, patch }: Props) {
  const { db, choices, note, related } = useDb();
  const steps = p.actions ?? [];

  const updateStep = (index: number, next: DatabaseActionStep) => {
    patch({ actions: steps.map((s, i) => (i === index ? next : s)) });
  };
  const removeStep = (index: number) => {
    patch({ actions: steps.filter((_, i) => i !== index) });
  };
  const moveStep = (from: number, to: number) => {
    patch({ actions: moved(steps, from, to) });
  };

  return (
    <div className="db-action-builder">
      <label>
        {dt("buttonLabel")}
        <input
          placeholder={p.name || dt("button")}
          value={p.buttonLabel ?? ""}
          onChange={(e) => patch({ buttonLabel: e.target.value })}
        />
      </label>
      <label>
        {dt("color")}
        <Choice
          name={dt("color")}
          options={["primary", ...colors]}
          value={p.buttonColor ?? "primary"}
          change={(buttonColor) => patch({ buttonColor })}
        />
      </label>

      <div className="db-label">{dt("steps")}</div>
      {steps.map((step, i) => {
        const meta = ACTION_STEP_TYPES.find((x) => x.type === step.type);
        return (
          <div className="db-action-card" key={i}>
            <div className="db-line db-action-card-head">
              <span className="db-action-step-num">{i + 1}</span>
              <strong className="db-grow">{meta ? dt(meta.key) : step.type}</strong>
              <Reorder i={i} n={steps.length} move={(to) => moveStep(i, to)} />
              <button type="button" title={dt("remove")} onClick={() => removeStep(i)}>
                <X size={14} />
              </button>
            </div>

            {step.type === "edit_row" && (
              <>
                <label>
                  {dt("mode")}
                  <Choice
                    name={dt("mode")}
                    options={["set", "add", "remove"] as const}
                    value={step.mode ?? "set"}
                    change={(mode) => updateStep(i, { ...step, mode })}
                  />
                </label>
                <ActionPropsEditor
                  propsMap={step.props}
                  targetProperties={db.properties}
                  onChange={(nextProps) => updateStep(i, { ...step, props: nextProps })}
                />
              </>
            )}

            {step.type === "add_row" && (() => {
              const isSelf = !step.databaseId || step.databaseId === "self";
              const targetDb = isSelf ? db : related[step.databaseId!];
              return (
                <>
                  <label>
                    {dt("database")}
                    <MenuSelect
                      name={dt("database")}
                      value={step.databaseId ?? "self"}
                      options={[
                        { value: "self", label: dt("thisDatabase") },
                        ...choices
                          .filter((n) => n.id !== note.id)
                          .map((n) => ({ value: n.id, label: n.title || dt("untitled") })),
                      ]}
                      change={(databaseId) =>
                        updateStep(i, {
                          ...step,
                          databaseId,
                          templateId: undefined,
                          props: {},
                        })
                      }
                    />
                  </label>
                  {isSelf && db.templates.length > 0 && (
                    <label>
                      {dt("template")}
                      <MenuSelect
                        name={dt("template")}
                        value={step.templateId ?? ""}
                        options={[
                          { value: "", label: dt("default") },
                          ...db.templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
                        ]}
                        change={(v) => updateStep(i, { ...step, templateId: v || undefined })}
                      />
                    </label>
                  )}
                  {targetDb && (
                    <ActionPropsEditor
                      propsMap={step.props ?? {}}
                      targetProperties={targetDb.properties}
                      onChange={(nextProps) => updateStep(i, { ...step, props: nextProps })}
                    />
                  )}
                </>
              );
            })()}

            {step.type === "verify_row" && (
              <>
                <label>
                  {dt("state")}
                  <Choice
                    name={dt("state")}
                    options={["verified", "unverified"] as const}
                    value={step.state}
                    change={(state) => updateStep(i, { ...step, state })}
                  />
                </label>
                {step.state === "verified" && (
                  <label>
                    {dt("duration")}
                    <MenuSelect
                      name={dt("duration")}
                      value={step.days == null ? "" : String(step.days)}
                      options={VERIFY_DEFAULT_OPTIONS.map((o) => ({ value: o.value, label: dt(o.key) }))}
                      change={(v) => updateStep(i, { ...step, days: v ? Number(v) : null })}
                    />
                  </label>
                )}
              </>
            )}

            {step.type === "archive_row" && <small>{dt("archiveCurrentRow")}</small>}

            {step.type === "confirm" && (
              <>
                <label>
                  {dt("title")}
                  <input
                    value={step.title}
                    onChange={(e) => updateStep(i, { ...step, title: e.target.value })}
                  />
                </label>
                <label>
                  {dt("description")}
                  <input
                    value={step.body ?? ""}
                    onChange={(e) => updateStep(i, { ...step, body: e.target.value || undefined })}
                  />
                </label>
              </>
            )}

            {step.type === "open_page" && (() => {
              const mode = step.target === "this" || step.target === "created" ? step.target : "custom";
              const unsafe = !isSafeOpenTarget(step.target);
              return (
                <>
                  <label>
                    {dt("target")}
                    <MenuSelect
                      name={dt("target")}
                      value={mode}
                      options={[
                        { value: "this", label: dt("thisPage") },
                        { value: "created", label: dt("createdPage") },
                        { value: "custom", label: dt("customUrlOrPath") },
                      ]}
                      change={(v) =>
                        updateStep(i, { ...step, target: v === "custom" ? "https://" : v })
                      }
                    />
                  </label>
                  {mode === "custom" && (
                    <label>
                      {dt("url")}
                      <input
                        placeholder="https://example.org"
                        value={step.target}
                        onChange={(e) => updateStep(i, { ...step, target: e.target.value })}
                      />
                    </label>
                  )}
                  {unsafe && <small className="db-danger">{dt("unsafeTarget")}</small>}
                </>
              );
            })()}

            {step.type === "notify" && (
              <label>
                {dt("message")}
                <input
                  value={step.message}
                  onChange={(e) => updateStep(i, { ...step, message: e.target.value })}
                />
              </label>
            )}
          </div>
        );
      })}

      <Pop
        label={dt("addStep")}
        classes="db-action"
        body={(close) => (
          <>
            {ACTION_STEP_TYPES.map((item) => (
              <button
                type="button"
                className="db-action"
                key={item.type}
                onClick={() => {
                  patch({ actions: [...steps, defaultStep(item.type)] });
                  close();
                }}
              >
                <Plus size={14} />
                {dt(item.key)}
              </button>
            ))}
          </>
        )}
      >
        <Plus size={15} />
        {dt("addStep")}
      </Pop>
    </div>
  );
}
