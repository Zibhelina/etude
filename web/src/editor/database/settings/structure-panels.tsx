import { Switch } from "@/components/ui/switch";
import type { DependenciesConfig } from "../../../../../src/core/database.ts";
import { disableDependencies, disableSubitems, enableDependencies, enableSubitems } from "../../../../../src/core/database-structure.ts";
import { dt, MenuSelect, useDb, type DatabaseView } from "../shared";
import { copy } from "./filter-model";

export function SubitemsPanel() {
  const { db, view, setView, update } = useDb();
  const enabled = !!db.subitems?.enabled;
  const subtasks = view.subtasks ?? { mode: "nested" as const, filterScope: "parents_and_subitems" as const };
  return (
    <div className="flex flex-col gap-2">
      <div className="db-line justify-between py-1">
        <span className="font-medium text-[13.5px]">{copy("enableSubitems", "Enable sub-items")}</span>
        <Switch
          size="sm"
          checked={enabled}
          onCheckedChange={(on) => update((d) => (on ? enableSubitems(d) : disableSubitems(d)))}
        />
      </div>
      <p className="db-muted text-[12px]">
        {copy("subitemsHint", "Organize rows into nested parent and child hierarchies.")}
      </p>
      {enabled && (
        <>
          <label>
            {dt("display")}
            <MenuSelect
              name={dt("display")}
              value={subtasks.mode}
              options={[
                { value: "nested", label: copy("nested", "Nested") },
                { value: "flattened", label: copy("flattened", "Flattened") },
                { value: "hidden", label: copy("hidden", "Hidden") },
                { value: "disabled", label: copy("disabled", "Disabled") },
              ]}
              change={(mode) =>
                setView({
                  subtasks: {
                    ...subtasks,
                    mode: mode as NonNullable<DatabaseView["subtasks"]>["mode"],
                  },
                })
              }
            />
          </label>
          <label>
            {copy("filterScope", "Filter scope")}
            <MenuSelect
              name={copy("filterScope", "Filter scope")}
              value={subtasks.filterScope ?? "parents_and_subitems"}
              options={[
                { value: "parents_only", label: copy("parentsOnly", "Parents only") },
                { value: "parents_and_subitems", label: copy("parentsAndSubitems", "Parents & sub-items") },
                { value: "subitems_only", label: copy("subitemsOnly", "Sub-items only") },
              ]}
              change={(filterScope) =>
                setView({
                  subtasks: {
                    ...subtasks,
                    filterScope: filterScope as NonNullable<DatabaseView["subtasks"]>["filterScope"],
                  },
                })
              }
            />
          </label>
        </>
      )}
    </div>
  );
}

export function DependenciesPanel() {
  const { db, update } = useDb();
  const enabled = !!db.dependencies?.enabled;
  const shiftMode: DependenciesConfig["shiftMode"] = db.dependencies?.shiftMode ?? "shift_overlapping";
  const avoidWeekends = !!db.dependencies?.avoidWeekends;

  return (
    <div className="flex flex-col gap-2">
      <div className="db-line justify-between py-1">
        <span className="font-medium text-[13.5px]">{copy("enableDependencies", "Enable dependencies")}</span>
        <Switch
          size="sm"
          checked={enabled}
          onCheckedChange={(on) => update((d) => (on ? enableDependencies(d) : disableDependencies(d)))}
        />
      </div>
      <p className="db-muted text-[12px]">
        {copy("dependenciesHint", "Link blocking and blocked-by tasks and auto-shift dates on Timeline.")}
      </p>
      {enabled && db.dependencies && (
        <>
          <label>
            {copy("autoShift", "Auto-shift")}
            <MenuSelect
              name={copy("autoShift", "Auto-shift")}
              value={shiftMode}
              options={[
                { value: "shift_overlapping", label: copy("shiftOverlapping", "Shift only when overlapping") },
                { value: "shift_maintain_gap", label: copy("shiftMaintainGap", "Shift & maintain gap") },
                { value: "no_shift", label: copy("noShift", "Do not automatically shift") },
              ]}
              change={(next) =>
                update((d) =>
                  d.dependencies
                    ? { ...d, dependencies: { ...d.dependencies, shiftMode: next as DependenciesConfig["shiftMode"] } }
                    : d,
                )
              }
            />
          </label>
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{copy("avoidWeekends", "Avoid weekends")}</span>
            <Switch
              size="sm"
              checked={avoidWeekends}
              onCheckedChange={(next) =>
                update((d) => (d.dependencies ? { ...d, dependencies: { ...d.dependencies, avoidWeekends: next } } : d))
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
