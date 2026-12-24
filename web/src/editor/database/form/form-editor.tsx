import type { DragEvent } from "react";
import { Copy, Eye, EyeOff, GitBranch, GripVertical, Plus, Trash2, X } from "lucide-react";
import { Pill } from "../cell";
import { dt, Glyph, glyphs, MenuSelect, moved, Pop, PropertyChoice, Reorder, type SelectOption } from "../shared";
import { ADDABLE_QUESTION_TYPES } from "./form-model";
import type { FormDraft, FormQuestions } from "./use-form-editor";

export function formEditor(draft: FormDraft, questions: FormQuestions) {
  const {
    uid, propById, effectiveForm, patchForm, updateQuestion, dragIdx, setDragIdx, overIdx, setOverIdx, newPropName,
    setNewPropName,
  } = draft;
  const {
    editableUnusedProps, addExistingQuestion, createNewPropertyQuestion, duplicateQuestion, handleLabelChange,
    syncQuestionPropertyName,
  } = questions;
  const showWhenSelectOps: SelectOption[] = [
    { value: "is", label: dt("is") },
    { value: "is_not", label: dt("is_not") },
    { value: "is_empty", label: dt("is_empty") },
    { value: "is_not_empty", label: dt("is_not_empty") },
  ];

  const showWhenCheckboxOps: SelectOption[] = [
    { value: "is_checked", label: dt("is_checked") },
    { value: "is_unchecked", label: dt("is_unchecked") },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {effectiveForm.questions.map((q, index) => {
        const prop = propById.get(q.propertyId);
        if (!prop) return null;
        const isChoiceType = prop.type === "select" || prop.type === "multi_select" || prop.type === "status";
        const driverProps = effectiveForm.questions
          .filter((other) => other.id !== q.id)
          .flatMap((other) => {
            const dp = propById.get(other.propertyId);
            return dp && (dp.type === "select" || dp.type === "status" || dp.type === "checkbox") ? [dp] : [];
          });
        const currentDriver = q.showWhen ? propById.get(q.showWhen.propertyId) : undefined;
        const driverIsCheck = currentDriver?.type === "checkbox";
        const needsCondValue =
          q.showWhen &&
          !driverIsCheck &&
          q.showWhen.operator !== "is_empty" &&
          q.showWhen.operator !== "is_not_empty";

        const handleDrop = (e: DragEvent) => {
          e.preventDefault();
          if (dragIdx !== null && dragIdx !== index) {
            patchForm({ questions: moved(effectiveForm.questions, dragIdx, index) });
          }
          setDragIdx(null);
          setOverIdx(null);
        };

        return (
          <div
            key={q.id}
            className="db-form-card"
            draggable
            onDragStart={(e) => {
              setDragIdx(index);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", q.id);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOverIdx(index);
            }}
            onDragLeave={() => setOverIdx((cur) => (cur === index ? null : cur))}
            onDrop={handleDrop}
            onDragEnd={() => {
              setDragIdx(null);
              setOverIdx(null);
            }}
            style={{
              borderColor: overIdx === index && dragIdx !== index ? "var(--primary)" : undefined,
              opacity: q.hidden ? 0.62 : 1,
            }}
          >
            {/* Header Row */}
            <div className="db-line db-form-q-head" style={{ gap: 6 }}>
              <span className="db-grip" aria-hidden title={dt("dragToReorder")}>
                <GripVertical size={15} />
              </span>
              <span className="db-muted" title={dt(prop.type)}>
                <Glyph p={prop} />
              </span>
              <input
                id={`db-form-edit-label-${uid}-${q.id}`}
                name={`q_label_${q.id}`}
                type="text"
                aria-label={dt("questionLabel")}
                value={q.label ?? prop.name}
                placeholder={prop.name}
                className="db-grow"
                style={{
                  fontWeight: 560,
                  fontSize: 14.5,
                  background: "transparent",
                  border: "1px solid transparent",
                  padding: "4px 6px",
                }}
                onChange={(e) => handleLabelChange(q, e.target.value)}
                onBlur={(e) => syncQuestionPropertyName(q, prop, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.currentTarget.blur();
                  }
                }}
              />
              <Reorder
                i={index}
                n={effectiveForm.questions.length}
                move={(to) => patchForm({ questions: moved(effectiveForm.questions, index, to) })}
              />
              <button
                type="button"
                title={q.hidden ? dt("show") : dt("hide")}
                aria-label={q.hidden ? dt("show") : dt("hide")}
                aria-pressed={!!q.hidden}
                onClick={() => updateQuestion(q.id, { hidden: !q.hidden })}
              >
                {q.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <button
                type="button"
                title={dt("duplicate")}
                aria-label={dt("duplicate")}
                onClick={() => duplicateQuestion(q, index)}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                title={dt("remove")}
                aria-label={dt("remove")}
                onClick={() =>
                  patchForm({ questions: effectiveForm.questions.filter((item) => item.id !== q.id) })
                }
              >
                <Trash2 size={14} />
              </button>
            </div>

            {/* Helper description */}
            <input
              id={`db-form-edit-desc-${uid}-${q.id}`}
              name={`q_desc_${q.id}`}
              type="text"
              className="db-form-desc-input"
              aria-label={dt("questionDescription")}
              placeholder={dt("questionDescriptionPlaceholder")}
              value={q.description ?? ""}
              onChange={(e) => updateQuestion(q.id, { description: e.target.value })}
            />

            {/* Question Settings Row */}
            <div className="db-line" style={{ flexWrap: "wrap", gap: 10, paddingTop: 2, borderTop: "1px solid var(--et-hairline)" }}>
              <label className="db-form-check-label">
                <input
                  id={`db-form-edit-req-${uid}-${q.id}`}
                  name={`q_req_${q.id}`}
                  type="checkbox"
                  checked={!!q.required}
                  onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                />
                {dt("required")}
              </label>

              <label className="db-form-check-label">
                <input
                  id={`db-form-edit-sync-${uid}-${q.id}`}
                  name={`q_sync_${q.id}`}
                  type="checkbox"
                  checked={q.syncPropertyName !== false}
                  onChange={(e) => updateQuestion(q.id, { syncPropertyName: e.target.checked })}
                />
                {dt("syncPropertyName")}
              </label>

              {prop.type === "text" && (
                <label className="db-form-check-label">
                  <input
                    id={`db-form-edit-long-${uid}-${q.id}`}
                    name={`q_long_${q.id}`}
                    type="checkbox"
                    checked={!!q.longAnswer}
                    onChange={(e) => updateQuestion(q.id, { longAnswer: e.target.checked })}
                  />
                  {dt("longAnswer")}
                </label>
              )}

              {isChoiceType && (
                <div className="db-line" style={{ gap: 4 }}>
                  <span className="db-muted" style={{ fontSize: 12 }}>{dt("display")}:</span>
                  <button
                    type="button"
                    className="db-form-mini-btn"
                    aria-pressed={(q.optionsDisplay ?? "list") === "list"}
                    onClick={() => updateQuestion(q.id, { optionsDisplay: "list" })}
                  >
                    {dt("list")}
                  </button>
                  <button
                    type="button"
                    className="db-form-mini-btn"
                    aria-pressed={q.optionsDisplay === "dropdown"}
                    onClick={() => updateQuestion(q.id, { optionsDisplay: "dropdown" })}
                  >
                    {dt("dropdown")}
                  </button>
                </div>
              )}

              {prop.type === "multi_select" && (
                <label className="db-form-check-label">
                  <span>{dt("maxSelections")}</span>
                  <input
                    id={`db-form-edit-max-${uid}-${q.id}`}
                    name={`q_max_${q.id}`}
                    type="number"
                    className="db-form-num-mini"
                    min={1}
                    max={500}
                    placeholder="∞"
                    value={q.maxSelections ?? ""}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      updateQuestion(q.id, { maxSelections: Number.isFinite(n) && n >= 1 ? n : undefined });
                    }}
                  />
                </label>
              )}

              {driverProps.length > 0 && (
                <button
                  type="button"
                  className="db-form-mini-btn ml-auto"
                  aria-pressed={!!q.showWhen}
                  onClick={() => {
                    if (q.showWhen) {
                      updateQuestion(q.id, { showWhen: undefined });
                    } else {
                      const first = driverProps[0];
                      updateQuestion(q.id, {
                        showWhen:
                          first.type === "checkbox"
                            ? { propertyId: first.id, operator: "is_checked" }
                            : { propertyId: first.id, operator: "is", value: first.options?.[0]?.id ?? "" },
                      });
                    }
                  }}
                >
                  <GitBranch size={13} />
                  {dt("condition")}
                </button>
              )}
            </div>

            {/* Conditional Logic Editor */}
            {q.showWhen && driverProps.length > 0 && (
              <div
                className="db-line"
                style={{
                  flexWrap: "wrap",
                  gap: 6,
                  padding: 8,
                  borderRadius: 8,
                  border: "1px solid var(--et-hairline)",
                  background: "var(--background)",
                }}
              >
                <span className="db-muted" style={{ fontSize: 12 }}>{dt("showWhen")}</span>
                <PropertyChoice
                  name={dt("showWhen")}
                  value={q.showWhen.propertyId}
                  options={driverProps}
                  change={(pid) => {
                    const targetProp = propById.get(pid);
                    if (!targetProp) return;
                    updateQuestion(q.id, {
                      showWhen:
                        targetProp.type === "checkbox"
                          ? { propertyId: pid, operator: "is_checked" }
                          : { propertyId: pid, operator: "is", value: targetProp.options?.[0]?.id ?? "" },
                    });
                  }}
                />
                <MenuSelect
                  name={dt("condition")}
                  value={q.showWhen.operator}
                  options={driverIsCheck ? showWhenCheckboxOps : showWhenSelectOps}
                  change={(operator) =>
                    updateQuestion(q.id, {
                      showWhen: {
                        propertyId: q.showWhen!.propertyId,
                        operator,
                        ...(operator === "is" || operator === "is_not" ? { value: q.showWhen!.value ?? currentDriver?.options?.[0]?.id ?? "" } : {}),
                      },
                    })
                  }
                />
                {needsCondValue && currentDriver?.options && currentDriver.options.length > 0 && (
                  <MenuSelect
                    name={dt("value")}
                    value={typeof q.showWhen.value === "string" ? q.showWhen.value : ""}
                    options={currentDriver.options.map((o) => ({ value: o.id, label: <Pill option={o} /> }))}
                    change={(val) =>
                      updateQuestion(q.id, {
                        showWhen: { ...q.showWhen!, value: val },
                      })
                    }
                  />
                )}
                <button
                  type="button"
                  title={dt("remove")}
                  aria-label={dt("remove")}
                  onClick={() => updateQuestion(q.id, { showWhen: undefined })}
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Dashed + Add Question Button */}
      <Pop
        label={dt("addQuestion")}
        classes="db-add"
        wide
        body={(close) => (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {editableUnusedProps.length > 0 && (
              <>
                <div className="db-label">{dt("existingProperties")}</div>
                <div className="db-options" style={{ maxHeight: 160 }}>
                  {editableUnusedProps.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="db-action"
                      onClick={() => {
                        addExistingQuestion(p.id);
                        close();
                      }}
                    >
                      <Glyph p={p} />
                      <span>{p.name}</span>
                    </button>
                  ))}
                </div>
                <hr className="db-sep" />
              </>
            )}
            <div className="db-label">{dt("createNewProperty")}</div>
            <input
              id={`db-form-new-prop-${uid}`}
              name="new_property_name"
              type="text"
              aria-label={dt("propertyName")}
              placeholder={dt("propertyName")}
              value={newPropName}
              onChange={(e) => setNewPropName(e.target.value)}
            />
            <div className="db-types" style={{ padding: 0 }}>
              {ADDABLE_QUESTION_TYPES.map((type) => {
                const Icon = glyphs[type];
                return (
                  <button
                    key={type}
                    type="button"
                    className="db-action"
                    onClick={() => {
                      createNewPropertyQuestion(type);
                      close();
                    }}
                  >
                    <Icon size={15} />
                    <span>{dt(type === "files" ? "filesMedia" : type)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      >
        <span
          style={{
            width: "100%",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            padding: "8px 12px",
            borderRadius: 12,
            border: "1px dashed var(--et-tile-border)",
          }}
        >
          <Plus size={15} />
          <span>{dt("addQuestion")}</span>
        </span>
      </Pop>

      {/* Submit Button & Confirmation Screen Editor */}
      <div className="db-form-card">
        <div className="db-label">{dt("submission")}</div>
        <label>
          <span>{dt("submitButtonText")}</span>
          <input
            id={`db-form-btn-text-${uid}`}
            name="form_button_text"
            type="text"
            placeholder={dt("submit")}
            value={effectiveForm.buttonText ?? ""}
            onChange={(e) => patchForm({ buttonText: e.target.value })}
          />
        </label>
        <label>
          <span>{dt("confirmationTitle")}</span>
          <input
            id={`db-form-confirm-title-${uid}`}
            name="form_confirmation_title"
            type="text"
            placeholder={dt("responseSubmitted")}
            value={effectiveForm.confirmationTitle ?? ""}
            onChange={(e) => patchForm({ confirmationTitle: e.target.value })}
          />
        </label>
        <label style={{ alignItems: "flex-start" }}>
          <span style={{ paddingTop: 6 }}>{dt("confirmationMessage")}</span>
          <textarea
            id={`db-form-confirm-body-${uid}`}
            name="form_confirmation_body"
            rows={2}
            placeholder={dt("responseSavedMessage")}
            value={effectiveForm.confirmationBody ?? ""}
            style={{ marginLeft: "auto", maxWidth: "65%", width: "65%", resize: "vertical" }}
            onChange={(e) => patchForm({ confirmationBody: e.target.value })}
          />
        </label>
        <label>
          <input
            id={`db-form-closed-${uid}`}
            name="form_closed"
            type="checkbox"
            checked={!!effectiveForm.closed}
            onChange={(e) => patchForm({ closed: e.target.checked })}
          />
          <span>{dt("closeForm")}</span>
        </label>
      </div>
    </div>
  );
}
