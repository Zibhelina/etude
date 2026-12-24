import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import {
  addProperty,
  databaseId,
  editProperty,
  emptyDatabase,
  isSafeOpenTarget,
  PROPERTY_TYPES,
  removeProperty,
} from "../../../../src/core/database.ts";
import { Choice, dt, Glyph, Pop, useDb, type DatabaseProperty, type DatabaseDoc, type PropertyType } from "./shared";
import { mergeProperty } from "./merge.ts";
import { TypePicker } from "./property/type-picker";
import { Controls } from "./property/controls";

export function AddPropertyPopover({
  onAdded,
  trigger,
  align = "start",
  compact = false,
}: {
  onAdded?: (p: DatabaseProperty) => void;
  trigger?: ReactNode;
  align?: "start" | "end";
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (trigger) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <ToolPopover
          align={align}
          collisionPadding={10}
          sideOffset={7}
          className="db-ui db-pop db-picker-pop"
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <TypePicker close={() => setOpen(false)} onAdded={onAdded} />
        </ToolPopover>
      </Popover>
    );
  }
  return (
    <Pop
      label={dt("addProperty")}
      classes={compact ? "db-plus" : "db-add"}
      contentClass="db-picker-pop"
      align={compact ? "end" : align}
      body={(close) => <TypePicker close={close} onAdded={onAdded} />}
    >
      <Plus size={16} />
      {!compact && dt("addProperty")}
    </Pop>
  );
}

export function AddProperty({ compact = false, onAdded }: { compact?: boolean; onAdded?: (p: DatabaseProperty) => void }) {
  return <AddPropertyPopover compact={compact} align={compact ? "end" : "start"} onAdded={onAdded} />;
}

export interface PropertyDialogProps {
  original?: DatabaseProperty;
  property?: DatabaseProperty | null;
  open?: boolean;
  close?: () => void;
  onClose?: () => void;
  initialType?: PropertyType;
  initialName?: string;
}

function PropertyDialogInner({
  original,
  onClose,
  initialType,
  initialName,
}: {
  original?: DatabaseProperty;
  onClose: () => void;
  initialType?: PropertyType;
  initialName?: string;
}) {
  const { db, update } = useDb();
  const [p, set] = useState<DatabaseProperty>(() => {
    if (original) return original;
    const type = initialType ?? "text";
    const init: DatabaseProperty = { id: databaseId(), name: initialName ?? "", type };
    if (type === "status") {
      init.options = emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group!) }));
    }
    if (type === "relation") init.databaseId = "self";
    if (type === "formula") init.formula = "0";
    if (type === "button") init.actions = [];
    return init;
  });

  const patch = (data: Partial<DatabaseProperty>) => set((x) => ({ ...x, ...data }));

  const invalidNumberBounds =
    p.type === "number" && p.numberMin !== undefined && p.numberMax !== undefined && p.numberMin > p.numberMax;
  const invalidOptions = Boolean(p.options && p.options.some((o) => !o.name.trim()));
  const invalidButtonSteps =
    p.type === "button"
    && (p.actions ?? []).some(
      (step) =>
        (step.type === "confirm" && !step.title.trim())
        || (step.type === "open_page" && !isSafeOpenTarget(step.target)),
    );

  /** What to write: only the fields changed here, unless the new type replaced them all. */
  const edited = (d: DatabaseDoc): Partial<DatabaseProperty> => {
    const now = d.properties.find((x) => x.id === p.id);
    if (!original || !now || original.type !== p.type) return p;
    const merged = mergeProperty(original, p, now);
    const cleared = Object.keys(now).filter((key) => !(key in merged)).map((key) => [key, undefined]);
    return { ...merged, ...Object.fromEntries(cleared) };
  };

  const save = () => {
    if (original && original.type !== p.type && db.rows.length && !confirm(dt("typeWarning"))) return;
    if (update((d) => (original ? editProperty(d, p.id, edited(d)) : addProperty(d, p)))) onClose();
  };

  const isWide = p.type === "formula" || p.type === "button";

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={"db-dialog db-ui" + (isWide ? " db-dialog-wide" : "")} aria-describedby={undefined}>
        <DialogTitle>{dt(original ? "editProperty" : "addProperty")}</DialogTitle>
        <div className="db-line">
          <Glyph p={p} />
          <input
            className="db-grow"
            aria-label={dt("name")}
            placeholder={dt("name")}
            value={p.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </div>
        {p.type !== "title" && (
          <label>
            {dt("type")}
            <Choice
              name={dt("type")}
              value={p.type}
              options={PROPERTY_TYPES.filter((x) => x !== "title")}
              change={(type) => {
                const options =
                  type === "status"
                    ? emptyDatabase().properties[1].options?.map((o) => ({ ...o, name: dt(o.group!) }))
                    : ["select", "multi_select"].includes(type)
                      ? p.options ?? []
                      : undefined;
                set({
                  id: p.id,
                  name: p.name,
                  type,
                  options,
                  ...(type === "relation" ? { databaseId: "self" } : {}),
                  ...(type === "formula" ? { formula: "0" } : {}),
                  ...(type === "button" ? { buttonLabel: p.name || dt("button"), actions: [] } : {}),
                });
              }}
            />
          </label>
        )}
        <Controls p={p} patch={patch} />
        <div className="db-line db-end">
          {original && original.type !== "title" && (
            <button
              type="button"
              className="db-danger mr-auto"
              onClick={() => {
                if (confirm(dt("deleteProperty")) && update((d) => removeProperty(d, p.id))) onClose();
              }}
            >
              <Trash2 size={16} />
              {dt("delete")}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {dt("cancel")}
          </button>
          <button
            type="button"
            className="db-primary"
            disabled={
              !p.name.trim()
              || (p.type === "rollup" && !p.targetId)
              || invalidNumberBounds
              || invalidOptions
              || invalidButtonSteps
            }
            onClick={save}
          >
            {dt("save")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PropertyDialog({
  original,
  property,
  open,
  close,
  onClose,
  initialType,
  initialName,
}: PropertyDialogProps) {
  const isOpen = open ?? true;
  if (!isOpen) return null;
  const resolved = property ?? original ?? undefined;
  const handleClose = onClose ?? close ?? (() => {});
  return (
    <PropertyDialogInner
      key={resolved?.id ?? `new:${initialType ?? "text"}`}
      original={resolved}
      onClose={handleClose}
      initialType={initialType}
      initialName={initialName}
    />
  );
}
