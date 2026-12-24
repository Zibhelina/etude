import { useId, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  GripVertical,
  ImagePlus,
  Lock,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  addProperty,
  databaseId,
  editProperty,
  editView,
  emptyDatabase,
  isComputed,
  rowTitle,
  uniquePropertyName,
  type CellValue,
  type DatabaseDate,
  type DatabaseOption,
  type DatabaseProperty,
  type FormConfig,
  type FormQuestion,
  type FormShowWhen,
  type PropertyType,
  type DatabaseDoc,
} from "../../../../src/core/database.ts";
import { NoteIcon } from "../note-icon";
import { dateValue, FilePicker, Media, Pill } from "./cell";
import {
  colors,
  dt,
  Glyph,
  glyphs,
  IconPicker,
  MenuSelect,
  moved,
  personLabel,
  Pop,
  PropertyChoice,
  Reorder,
  strings,
  tone,
  useDb,
  type SelectOption,
} from "./shared";

const FORM_COVER_GRADIENTS = [
  "linear-gradient(120deg,#395b69,#71bbaa)",
  "linear-gradient(145deg,#ba704b,#e5b887)",
  "linear-gradient(110deg,#626e9d,#b093ad)",
  "linear-gradient(140deg,#2f5148,#87a398)",
];

const ADDABLE_QUESTION_TYPES: readonly PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "checkbox",
  "date",
  "url",
  "email",
  "phone",
  "person",
  "relation",
  "files",
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DANGEROUS_SCHEME_RE = /^\s*(?:javascript|data|vbscript|file|blob):/i;

function isValidFormUrl(raw: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || /^\/[\\/]|^\\/.test(trimmed) || DANGEROUS_SCHEME_RE.test(trimmed)) return false;
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function isAnswerEmpty(p: DatabaseProperty, v: CellValue | undefined): boolean {
  if (v == null || v === "") return true;
  if (p.type === "checkbox") return v !== true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "string") return v.trim().length === 0;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "object") {
    if ("state" in v) return v.state !== "verified";
    return !v.start;
  }
  return false;
}

function matchesShowWhen(cond: FormShowWhen | undefined, answers: Record<string, CellValue>, propsMap: Map<string, DatabaseProperty>): boolean {
  if (!cond) return true;
  const driver = propsMap.get(cond.propertyId);
  if (!driver) return true;
  const val = answers[cond.propertyId];
  switch (cond.operator) {
    case "is_checked":
      return val === true;
    case "is_unchecked":
      return val !== true;
    case "is_empty":
      return isAnswerEmpty(driver, val);
    case "is_not_empty":
      return !isAnswerEmpty(driver, val);
    case "is":
    case "=": {
      if (val == null || cond.value == null) return val === cond.value;
      if (Array.isArray(val)) return val.includes(String(cond.value));
      return String(val) === String(cond.value);
    }
    case "is_not":
    case "!=": {
      if (val == null || cond.value == null) return val !== cond.value;
      if (Array.isArray(val)) return !val.includes(String(cond.value));
      return String(val) !== String(cond.value);
    }
    case "contains": {
      if (Array.isArray(val)) return val.includes(String(cond.value ?? ""));
      return String(val ?? "").toLowerCase().includes(String(cond.value ?? "").toLowerCase());
    }
    case "does_not_contain": {
      if (Array.isArray(val)) return !val.includes(String(cond.value ?? ""));
      return !String(val ?? "").toLowerCase().includes(String(cond.value ?? "").toLowerCase());
    }
    default:
      return true;
  }
}

function sanitizeForm(form: FormConfig, validPropIds: ReadonlySet<string>): FormConfig {
  const seen = new Set<string>();
  const questions: FormQuestion[] = [];
  for (const q of form.questions) {
    if (!validPropIds.has(q.propertyId)) continue;
    const id = seen.has(q.id) ? databaseId() : q.id;
    seen.add(id);
    const out: FormQuestion = { id, propertyId: q.propertyId };
    if (q.label !== undefined && q.label !== "") out.label = q.label.slice(0, 256);
    if (q.description !== undefined && q.description !== "") out.description = q.description.slice(0, 2000);
    if (q.required) out.required = true;
    if (q.hidden) out.hidden = true;
    if (q.longAnswer) out.longAnswer = true;
    if (q.optionsDisplay === "dropdown" || q.optionsDisplay === "list") out.optionsDisplay = q.optionsDisplay;
    if (q.maxSelections !== undefined && Number.isInteger(q.maxSelections) && q.maxSelections >= 1) {
      out.maxSelections = Math.min(500, q.maxSelections);
    }
    if (q.syncPropertyName === false) out.syncPropertyName = false;
    if (q.showWhen && validPropIds.has(q.showWhen.propertyId)) {
      const sw: FormShowWhen = { propertyId: q.showWhen.propertyId, operator: q.showWhen.operator };
      if (q.showWhen.value !== undefined) sw.value = q.showWhen.value;
      out.showWhen = sw;
    }
    questions.push(out);
  }
  const out: FormConfig = { questions };
  if (form.title !== undefined) out.title = form.title.slice(0, 256);
  if (form.description !== undefined) out.description = form.description.slice(0, 10_000);
  if (form.icon !== undefined) out.icon = form.icon;
  if (form.cover !== undefined) out.cover = form.cover;
  if (form.buttonText !== undefined && form.buttonText !== "") out.buttonText = form.buttonText.slice(0, 128);
  if (form.buttonColor) out.buttonColor = form.buttonColor;
  if (form.confirmationTitle !== undefined && form.confirmationTitle !== "") out.confirmationTitle = form.confirmationTitle.slice(0, 256);
  if (form.confirmationBody !== undefined && form.confirmationBody !== "") out.confirmationBody = form.confirmationBody.slice(0, 4000);
  if (form.closed) out.closed = true;
  if (form.anonymous) out.anonymous = true;
  return out;
}

function CoverBanner({ cover }: { cover: string }) {
  const isFile = cover.startsWith("files/");
  const isGrad = /^(linear|radial)-gradient\(/.test(cover);
  return (
    <div
      style={{
        height: 148,
        borderRadius: 12,
        border: "1px solid var(--et-tile-border)",
        overflow: "hidden",
        background: isFile ? undefined : isGrad ? cover : tone(cover),
      }}
    >
      {isFile && <Media file={cover} fit="cover" preview />}
    </div>
  );
}

function FormCoverPicker({ cover, onPick }: { cover: string | null | undefined; onPick: (next: string | null) => void }) {
  return (
    <Pop
      label={dt("cover")}
      body={(close) => (
        <>
          <div className="db-chips">
            {[...colors, ...FORM_COVER_GRADIENTS].map((c, i) => (
              <button
                key={c}
                type="button"
                className="db-form-cover-swatch"
                title={i < colors.length ? dt(c) : `${dt("gradient")} ${i - colors.length + 1}`}
                style={{ background: c.startsWith("linear") ? c : tone(c) }}
                onClick={() => {
                  onPick(c);
                  close();
                }}
              />
            ))}
          </div>
          <FilePicker
            cover
            files={[]}
            change={(list) => {
              if (list[0]) onPick(list[0]);
              close();
            }}
          />
          {cover && (
            <button
              type="button"
              onClick={() => {
                onPick(null);
                close();
              }}
            >
              {dt("removeCover")}
            </button>
          )}
        </>
      )}
    >
      <ImagePlus size={14} />
      {cover ? dt("changeCover") : dt("addCover")}
    </Pop>
  );
}

interface SubmittedState {
  rowId: string | null;
}

export function FormView() {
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

  // Fill mode state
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

  const buttonColorOptions: SelectOption[] = [
    { value: "", label: dt("default") },
    ...colors.map((c) => ({ value: c, label: "● " + dt(c), style: { color: tone(c) } })),
  ];

  const renderFillInput = (q: FormQuestion, p: DatabaseProperty, errId: string, hasError: boolean) => {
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
  };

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
      {activeMode === "edit" && (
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
      )}

      {/* FILL / PREVIEW MODE */}
      {activeMode === "fill" && (
        effectiveForm.closed ? (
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
        ) : submitted ? (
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
        ) : (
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
                  {renderFillInput(q, p, errId, !!errMsg)}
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
        )
      )}
    </div>
  );
}
