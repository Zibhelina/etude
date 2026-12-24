import { useMemo, useRef, useState, type FormEvent } from "react";
import { isComputed, type CellValue } from "../../../../../src/core/database.ts";
import { dateValue } from "../cell";
import { dt, strings } from "../shared";
import { EMAIL_RE, isAnswerEmpty, isValidFormUrl, matchesShowWhen } from "./form-model";
import type { FormDraft } from "./use-form-editor";

interface SubmittedState {
  rowId: string | null;
}

export function useFormAnswers() {
  const [answers, setAnswers] = useState<Record<string, CellValue>>({});
  const [rawNumbers, setRawNumbers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);
  const [personDraft, setPersonDraft] = useState<Record<string, string>>({});
  const [relationQuery, setRelationQuery] = useState<Record<string, string>>({});
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});

  const resetFill = () => {
    setAnswers({});
    setRawNumbers({});
    setErrors({});
    setSubmitted(null);
  };

  const setAnswer = (propId: string, val: CellValue) => {
    setAnswers((prev) => ({ ...prev, [propId]: val }));
    setErrors((prev) => {
      if (!prev[propId]) return prev;
      const next = { ...prev };
      delete next[propId];
      return next;
    });
  };

  return {
    answers, rawNumbers, setRawNumbers, errors, setErrors, submitted, setSubmitted, personDraft, setPersonDraft,
    relationQuery, setRelationQuery, fieldRefs, resetFill, setAnswer,
  };
}

export type FormAnswers = ReturnType<typeof useFormAnswers>;

export function useFormResponse(draft: FormDraft, fill: FormAnswers) {
  const { create, actor, canEdit, propById, effectiveForm } = draft;
  const { answers, rawNumbers, setErrors, setSubmitted, fieldRefs } = fill;
  const visibleFillQuestions = useMemo(
    () =>
      effectiveForm.questions.filter((q) => {
        if (q.hidden) return false;
        const prop = propById.get(q.propertyId);
        if (!prop || isComputed(prop.type)) return false;
        return matchesShowWhen(q.showWhen, answers, propById);
      }),
    [effectiveForm.questions, propById, answers],
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || effectiveForm.closed) return;

    const nextErrors: Record<string, string> = {};
    const payload: Record<string, CellValue> = {};

    for (const q of visibleFillQuestions) {
      const p = propById.get(q.propertyId);
      if (!p) continue;
      const val = answers[p.id];

      if (p.type === "number") {
        const rawText = (rawNumbers[p.id] ?? "").trim();
        if (rawText === "") {
          if (q.required) nextErrors[p.id] = dt("fieldRequired");
        } else {
          const parsed = Number(rawText);
          if (!Number.isFinite(parsed)) {
            nextErrors[p.id] = dt("invalidNumber");
          } else if (p.numberMin !== undefined && parsed < p.numberMin) {
            nextErrors[p.id] = `${dt("min")}: ${p.numberMin}`;
          } else if (p.numberMax !== undefined && parsed > p.numberMax) {
            nextErrors[p.id] = `${dt("max")}: ${p.numberMax}`;
          } else {
            payload[p.id] = parsed;
          }
        }
        continue;
      }

      if (q.required && isAnswerEmpty(p, val)) {
        nextErrors[p.id] = dt("fieldRequired");
        continue;
      }

      if (val === undefined || val === null || val === "") continue;

      if (p.type === "email" && typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !EMAIL_RE.test(trimmed)) {
          nextErrors[p.id] = dt("invalidEmail");
        } else if (trimmed) {
          payload[p.id] = trimmed;
        }
      } else if (p.type === "url" && typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !isValidFormUrl(trimmed)) {
          nextErrors[p.id] = dt("invalidUrl");
        } else if (trimmed) {
          payload[p.id] = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
        }
      } else if (p.type === "date") {
        const d = dateValue(val);
        if (d?.start) {
          if (d.end && d.start > d.end) {
            nextErrors[p.id] = dt("invalidDateRange");
          } else {
            payload[p.id] = d;
          }
        }
      } else if (p.type === "multi_select") {
        const arr = strings(val);
        if (q.maxSelections && arr.length > q.maxSelections) {
          nextErrors[p.id] = `${dt("maxSelections")}: ${q.maxSelections}`;
        } else if (arr.length) {
          payload[p.id] = arr;
        }
      } else if (typeof val === "string") {
        payload[p.id] = val.trim();
      } else {
        payload[p.id] = val;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const firstInvalid = visibleFillQuestions.find((q) => nextErrors[q.propertyId]);
      if (firstInvalid) {
        const el = fieldRefs.current[firstInvalid.propertyId];
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable = el?.querySelector<HTMLElement>("input, textarea, button, [tabindex]");
        focusable?.focus();
      }
      return;
    }

    const createdId = create(payload, null, {
      open: false,
      actor: effectiveForm.anonymous ? null : actor,
    });
    if (createdId) {
      setSubmitted({ rowId: createdId });
    }
  };

  return { visibleFillQuestions, handleSubmit };
}

export type FormResponse = ReturnType<typeof useFormResponse>;
