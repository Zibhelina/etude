import { useState, type CSSProperties } from "react";
import { Check, Pencil, UserPlus } from "lucide-react";
import { dt, personLabel, strings, tone, useDb } from "../shared";
import { PersonChip } from "./rich-value";
import type { FieldProps } from "./value";

export function PersonField({ p, value, change, close }: FieldProps) {
  const { db, actor, addPersonOption, property } = useDb();
  const [q, setQ] = useState("");
  const selectedIds = strings(value);
  const selectedSet = new Set(selectedIds);
  const single = p.limit === 1;

  const choose = (id: string) => {
    if (single) {
      change(selectedIds.includes(id) ? [] : [id]);
      close();
      return;
    }
    change(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  const trimmed = q.trim();
  const lower = trimmed.toLowerCase();

  // Build deduplicated directory with current actor pinned at top.
  const directory: { id: string; isMe: boolean }[] = [];
  const seen = new Set<string>();
  if (actor) {
    directory.push({ id: actor, isMe: true });
    seen.add(actor);
  }
  for (const person of db.people ?? []) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    directory.push({ id: person.id, isMe: false });
  }
  for (const id of selectedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    directory.push({ id, isMe: false });
  }

  const shown = directory.filter((entry) => {
    if (!lower) return true;
    const info = personLabel(db, entry.id);
    return (
      info.name.toLowerCase().includes(lower)
      || (info.email?.toLowerCase().includes(lower) ?? false)
      || (entry.isMe && "me".includes(lower))
    );
  });

  const exactMatch = Boolean(
    trimmed && directory.some((entry) => personLabel(db, entry.id).name.toLowerCase() === lower),
  );

  const createPerson = () => {
    if (!trimmed) return;
    const created = addPersonOption(trimmed);
    if (single) {
      change([created.id]);
      close();
    } else {
      change(selectedIds.includes(created.id) ? selectedIds : [...selectedIds, created.id]);
      setQ("");
    }
  };

  return (
    <>
      {selectedIds.length > 0 && (
        <div className="db-person-chips">
          {selectedIds.map((id) => (
            <PersonChip
              key={id}
              db={db}
              id={id}
              onRemove={() => change(selectedIds.filter((x) => x !== id))}
            />
          ))}
        </div>
      )}
      <input
        autoFocus
        placeholder={dt("findOrAddPerson")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (shown.length && (!trimmed || exactMatch)) choose(shown[0].id);
            else if (trimmed) createPerson();
          }
        }}
      />
      <div className="db-options">
        {shown.map((entry) => {
          const info = personLabel(db, entry.id);
          return (
            <button type="button" className="db-action" key={entry.id} onClick={() => choose(entry.id)}>
              <span className="db-person-avatar" style={{ "--tone": tone(info.color) } as CSSProperties}>
                {info.initials}
              </span>
              <span className="db-grow truncate">
                {info.name}
                {info.email && <small>{info.email}</small>}
              </span>
              {entry.isMe && <span className="db-person-me">{dt("me")}</span>}
              {selectedSet.has(entry.id) && <Check className="ml-auto" size={16} />}
            </button>
          );
        })}
        {!shown.length && !trimmed && <small>{dt("noResults")}</small>}
      </div>
      {trimmed && !exactMatch && (
        <button type="button" className="db-action" onClick={createPerson}>
          <UserPlus size={15} />
          {dt("addPerson")}: {trimmed}
        </button>
      )}
      <button
        type="button"
        className="db-action"
        onClick={() => {
          close();
          property(p);
        }}
      >
        <Pencil size={14} />
        {dt("editProperty")}
      </button>
    </>
  );
}
