import { useId, useMemo, useState } from "react";
import {
  addProperty,
  databaseId,
  editProperty,
  editView,
  emptyDatabase,
  isComputed,
  uniquePropertyName,
  type DatabaseProperty,
  type FormConfig,
  type FormQuestion,
  type PropertyType,
  type DatabaseDoc,
} from "../../../../../src/core/database.ts";
import { dt, useDb } from "../shared";
import { sanitizeForm } from "./form-model";

export function useFormDraft() {
  const {
    db,
    note,
    view,
    props: visibleProps,
    title: titleProp,
    readonly,
    target,
    update,
    updateWithView,
    setView,
    open,
    create,
    actor,
    addPersonOption,
  } = useDb();

  const canEdit = !readonly && !db.locked;
  const uid = useId();
  const [mode, setMode] = useState<"edit" | "fill">(() => (canEdit ? "edit" : "fill"));
  const activeMode = canEdit ? mode : "fill";

  const propById = useMemo(() => new Map(db.properties.map((p) => [p.id, p])), [db.properties]);
  const validPropIds = useMemo(() => new Set(db.properties.map((p) => p.id)), [db.properties]);

  const effectiveForm: FormConfig = useMemo(() => {
    if (view.form) {
      return {
        title: view.form.title ?? note.title,
        description: view.form.description ?? "",
        icon: view.form.icon !== undefined ? view.form.icon : note.icon,
        cover: view.form.cover ?? null,
        questions: view.form.questions.filter((q) => propById.has(q.propertyId)),
        buttonText: view.form.buttonText,
        buttonColor: view.form.buttonColor,
        confirmationTitle: view.form.confirmationTitle,
        confirmationBody: view.form.confirmationBody,
        closed: view.form.closed,
        anonymous: view.form.anonymous,
      };
    }
    const ordered: DatabaseProperty[] = [
      titleProp,
      ...visibleProps.filter((p) => p.id !== titleProp.id && !isComputed(p.type) && p.type !== "verification"),
    ];
    return {
      title: note.title,
      description: db.description ?? "",
      icon: note.icon,
      cover: null,
      questions: ordered.map((p) => ({
        id: ("q_" + p.id).slice(0, 128),
        propertyId: p.id,
        ...(p.type === "title" ? { required: true } : {}),
      })),
    };
  }, [view.form, note.title, note.icon, db.description, propById, titleProp, visibleProps]);

  const saveForm = (next: FormConfig) => {
    if (!canEdit) return;
    setView({ form: sanitizeForm(next, validPropIds) });
  };

  const patchForm = (patch: Partial<FormConfig>) => {
    saveForm({ ...effectiveForm, ...patch });
  };

  const updateQuestion = (qId: string, patch: Partial<FormQuestion>) => {
    saveForm({
      ...effectiveForm,
      questions: effectiveForm.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
    });
  };

  // Drag reorder state in Edit mode
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  // Add-question popover state
  const [newPropName, setNewPropName] = useState("");

  return {
    db, note, visibleProps, titleProp, target, update, updateWithView, open, create, actor, addPersonOption, canEdit,
    uid, setMode, activeMode, propById, effectiveForm, saveForm, patchForm, updateQuestion, dragIdx, setDragIdx,
    overIdx, setOverIdx, newPropName, setNewPropName,
  };
}

export type FormDraft = ReturnType<typeof useFormDraft>;

export function useFormQuestions(draft: FormDraft) {
  const {
    db, update, updateWithView, canEdit, propById, effectiveForm, saveForm, updateQuestion, newPropName,
    setNewPropName,
  } = draft;
  const editableUnusedProps = useMemo(() => {
    const used = new Set(effectiveForm.questions.map((q) => q.propertyId));
    return db.properties.filter((p) => !isComputed(p.type) && !used.has(p.id));
  }, [db.properties, effectiveForm.questions]);

  const addExistingQuestion = (propId: string) => {
    saveForm({
      ...effectiveForm,
      questions: [...effectiveForm.questions, { id: databaseId(), propertyId: propId }],
    });
  };

  // The property and its question are one change, so the view is never checked against a schema without it.
  const addPropertyQuestion = (
    make: (d: DatabaseDoc) => DatabaseProperty,
    place: (questions: FormQuestion[], added: DatabaseProperty) => FormQuestion[],
  ) =>
    updateWithView((d, viewId) => {
      const added = make(d);
      const next = addProperty(d, added);
      const form = d.views.find((v) => v.id === viewId)?.form;
      const questions = place(form?.questions ?? effectiveForm.questions, added);
      return editView(next, viewId, {
        form: sanitizeForm({ ...effectiveForm, ...form, questions }, new Set(next.properties.map((x) => x.id))),
      });
    });

  const createNewPropertyQuestion = (type: PropertyType) => {
    if (!canEdit) return;
    const base = newPropName.trim() || dt(type === "files" ? "filesMedia" : type);
    const item: DatabaseProperty = { id: databaseId(), name: base, type };
    if (type === "status") {
      item.options = emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group ?? "todo") }));
    }
    if (type === "select" || type === "multi_select") {
      item.options = [
        { id: databaseId(), name: `${dt("option")} 1`, color: "blue" },
        { id: databaseId(), name: `${dt("option")} 2`, color: "teal" },
      ];
    }
    if (type === "relation") item.databaseId = "self";
    const added = addPropertyQuestion(
      (d) => ({ ...item, name: uniquePropertyName(d, base) }),
      (questions) => [...questions, { id: databaseId(), propertyId: item.id }],
    );
    if (added) setNewPropName("");
  };

  const duplicateQuestion = (q: FormQuestion, index: number) => {
    if (!canEdit) return;
    const orig = propById.get(q.propertyId);
    if (!orig) return;
    addPropertyQuestion(
      (d) => ({
        ...orig,
        id: databaseId(),
        name: uniquePropertyName(d, `${q.label || orig.name} ${dt("copy")}`),
        type: orig.type === "title" ? "text" : orig.type,
        inverseId: undefined,
        inverseName: undefined,
      }),
      (questions, added) => {
        const next = [...questions];
        const at = questions.findIndex((x) => x.id === q.id);
        next.splice((at < 0 ? index : at) + 1, 0, { ...q, id: databaseId(), propertyId: added.id, label: added.name });
        return next;
      },
    );
  };

  const handleLabelChange = (q: FormQuestion, nextLabel: string) => {
    updateQuestion(q.id, { label: nextLabel });
  };

  const syncQuestionPropertyName = (q: FormQuestion, prop: DatabaseProperty, labelText: string) => {
    if (q.syncPropertyName === false || !canEdit) return;
    const trimmed = labelText.trim();
    if (
      trimmed &&
      trimmed !== prop.name &&
      !db.properties.some((other) => other.id !== prop.id && other.name.toLowerCase() === trimmed.toLowerCase())
    ) {
      update((d) => editProperty(d, prop.id, { name: trimmed }));
    }
  };

  return {
    editableUnusedProps, addExistingQuestion, createNewPropertyQuestion, duplicateQuestion, handleLabelChange,
    syncQuestionPropertyName,
  };
}

export type FormQuestions = ReturnType<typeof useFormQuestions>;
