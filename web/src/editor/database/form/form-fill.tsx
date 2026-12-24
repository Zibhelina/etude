import type { CSSProperties } from "react";
import { CheckCircle2, Lock } from "lucide-react";
import { dt, Glyph, tone } from "../shared";
import type { FormDraft } from "./use-form-editor";
import type { FormAnswers, FormResponse } from "./use-form-response";
import { fillInput } from "./form-field";

export function formFill(draft: FormDraft, fill: FormAnswers, response: FormResponse) {
  const { db, open, canEdit, uid, propById, effectiveForm, patchForm } = draft;
  const { errors, submitted, fieldRefs, resetFill } = fill;
  const { visibleFillQuestions, handleSubmit } = response;
  if (effectiveForm.closed) {
    return (
      <div className="db-form-closed">
        <Lock size={28} className="db-muted" />
        <strong style={{ fontSize: 17, fontWeight: 600 }}>{dt("formClosed")}</strong>
        <p className="db-muted" style={{ margin: 0, maxWidth: 420 }}>
          {dt("formClosedBody")}
        </p>
        {canEdit && (
          <button
            type="button"
            style={{ marginTop: 6, border: "1px solid var(--et-tile-border)" }}
            onClick={() => patchForm({ closed: false })}
          >
            {dt("reopenForm")}
          </button>
        )}
      </div>
    );
  }
  if (submitted) {
    return (
      <div className="db-form-confirm" role="status">
        <CheckCircle2 size={36} style={{ color: "var(--primary)" }} />
        <h3 style={{ fontSize: 20, fontWeight: 620, letterSpacing: "-0.02em", margin: 0 }}>
          {effectiveForm.confirmationTitle || dt("responseSubmitted")}
        </h3>
        <p className="db-muted" style={{ margin: 0, maxWidth: 440, fontSize: 14 }}>
          {effectiveForm.confirmationBody || dt("responseSavedMessage")}
        </p>
        <div className="db-line" style={{ gap: 10, marginTop: 10, flexWrap: "wrap", justifyContent: "center" }}>
          <button type="button" className="db-primary" onClick={resetFill}>
            {dt("submitAnotherResponse")}
          </button>
          {submitted.rowId && (
            <button
              type="button"
              style={{ border: "1px solid var(--et-tile-border)", color: "var(--foreground)" }}
              onClick={() => open(submitted.rowId, true)}
            >
              {dt("viewResponse")}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      style={{ display: "flex", flexDirection: "column", gap: 18 }}
    >
      {visibleFillQuestions.map((q) => {
        const p = propById.get(q.propertyId);
        if (!p) return null;
        const errMsg = errors[p.id];
        const errId = `db-form-err-${uid}-${q.id}`;
        return (
          <div
            key={q.id}
            className="db-form-q"
            ref={(el) => {
              fieldRefs.current[p.id] = el;
            }}
            style={{
              paddingBottom: 16,
              borderBottom: "1px solid var(--et-hairline)",
            }}
          >
            {p.type !== "checkbox" && (() => {
              const hasNativeInput =
                p.type === "title" ||
                p.type === "text" ||
                p.type === "number" ||
                p.type === "url" ||
                p.type === "email" ||
                p.type === "phone" ||
                p.type === "date";
              const content = (
                <>
                  <span className="db-muted">
                    <Glyph p={p} />
                  </span>
                  <span>{q.label || p.name}</span>
                  {q.required && (
                    <span aria-hidden className="db-form-req">
                      *
                    </span>
                  )}
                </>
              );
              return hasNativeInput ? (
                <label htmlFor={`db-form-${uid}-${q.id}`} className="db-form-q-label">
                  {content}
                </label>
              ) : (
                <div id={`db-form-lbl-${uid}-${q.id}`} className="db-form-q-label">
                  {content}
                </div>
              );
            })()}
            {q.description && (
              <p className="db-form-q-desc">{q.description}</p>
            )}
            {fillInput(draft, fill, q, p, errId, !!errMsg)}
            {errMsg && (
              <div
                id={errId}
                role="alert"
                style={{ fontSize: 12.5, color: "var(--danger)", fontWeight: 480 }}
              >
                {errMsg}
              </div>
            )}
          </div>
        );
      })}

      {visibleFillQuestions.length === 0 && (
        <div className="db-empty" style={{ textAlign: "center" }}>
          {dt("noQuestions")}
        </div>
      )}

      <div className="db-line" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10, paddingTop: 4 }}>
        <button
          type="submit"
          className="db-primary"
          disabled={!canEdit || visibleFillQuestions.length === 0}
          style={
            effectiveForm.buttonColor
              ? ({
                  background: `color-mix(in oklab, ${tone(effectiveForm.buttonColor)} 24%, var(--card))`,
                  color: "var(--foreground)",
                  border: `1px solid ${tone(effectiveForm.buttonColor)}`,
                } as CSSProperties)
              : undefined
          }
        >
          {effectiveForm.buttonText || dt("submit")}
        </button>
        {!canEdit && (
          <span className="db-muted" style={{ fontSize: 12.5 }}>
            {db.locked ? dt("unlockToSubmit") : dt("readOnlyForm")}
          </span>
        )}
      </div>
    </form>
  );
}
