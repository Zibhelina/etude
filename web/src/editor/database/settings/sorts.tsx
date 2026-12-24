import { Plus, X } from "lucide-react";
import { Choice, dt, moved, PropertyChoice, Reorder, useDb, type DatabaseView } from "../shared";

export function Sorts() {
  const { db, title, view, setView } = useDb();
  const sortable = db.properties.filter((p) => p.type !== "button");
  const list = view.sorts ?? [];
  const set = (sorts: DatabaseView["sorts"]) => setView({ sorts });
  return (
    <>
      {list.map((s, i) => (
        <div key={`${s.propertyId}-${i}`} className="db-line db-sort">
          <PropertyChoice
            name={dt("property")}
            options={sortable}
            value={s.propertyId}
            change={(propertyId) => set(list.map((x, idx) => (idx === i ? { ...s, propertyId } : x)))}
          />
          <Choice
            name={dt("direction")}
            options={["asc", "desc"] as const}
            value={s.direction}
            change={(direction) => set(list.map((x, idx) => (idx === i ? { ...s, direction } : x)))}
          />
          <Reorder i={i} n={list.length} move={(j) => set(moved(list, i, j))} />
          <button type="button" title={dt("remove")} onClick={() => set(list.filter((_, idx) => idx !== i))}>
            <X size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="db-action"
        onClick={() =>
          set([
            ...list,
            {
              propertyId: sortable.find((p) => !list.some((x) => x.propertyId === p.id))?.id ?? title.id,
              direction: "asc",
            },
          ])
        }
      >
        <Plus size={15} />
        {dt("addSort")}
      </button>
    </>
  );
}
