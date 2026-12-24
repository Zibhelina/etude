import { ChevronDown, ChevronRight } from "lucide-react";
import { Pill } from "./cell";
import { groupName, useDb, type Group } from "./shared";

export function GroupLabel({ group, sub = false }: { group: Group; sub?: boolean }) {
  const { view, db, collapse } = useDb();
  const spec = sub ? view.subgroup : view.group;
  const p = db.properties.find((prop) => prop.id === spec?.propertyId);
  const option = p?.options?.find((o) => o.id === group.key);
  const name = groupName(p, group, spec?.interval);
  return (
    <button type="button" aria-expanded={!group.collapsed} className="db-group" onClick={() => collapse(group, sub)}>
      {group.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
      {option ? <Pill option={option} /> : name}
      <small>{group.rows.length}</small>
    </button>
  );
}
