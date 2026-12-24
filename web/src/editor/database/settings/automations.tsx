import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, ChevronLeft, Pencil, Plus, Trash2, X, Zap } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  databaseId,
  isComputed,
  type ActionPropValue,
  type AutomationTrigger,
  type DatabaseActionStep,
  type DatabaseAutomation,
} from "../../../../../src/core/database.ts";
import { defaultActionPropValue, dt, MenuSelect, personLabel, PropertyChoice, useDb, type DatabaseProperty } from "../shared";
import { copy } from "./filter-model";
import { Rule } from "./filter-rules";

function defaultActionStep(editableProps: DatabaseProperty[]): DatabaseActionStep {
  const first = editableProps[0];
  if (first) {
    return { type: "edit_row", props: { [first.id]: defaultActionPropValue(first) }, mode: "set" };
  }
  return { type: "notify", message: dt("initial.done") };
}

function ActionValueInput({
  prop,
  value,
  onChange,
}: {
  prop: DatabaseProperty;
  value: ActionPropValue;
  onChange: (v: ActionPropValue) => void;
}) {
  const { db, actor } = useDb();
  if (prop.type === "checkbox") {
    return (
      <MenuSelect
        name={dt("value")}
        value={value === true ? "true" : "false"}
        options={[
          { value: "true", label: dt("checked") },
          { value: "false", label: dt("unchecked") },
        ]}
        change={(v) => onChange(v === "true")}
      />
    );
  }
  if (prop.options) {
    return (
      <MenuSelect
        name={dt("value")}
        value={Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "")}
        placeholder={dt("choose")}
        options={prop.options.map((o) => ({ value: o.id, label: o.name }))}
        change={(v) => onChange(prop.type === "multi_select" ? (v ? [v] : []) : v || null)}
      />
    );
  }
  if (prop.type === "date") {
    const str =
      typeof value === "string"
        ? value
        : value && typeof value === "object" && "start" in value && typeof value.start === "string"
          ? value.start
          : "";
    return (
      <div className="db-line flex-wrap gap-1">
        <MenuSelect
          name={dt("date")}
          value={str === "@now" || str === "@today" ? str : "__custom__"}
          options={[
            { value: "@today", label: "@today" },
            { value: "@now", label: "@now" },
            { value: "__custom__", label: copy("specificDate", "Specific date") },
          ]}
          change={(v) => onChange(v === "__custom__" ? { start: new Date().toISOString().slice(0, 10) } : (v as "@now" | "@today"))}
        />
        {str !== "@now" && str !== "@today" && (
          <input
            name={`db_auto_date_${prop.id}`}
            type="date"
            aria-label={dt("date")}
            value={str.slice(0, 10)}
            onChange={(e) => onChange(e.target.value ? { start: e.target.value } : null)}
          />
        )}
      </div>
    );
  }
  if (prop.type === "person") {
    const cur = value === "@me" ? "@me" : Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
    return (
      <MenuSelect
        name={dt("person")}
        value={cur}
        placeholder={dt("choose")}
        options={[
          { value: "@me", label: `@me (${personLabel(db, actor).name})` },
          ...(db.people ?? []).map((p) => ({ value: p.id, label: p.name })),
        ]}
        change={(v) => onChange(v === "@me" ? "@me" : v ? [v] : [])}
      />
    );
  }
  if (prop.type === "verification") {
    const state = typeof value === "object" && value !== null && "state" in value && value.state === "verified" ? "verified" : "unverified";
    return (
      <MenuSelect
        name={dt("verification")}
        value={state}
        options={[
          { value: "verified", label: dt("verified") },
          { value: "unverified", label: dt("unverified") },
        ]}
        change={(nextState) =>
          onChange(nextState === "verified" ? { state: "verified", start: new Date().toISOString() } : { state: "unverified" })
        }
      />
    );
  }
  if (prop.type === "number") {
    return (
      <input
        name={`db_auto_number_${prop.id}`}
        type="number"
        aria-label={dt("value")}
        value={typeof value === "number" ? value : ""}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(e.target.value === "" || !Number.isFinite(n) ? null : n);
        }}
      />
    );
  }
  return (
    <input
      name={`db_auto_value_${prop.id}`}
      aria-label={dt("value")}
      value={typeof value === "string" ? value : ""}
      placeholder={copy("valueOrToken", "Value, @today, @now, @me")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function AutomationsPanel() {
  const { db, update, readonly, title } = useDb();
  const list = db.automations ?? [];
  const editableProps = useMemo(() => db.properties.filter((p) => !isComputed(p.type)), [db.properties]);
  const filterableProps = useMemo(() => db.properties.filter((p) => p.type !== "button"), [db.properties]);
  const [editing, setEditing] = useState<DatabaseAutomation | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Runs on the saved list, which another automation may have changed since this panel was drawn.
  const commitList = (change: (list: DatabaseAutomation[]) => DatabaseAutomation[]) =>
    update((d) => {
      const next = change(d.automations ?? []);
      const copyDoc = { ...d };
      if (next.length) copyDoc.automations = next;
      else delete copyDoc.automations;
      return copyDoc;
    });

  const openNew = () => {
    setConfirmDeleteId(null);
    setEditing({
      id: databaseId(),
      name: copy("newAutomationName", "New automation"),
      enabled: true,
      triggerMatch: "any",
      triggers: [{ type: "page_added" }],
      actions: [defaultActionStep(editableProps)],
    });
  };

  if (editing) {
    const isExisting = list.some((a) => a.id === editing.id);
    const saveDraft = () => {
      if (!editing.name.trim() || !editing.triggers.length || !editing.actions.length) return;
      const cleaned: DatabaseAutomation = { ...editing, name: editing.name.trim() };
      delete cleaned.lastError;
      const put = (all: DatabaseAutomation[]) =>
        all.some((a) => a.id === cleaned.id) ? all.map((a) => (a.id === cleaned.id ? cleaned : a)) : [...all, cleaned];
      if (commitList(put)) setEditing(null);
    };

    return (
      <div className="flex flex-col gap-2.5">
        <div className="db-line">
          <button type="button" onClick={() => setEditing(null)} title={copy("back", "Back")}>
            <ChevronLeft size={15} />
          </button>
          <span className="db-grow font-medium text-[13.5px]">
            {isExisting ? copy("editAutomation", "Edit automation") : copy("newAutomation", "New automation")}
          </span>
        </div>
        <input
          name="db_automation_name"
          aria-label={dt("name")}
          placeholder={copy("automationName", "Automation name")}
          value={editing.name}
          onChange={(e) => setEditing({ ...editing, name: e.target.value })}
        />
        <label>
          {copy("scopeView", "View")}
          <MenuSelect
            name={copy("scopeView", "View")}
            value={editing.viewId ?? ""}
            options={[
              { value: "", label: copy("allViews", "All views") },
              ...db.views.map((v) => ({ value: v.id, label: v.name || dt(v.layout) })),
            ]}
            change={(viewId) => setEditing({ ...editing, viewId: viewId || undefined })}
          />
        </label>
        <div className="db-label">{copy("whenTrigger", "When")}</div>
        {editing.triggers.map((trig, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2">
            <div className="db-line">
              <MenuSelect
                name={copy("trigger", "Trigger")}
                value={trig.type}
                options={[
                  { value: "page_added", label: copy("pageAdded", "Page added") },
                  { value: "property_edited", label: copy("propertyEdited", "Property edited") },
                ]}
                change={(type) => {
                  const nextTrig: AutomationTrigger =
                    type === "page_added" ? { type: "page_added" } : { type: "property_edited", propertyId: filterableProps[0]?.id };
                  setEditing({
                    ...editing,
                    triggers: editing.triggers.map((x, idx) => (idx === i ? nextTrig : x)),
                  });
                }}
              />
              {editing.triggers.length > 1 && (
                <button
                  type="button"
                  title={dt("remove")}
                  onClick={() => setEditing({ ...editing, triggers: editing.triggers.filter((_, idx) => idx !== i) })}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {trig.type === "property_edited" && (
              <>
                <PropertyChoice
                  nullable
                  name={dt("property")}
                  value={trig.propertyId}
                  options={filterableProps}
                  change={(propertyId) =>
                    setEditing({
                      ...editing,
                      triggers: editing.triggers.map((x, idx) =>
                        idx === i ? { type: "property_edited", propertyId: propertyId || undefined } : x,
                      ),
                    })
                  }
                />
                {trig.propertyId && (
                  <div className="flex flex-col gap-1">
                    <Rule
                      quick
                      rule={{
                        propertyId: trig.propertyId,
                        operator: trig.operator ?? "is",
                        value: trig.value,
                      }}
                      change={(nextRule) => {
                        if ("rules" in nextRule) return;
                        setEditing({
                          ...editing,
                          triggers: editing.triggers.map((x, idx) =>
                            idx === i
                              ? {
                                  type: "property_edited",
                                  propertyId: nextRule.propertyId,
                                  operator: nextRule.operator,
                                  ...(nextRule.value !== undefined ? { value: nextRule.value } : {}),
                                }
                              : x,
                          ),
                        });
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        <button
          type="button"
          className="db-action"
          onClick={() => setEditing({ ...editing, triggers: [...editing.triggers, { type: "property_edited" }] })}
        >
          <Plus size={14} />
          {copy("addTrigger", "Add trigger")}
        </button>

        <div className="db-label">{copy("thenDo", "Do")}</div>
        {editing.actions.map((step, i) => {
          const replaceStep = (next: DatabaseActionStep) =>
            setEditing({ ...editing, actions: editing.actions.map((x, idx) => (idx === i ? next : x)) });
          const editPropId = step.type === "edit_row" ? Object.keys(step.props)[0] ?? editableProps[0]?.id : undefined;
          const editProp = editPropId ? editableProps.find((p) => p.id === editPropId) ?? editableProps[0] : undefined;

          return (
            <div key={i} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2">
              <div className="db-line">
                <MenuSelect
                  name={copy("action", "Action")}
                  value={step.type}
                  options={[
                    { value: "edit_row", label: copy("actionEditProp", "Edit property") },
                    { value: "add_row", label: copy("actionAddRow", "Add row") },
                    { value: "verify_row", label: copy("actionVerifyRow", "Verify / Unverify") },
                    { value: "archive_row", label: copy("actionArchiveRow", "Archive row") },
                    { value: "notify", label: copy("actionNotify", "Notify") },
                  ]}
                  change={(nextType) => {
                    if (nextType === "edit_row") replaceStep(defaultActionStep(editableProps));
                    else if (nextType === "add_row") replaceStep({ type: "add_row", props: { [title.id]: "" } });
                    else if (nextType === "verify_row") replaceStep({ type: "verify_row", state: "verified", days: 90 });
                    else if (nextType === "archive_row") replaceStep({ type: "archive_row" });
                    else replaceStep({ type: "notify", message: "" });
                  }}
                />
                {editing.actions.length > 1 && (
                  <button
                    type="button"
                    title={dt("remove")}
                    onClick={() => setEditing({ ...editing, actions: editing.actions.filter((_, idx) => idx !== i) })}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {step.type === "edit_row" && editProp && (
                <>
                  <PropertyChoice
                    name={dt("property")}
                    options={editableProps}
                    value={editProp.id}
                    change={(pid) => {
                      const nextProp = editableProps.find((p) => p.id === pid);
                      if (!nextProp) return;
                      replaceStep({ type: "edit_row", mode: step.mode ?? "set", props: { [pid]: defaultActionPropValue(nextProp) } });
                    }}
                  />
                  <ActionValueInput
                    prop={editProp}
                    value={step.props[editProp.id] ?? null}
                    onChange={(v) => replaceStep({ ...step, props: { [editProp.id]: v } })}
                  />
                </>
              )}

              {step.type === "add_row" && (
                <input
                  name={`db_auto_row_title_${i}`}
                  aria-label={dt("title")}
                  placeholder={copy("newRowTitle", "New row title")}
                  value={String(step.props?.[title.id] ?? "")}
                  onChange={(e) => replaceStep({ ...step, props: { ...(step.props ?? {}), [title.id]: e.target.value } })}
                />
              )}

              {step.type === "verify_row" && (
                <div className="db-line gap-1.5">
                  <MenuSelect
                    name={dt("verification")}
                    value={step.state}
                    options={[
                      { value: "verified", label: dt("verified") },
                      { value: "unverified", label: dt("unverified") },
                    ]}
                    change={(state) => replaceStep({ ...step, state: state as "verified" | "unverified" })}
                  />
                  {step.state === "verified" && (
                    <MenuSelect
                      name={copy("expiresIn", "Expires in")}
                      value={step.days == null ? "" : String(step.days)}
                      options={[
                        { value: "7", label: copy("days7", "7 days") },
                        { value: "30", label: copy("days30", "30 days") },
                        { value: "90", label: copy("days90", "90 days") },
                        { value: "365", label: copy("year1", "1 year") },
                        { value: "", label: copy("indefinitely", "Indefinitely") },
                      ]}
                      change={(v) => replaceStep({ ...step, days: v ? Number(v) : null })}
                    />
                  )}
                </div>
              )}

              {step.type === "notify" && (
                <input
                  name={`db_auto_notify_${i}`}
                  aria-label={copy("message", "Message")}
                  placeholder={copy("notificationMessage", "Notification message")}
                  value={step.message}
                  onChange={(e) => replaceStep({ type: "notify", message: e.target.value })}
                />
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="db-action"
          onClick={() => setEditing({ ...editing, actions: [...editing.actions, defaultActionStep(editableProps)] })}
        >
          <Plus size={14} />
          {copy("addAction", "Add action")}
        </button>

        <div className="db-line db-end pt-1">
          <button type="button" onClick={() => setEditing(null)}>
            {dt("cancel")}
          </button>
          <button
            type="button"
            className="db-primary"
            disabled={!editing.name.trim() || !editing.triggers.length || !editing.actions.length}
            onClick={saveDraft}
          >
            {dt("save")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {list.map((auto) => (
        <div key={auto.id} className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] p-2.5">
          <div className="db-line">
            <Zap size={14} className={auto.lastError ? "db-danger" : auto.enabled ? "text-primary" : "text-muted-foreground"} />
            <span className="db-grow truncate font-medium text-[13px]">{auto.name}</span>
            {!readonly && (
              <>
                {confirmDeleteId !== auto.id && (
                  <button
                    type="button"
                    title={dt("edit")}
                    aria-label={dt("edit")}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setEditing(structuredClone(auto));
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                )}
                {confirmDeleteId === auto.id ? (
                  <>
                    <button
                      type="button"
                      className="db-danger text-[12px]"
                      onClick={() => {
                        const deletedAuto = structuredClone(auto);
                        const deletedIdx = list.findIndex((x) => x.id === auto.id);
                        setConfirmDeleteId(null);
                        if (commitList((all) => all.filter((x) => x.id !== auto.id))) {
                          toast(`${dt("delete")}: ${auto.name}`, {
                            action: {
                              label: dt("undo"),
                              onClick: () => {
                                update((d) => {
                                  if (d.locked) return d;
                                  const cur = d.automations ?? [];
                                  if (cur.some((x) => x.id === deletedAuto.id)) return d;
                                  const next = cur.slice();
                                  next.splice(Math.min(Math.max(0, deletedIdx), next.length), 0, deletedAuto);
                                  return { ...d, automations: next };
                                });
                              },
                            },
                          });
                        }
                      }}
                    >
                      {dt("delete")}
                    </button>
                    <button
                      type="button"
                      autoFocus
                      title={dt("cancel")}
                      aria-label={dt("cancel")}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    title={dt("delete")}
                    aria-label={dt("delete")}
                    onClick={() => setConfirmDeleteId(auto.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
                <Switch
                  size="sm"
                  checked={auto.enabled}
                  onCheckedChange={(enabled) =>
                    commitList((all) =>
                      all.map((x) => {
                        if (x.id !== auto.id) return x;
                        const next = { ...x, enabled };
                        if (enabled) delete next.lastError;
                        return next;
                      }),
                    )
                  }
                />
              </>
            )}
          </div>
          <div className="db-muted text-[11.5px]">
            {dt("triggersCount", { count: auto.triggers.length })} · {dt("actionsCount", { count: auto.actions.length })}
          </div>
          {auto.lastError && (
            <div className="db-line db-danger text-[11.5px] leading-snug">
              <AlertCircle size={13} />
              <span className="break-words">{auto.lastError}</span>
            </div>
          )}
        </div>
      ))}
      {!list.length && (
        <p className="db-muted px-1 py-1 text-[12.5px]">
          {copy("noAutomations", "Run automatic actions when pages are added or properties change.")}
        </p>
      )}
      {!readonly && (
        <button type="button" className="db-action" onClick={openNew}>
          <Plus size={15} />
          {copy("newAutomation", "New automation")}
        </button>
      )}
    </div>
  );
}
