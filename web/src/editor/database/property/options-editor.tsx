import { Plus, X } from "lucide-react";
import { databaseId, type DatabaseOption } from "../../../../../src/core/database.ts";
import { Choice, colors, dt, MenuSelect, moved, Reorder, tone } from "../shared";
import { type Props, STATUS_GROUPS } from "./constants";

function OptionRow({
  o,
  index,
  total,
  isStatus,
  onChange,
  onMove,
  onRemove,
}: {
  o: DatabaseOption;
  index: number;
  total: number;
  isStatus: boolean;
  onChange: (change: Partial<DatabaseOption>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="db-line db-option">
      <MenuSelect
        name={dt("color")}
        style={{ color: tone(o.color) }}
        value={o.color}
        options={colors.map((c) => ({
          value: c,
          label: "● " + dt(c),
          style: { color: tone(c) },
        }))}
        change={(color) => onChange({ color })}
      />
      <input
        aria-label={dt("name")}
        className="db-grow"
        value={o.name}
        onChange={(e) => onChange({ name: e.target.value })}
      />
      {isStatus && (
        <Choice
          name={dt("group")}
          options={STATUS_GROUPS}
          value={o.group ?? "todo"}
          change={(group) => onChange({ group })}
        />
      )}
      <Reorder i={index} n={total} move={onMove} />
      <button type="button" title={dt("remove")} onClick={onRemove}>
        <X size={15} />
      </button>
    </div>
  );
}

export function Options({ p, patch }: Props) {
  const list = p.options ?? [];
  const isStatus = p.type === "status";

  function set(o: DatabaseOption, change: Partial<DatabaseOption>) {
    patch({ options: list.map((item) => (item === o ? { ...o, ...change } : item)) });
  }

  function addOpt(group?: "todo" | "in_progress" | "complete") {
    const baseName = group ? dt(group) : dt("option");
    let nextName = `${baseName} ${list.length + 1}`;
    const used = new Set(list.map((x) => x.name.toLowerCase()));
    for (let i = list.length + 1; used.has(nextName.toLowerCase()); i++) nextName = `${baseName} ${i}`;
    patch({
      options: [
        ...list,
        {
          id: databaseId(),
          name: nextName,
          color: colors[(list.length + 1) % colors.length],
          ...(isStatus ? { group: group ?? "todo" } : {}),
        },
      ],
    });
  }

  return (
    <>
      {isStatus && (
        <label>
          {dt("showAs")}
          <Choice
            name={dt("showAs")}
            options={["status", "checkbox"] as const}
            value={p.statusShowAs ?? "status"}
            change={(statusShowAs) => patch({ statusShowAs })}
          />
        </label>
      )}
      {(isStatus || p.type === "select") && list.length > 0 && (
        <label>
          {dt("defaultOption")}
          <MenuSelect
            name={dt("defaultOption")}
            value={p.defaultOptionId ?? ""}
            options={[
              { value: "", label: dt("none") },
              ...list.map((o) => ({ value: o.id, label: o.name || dt("untitled") })),
            ]}
            change={(v) => patch({ defaultOptionId: v || undefined })}
          />
        </label>
      )}
      <div className="db-label">{dt("options")}</div>
      {isStatus ? (
        <div className="db-status-groups">
          {STATUS_GROUPS.map((groupKey) => {
            const members = list.filter((o) => (o.group ?? "todo") === groupKey);
            return (
              <div key={groupKey} className="db-status-group">
                <div className="db-line db-status-group-head" data-group={groupKey}>
                  <span className="db-label db-grow">{dt(groupKey)}</span>
                  <button type="button" onClick={() => addOpt(groupKey)}>
                    <Plus size={14} />
                    {dt("addOption")}
                  </button>
                </div>
                {members.map((o) => {
                  const fullIdx = list.indexOf(o);
                  return (
                    <OptionRow
                      key={o.id}
                      o={o}
                      index={fullIdx}
                      total={list.length}
                      isStatus
                      onChange={(c) => set(o, c)}
                      onMove={(to) => patch({ options: moved(list, fullIdx, to) })}
                      onRemove={() => {
                        const next = list.filter((x) => x !== o);
                        patch({
                          options: next,
                          ...(p.defaultOptionId === o.id ? { defaultOptionId: undefined } : {}),
                        });
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {list.map((o, i) => (
            <OptionRow
              key={o.id}
              o={o}
              index={i}
              total={list.length}
              isStatus={false}
              onChange={(c) => set(o, c)}
              onMove={(to) => patch({ options: moved(list, i, to) })}
              onRemove={() => {
                const next = list.filter((x) => x !== o);
                patch({
                  options: next,
                  ...(p.defaultOptionId === o.id ? { defaultOptionId: undefined } : {}),
                });
              }}
            />
          ))}
          <button type="button" className="db-action" onClick={() => addOpt()}>
            <Plus size={16} />
            {dt("addOption")}
          </button>
        </>
      )}
    </>
  );
}
