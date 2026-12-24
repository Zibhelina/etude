import { ChevronDown, Eye, EyeOff } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { AGGREGATIONS } from "../../../../../src/core/database.ts";
import { Choice, dt, groupName, MenuSelect, moved, PropertyChoice, Reorder, useDb, type DatabaseGrouping } from "../shared";
import { NumberInput } from "../number-input";
import { copy, dated } from "./filter-model";
import { boardTypes } from "./layout-options";

function ColumnCalculation() {
  const { db, view, setView } = useDb();
  const id = Object.keys(view.calculations ?? {})[0];
  return (
    <>
      <label>
        {dt("calculate")}
        <PropertyChoice
          name={dt("calculate")}
          nullable
          value={id}
          options={db.properties.filter((p) => p.type !== "button")}
          change={(key) => setView({ calculations: key ? { [key]: "count_values" } : undefined })}
        />
      </label>
      {id && (
        <Choice
          name={dt("calculate")}
          options={AGGREGATIONS.filter((x) => x !== "show_original" && x !== "show_unique")}
          value={view.calculations?.[id]}
          change={(op) => setView({ calculations: op === "none" ? undefined : { [id]: op } })}
        />
      )}
    </>
  );
}

export function Grouping({ sub = false }: { sub?: boolean }) {
  const { db, view, setView, result } = useDb();
  const field = sub ? "subgroup" : "group";
  const group = view[field];
  const board = view.layout === "board";
  const options = db.properties.filter(
    (p) =>
      p.type !== "button" &&
      (boardTypes.includes(p.type) ||
        (!board && ["date", "created_time", "last_edited_time", "text", "number", "title", "formula", "rollup"].includes(p.type))) &&
      (!sub || p.id !== view.group?.propertyId),
  );
  const set = (patch?: Partial<DatabaseGrouping>) => {
    if (!patch) {
      setView({ [field]: undefined });
      return;
    }
    if (!group) return;
    const next: DatabaseGrouping = { ...group, ...patch };
    if (next.rangeStart !== undefined && next.rangeEnd !== undefined && next.rangeStart > next.rangeEnd) {
      next.rangeEnd = next.rangeStart;
    }
    setView({ [field]: next });
  };
  const prop = options.find((p) => p.id === group?.propertyId);
  const groups = sub ? result.groups.flatMap((g) => g.groups) : result.groups;
  const keys = [...new Map(groups.map((g) => [g.key, { name: groupName(prop, g, group?.interval), collapsed: g.collapsed, hidden: g.hidden }]))];
  const hiddenIds = group?.hidden ?? [];
  const collapsedIds = group?.collapsed ?? [];

  return (
    <>
      <label>
        {dt(field)}
        <PropertyChoice
          nullable={!board || sub}
          name={dt(field)}
          options={options}
          value={group?.propertyId}
          change={(id) =>
            setView({
              [field]: id ? { propertyId: id } : undefined,
              ...(!sub && view.subgroup?.propertyId === id ? { subgroup: undefined } : {}),
            })
          }
        />
      </label>
      {sub && !view.group && (
        <p className="db-muted text-[12px]">{copy("chooseGroupFirst", "Select a primary group before adding a sub-group.")}</p>
      )}
      {group && (
        <>
          {prop?.type === "status" && (
            <label>
              {copy("groupBy", "Group by")}
              <MenuSelect
                name={copy("groupBy", "Group by")}
                value={group.statusBy ?? "option"}
                options={[
                  { value: "option", label: copy("option", "Option") },
                  { value: "group", label: dt("group") },
                ]}
                change={(statusBy) => set({ statusBy: statusBy as "option" | "group", manual: undefined })}
              />
            </label>
          )}
          {prop && dated(prop) && (
            <label>
              {dt("interval")}
              <Choice
                name={dt("interval")}
                value={group.interval ?? "day"}
                options={["day", "week", "month", "year", "relative"] as const}
                change={(interval) => set({ interval })}
              />
            </label>
          )}
          {prop?.type === "number" && (
            <>
              <label>
                {copy("rangeStart", "Range start")}
                <NumberInput
                  placeholder={copy("auto", "Auto")}
                  value={group.rangeStart}
                  commit={(rangeStart) => set({ rangeStart })}
                />
              </label>
              <label>
                {copy("rangeEnd", "Range end")}
                <NumberInput
                  placeholder={copy("auto", "Auto")}
                  value={group.rangeEnd}
                  commit={(rangeEnd) => set({ rangeEnd })}
                />
              </label>
              <label>
                {dt("bucket")}
                <NumberInput
                  min={1}
                  value={group.bucket ?? 10}
                  commit={(bucket) => bucket !== undefined && bucket > 0 && set({ bucket })}
                />
              </label>
            </>
          )}
          <label>
            {dt("order")}
            <Choice
              name={dt("order")}
              value={group.order ?? "manual"}
              options={["manual", "asc", "desc"] as const}
              change={(order) => set({ order })}
            />
          </label>
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{dt("hideEmpty")}</span>
            <Switch size="sm" checked={!!group.hideEmpty} onCheckedChange={(hideEmpty) => set({ hideEmpty })} />
          </div>
          {keys.length > 0 && (
            <>
              <div className="db-label">{copy("groups", "Groups")}</div>
              <div className="db-options">
                {keys.map(([key, info], i) => {
                  const isHidden = hiddenIds.includes(key);
                  const isCollapsed = collapsedIds.includes(key);
                  return (
                    <div className="db-line" key={key || "__empty__"}>
                      <span className="db-grow truncate text-[13px]">{info.name}</span>
                      {(!group.order || group.order === "manual") && (
                        <Reorder
                          i={i}
                          n={keys.length}
                          move={(j) =>
                            set({
                              manual: moved(
                                keys.map((x) => x[0]),
                                i,
                                j,
                              ),
                            })
                          }
                        />
                      )}
                      <button
                        type="button"
                        title={isCollapsed ? copy("expandGroup", "Expand group") : copy("collapseGroup", "Collapse group")}
                        onClick={() =>
                          set({
                            collapsed: isCollapsed ? collapsedIds.filter((x) => x !== key) : [...collapsedIds, key],
                          })
                        }
                      >
                        <ChevronDown size={14} className={isCollapsed ? "-rotate-90" : ""} />
                      </button>
                      <button
                        type="button"
                        title={dt(isHidden ? "show" : "hide")}
                        onClick={() =>
                          set({
                            hidden: isHidden ? hiddenIds.filter((x) => x !== key) : [...hiddenIds, key],
                          })
                        }
                      >
                        {isHidden ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      {board && !sub && (
        <>
          <hr className="db-sep" />
          <ColumnCalculation />
        </>
      )}
    </>
  );
}
