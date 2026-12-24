import { RotateCcw, Settings2 } from "lucide-react";
import { databaseId, isComputed, type DatabaseProperty } from "../../../../src/core/database.ts";
import { NoteIcon } from "../note-icon";
import { colors, dt, IconPicker, MenuSelect, Pop, tone, type SelectOption } from "./shared";
import { CoverBanner, FormCoverPicker } from "./form/form-cover";
import { useFormDraft, useFormQuestions } from "./form/use-form-editor";
import { useFormAnswers, useFormResponse } from "./form/use-form-response";
import { formEditor } from "./form/form-editor";
import { formFill } from "./form/form-fill";

export function FormView() {
  const draft = useFormDraft();
  const fill = useFormAnswers();
  const questions = useFormQuestions(draft);
  const response = useFormResponse(draft, fill);
  const { db, note, visibleProps, titleProp, canEdit, uid, setMode, activeMode, effectiveForm, patchForm } = draft;
  const { submitted, setSubmitted, resetFill } = fill;

  const buttonColorOptions: SelectOption[] = [
    { value: "", label: dt("default") },
    ...colors.map((c) => ({ value: c, label: "● " + dt(c), style: { color: tone(c) } })),
  ];

  return (
    <div className="db-form-wrap" style={{ maxWidth: 640 }}>
      {/* Top Mode Bar */}
      <div className="db-form-builder-bar">
        {canEdit ? (
          <div
            role="tablist"
            aria-label={dt("formMode")}
            style={{
              display: "inline-flex",
              padding: 3,
              borderRadius: 10,
              border: "1px solid var(--et-tile-border)",
              background: "var(--et-tile-bg)",
              gap: 2,
            }}
          >
            <button
              type="button"
              role="tab"
              className="db-form-mode-tab"
              aria-selected={activeMode === "edit"}
              data-active={activeMode === "edit"}
              onClick={() => {
                setMode("edit");
                setSubmitted(null);
              }}
            >
              {dt("edit")}
            </button>
            <button
              type="button"
              role="tab"
              className="db-form-mode-tab"
              aria-selected={activeMode === "fill"}
              data-active={activeMode === "fill"}
              onClick={() => setMode("fill")}
            >
              {dt("fillPreview")}
            </button>
          </div>
        ) : (
          <span className="db-muted" style={{ fontSize: 12.5 }}>
            {db.locked ? dt("locked") : dt("fill")}
          </span>
        )}

        <div className="db-line" style={{ gap: 4 }}>
          {activeMode === "fill" && !effectiveForm.closed && !submitted && (
            <button type="button" onClick={resetFill}>
              <RotateCcw size={14} />
              {dt("resetForm")}
            </button>
          )}
          {activeMode === "edit" && (
            <Pop
              label={dt("formSettings")}
              align="end"
              body={(close) => (
                <>
                  <div className="db-label">{dt("formSettings")}</div>
                  <label>
                    <input
                      id={`db-form-settings-closed-${uid}`}
                      name="form_closed_pop"
                      type="checkbox"
                      checked={!!effectiveForm.closed}
                      onChange={(e) => patchForm({ closed: e.target.checked })}
                    />
                    <span>{dt("closeForm")}</span>
                  </label>
                  <label>
                    <input
                      id={`db-form-settings-anon-${uid}`}
                      name="form_anonymous"
                      type="checkbox"
                      checked={!!effectiveForm.anonymous}
                      onChange={(e) => patchForm({ anonymous: e.target.checked })}
                    />
                    <span>{dt("anonymousResponses")}</span>
                  </label>
                  <label>
                    <span>{dt("buttonColor")}</span>
                    <MenuSelect
                      name={dt("buttonColor")}
                      value={effectiveForm.buttonColor ?? ""}
                      options={buttonColorOptions}
                      change={(buttonColor) => patchForm({ buttonColor: buttonColor || undefined })}
                    />
                  </label>
                  <hr className="db-sep" />
                  <button
                    type="button"
                    className="db-action"
                    onClick={() => {
                      const ordered: DatabaseProperty[] = [
                        titleProp,
                        ...visibleProps.filter((p) => p.id !== titleProp.id && !isComputed(p.type) && p.type !== "verification"),
                      ];
                      patchForm({
                        questions: ordered.map((p) => ({
                          id: databaseId(),
                          propertyId: p.id,
                          ...(p.type === "title" ? { required: true } : {}),
                        })),
                      });
                      close();
                    }}
                  >
                    <RotateCcw size={14} />
                    {dt("resetQuestions")}
                  </button>
                </>
              )}
            >
              <Settings2 size={14} />
              {dt("formSettings")}
            </Pop>
          )}
        </div>
      </div>

      {/* Form Header */}
      {effectiveForm.cover && <CoverBanner cover={effectiveForm.cover} />}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "4px 2px" }}>
        {activeMode === "edit" && (
          <div className="db-line" style={{ gap: 6 }}>
            <FormCoverPicker cover={effectiveForm.cover} onPick={(cover) => patchForm({ cover })} />
            {effectiveForm.closed && (
              <span
                style={{
                  fontSize: 11.5,
                  padding: "2px 8px",
                  borderRadius: 9999,
                  border: "1px solid var(--et-tile-border)",
                  color: "var(--quiet)",
                }}
              >
                {dt("formClosed")}
              </span>
            )}
          </div>
        )}

        <div className="db-line" style={{ gap: 10, alignItems: "center" }}>
          {activeMode === "edit" ? (
            <IconPicker icon={effectiveForm.icon} size={28} onPick={(icon) => patchForm({ icon })} />
          ) : (
            effectiveForm.icon && <NoteIcon icon={effectiveForm.icon} size={28} />
          )}
          {activeMode === "edit" ? (
            <input
              id={`db-form-title-${uid}`}
              name="form_title"
              type="text"
              className="db-name"
              aria-label={dt("formTitle")}
              placeholder={note.title || dt("untitled")}
              value={effectiveForm.title ?? ""}
              style={{ fontSize: 28, fontWeight: 690, letterSpacing: "-0.03em", background: "transparent", border: 0, padding: 0, flex: 1 }}
              onChange={(e) => patchForm({ title: e.target.value })}
            />
          ) : (
            <h2 style={{ fontSize: 28, fontWeight: 690, letterSpacing: "-0.03em", lineHeight: 1.22, margin: 0 }}>
              {effectiveForm.title || note.title || dt("untitled")}
            </h2>
          )}
        </div>

        {activeMode === "edit" ? (
          <textarea
            id={`db-form-desc-${uid}`}
            name="form_description"
            className="db-description"
            rows={2}
            aria-label={dt("description")}
            placeholder={dt("formDescriptionPlaceholder")}
            value={effectiveForm.description ?? ""}
            style={{
              fontSize: 14.5,
              lineHeight: 1.55,
              color: "var(--quiet)",
              background: "transparent",
              border: 0,
              padding: 0,
              resize: "none",
            }}
            onChange={(e) => patchForm({ description: e.target.value })}
          />
        ) : (
          effectiveForm.description && (
            <p style={{ fontSize: 14.5, lineHeight: 1.55, color: "var(--quiet)", margin: 0, whiteSpace: "pre-wrap" }}>
              {effectiveForm.description}
            </p>
          )
        )}
      </div>

      {/* EDIT MODE */}
      {activeMode === "edit" && formEditor(draft, questions)}

      {/* FILL / PREVIEW MODE */}
      {activeMode === "fill" && formFill(draft, fill, response)}
    </div>
  );
}
