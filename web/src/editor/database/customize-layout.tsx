import { useState } from "react";
import { Pin, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { databaseId, type PageLayoutConfig } from "../../../../src/core/database.ts";
import { dt, Glyph, MenuSelect, Pop, useDb } from "./shared";

export function CustomizeLayoutPanel({ onClose, embedded = false }: { onClose?: () => void; embedded?: boolean }) {
  const { db, update, readonly } = useDb();
  const layout = db.pageLayout ?? {};
  const properties = db.properties.filter((p) => p.type !== "title");
  const pinnedSet = new Set(layout.pinned ?? []);
  const [newSectionName, setNewSectionName] = useState("");

  const patchLayout = (fn: (prev: PageLayoutConfig) => PageLayoutConfig | undefined) => {
    if (readonly) return;
    update((d) => {
      const next = fn(d.pageLayout ?? {});
      const out = { ...d };
      if (next && Object.keys(next).length > 0) out.pageLayout = next;
      else delete out.pageLayout;
      return out;
    });
  };

  const togglePin = (propId: string) => {
    patchLayout((prev) => {
      const cur = prev.pinned ?? [];
      const next = cur.includes(propId)
        ? cur.filter((id) => id !== propId)
        : cur.length < 15
        ? [...cur, propId]
        : cur;
      const copy = { ...prev };
      if (next.length) copy.pinned = next;
      else delete copy.pinned;
      return copy;
    });
  };

  const setVisibility = (propId: string, mode: "always" | "hide_when_empty" | "always_hide") => {
    patchLayout((prev) => ({
      ...prev,
      visibility: { ...(prev.visibility ?? {}), [propId]: mode },
    }));
  };

  const addSection = () => {
    const trimmed = newSectionName.trim();
    if (!trimmed) return;
    patchLayout((prev) => ({
      ...prev,
      sections: [...(prev.sections ?? []), { id: databaseId(), name: trimmed, propertyIds: [] }],
    }));
    setNewSectionName("");
  };

  const removeSection = (sectionId: string) => {
    patchLayout((prev) => {
      const next = (prev.sections ?? []).filter((s) => s.id !== sectionId);
      const copy = { ...prev };
      if (next.length) copy.sections = next;
      else delete copy.sections;
      return copy;
    });
  };

  const toggleSectionProp = (sectionId: string, propId: string) => {
    patchLayout((prev) => ({
      ...prev,
      sections: (prev.sections ?? []).map((s) => {
        if (s.id === sectionId) {
          const has = s.propertyIds.includes(propId);
          return { ...s, propertyIds: has ? s.propertyIds.filter((id) => id !== propId) : [...s.propertyIds, propId] };
        }
        // Keep each property owned by at most one section.
        return s.propertyIds.includes(propId) ? { ...s, propertyIds: s.propertyIds.filter((id) => id !== propId) } : s;
      }),
    }));
  };

  return (
    <div className="db-ui db-layout-builder db-customize-panel">
      {!embedded && (
        <div className="db-line db-customize-head">
          <strong className="db-grow">{dt("customizeLayout")}</strong>
          {onClose && (
            <button type="button" title={dt("close")} onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>
      )}

      <div className="db-customize-group">
        <div className="db-label">{dt("pageDisplay")}</div>
        <label>
          <input
            type="checkbox"
            disabled={readonly}
            checked={layout.showPropertyIcons !== false}
            onChange={(e) => patchLayout((prev) => ({ ...prev, showPropertyIcons: e.target.checked }))}
          />
          {dt("showPropertyIcons")}
        </label>
        <label>
          <input
            type="checkbox"
            disabled={readonly}
            checked={!!layout.fullWidth}
            onChange={(e) => patchLayout((prev) => ({ ...prev, fullWidth: e.target.checked }))}
          />
          {dt("fullWidthPage")}
        </label>
        <label>
          {dt("subitemsSection")}
          <MenuSelect
            name={dt("subitemsSection")}
            value={layout.subitemsDisplay ?? "section"}
            options={[
              { value: "section", label: dt("section") },
              { value: "property", label: dt("property") },
              { value: "off", label: dt("off") },
            ]}
            change={(v) =>
              patchLayout((prev) => ({ ...prev, subitemsDisplay: v as PageLayoutConfig["subitemsDisplay"] }))
            }
          />
        </label>
        <label>
          {dt("backlinks")}
          <MenuSelect
            name={dt("backlinks")}
            value={layout.backlinks ?? "hover"}
            options={[
              { value: "always", label: dt("alwaysShow") },
              { value: "hover", label: dt("showOnHover") },
              { value: "off", label: dt("off") },
            ]}
            change={(v) => patchLayout((prev) => ({ ...prev, backlinks: v as PageLayoutConfig["backlinks"] }))}
          />
        </label>
      </div>

      <hr className="db-sep" />

      <div className="db-customize-group">
        <div className="db-label">{dt("properties")}</div>
        {properties.map((p) => {
          const isPinned = pinnedSet.has(p.id);
          const vis = layout.visibility?.[p.id] ?? "always";
          return (
            <div key={p.id} className="db-line db-customize-prop">
              <Glyph p={p} />
              <span className="db-grow truncate">{p.name}</span>
              <button
                type="button"
                disabled={readonly || (!isPinned && pinnedSet.size >= 15)}
                aria-pressed={isPinned}
                title={dt(isPinned ? "unpinProperty" : "pinProperty")}
                onClick={() => togglePin(p.id)}
              >
                <Pin size={14} />
              </button>
              <MenuSelect
                name={p.name + " " + dt("visibility")}
                value={vis}
                options={[
                  { value: "always", label: dt("alwaysShow") },
                  { value: "hide_when_empty", label: dt("hideWhenEmpty") },
                  { value: "always_hide", label: dt("alwaysHide") },
                ]}
                change={(v) => setVisibility(p.id, v as "always" | "hide_when_empty" | "always_hide")}
              />
            </div>
          );
        })}
      </div>

      <hr className="db-sep" />

      <div className="db-customize-group">
        <div className="db-label">{dt("sections")}</div>
        {(layout.sections ?? []).map((sec) => (
          <div key={sec.id} className="db-customize-section">
            <div className="db-line">
              <span className="db-grow truncate">{sec.name}</span>
              <Pop
                label={dt("properties")}
                align="end"
                body={
                  <div className="db-checklist">
                    {properties.map((p) => (
                      <label key={p.id}>
                        <input
                          type="checkbox"
                          disabled={readonly}
                          checked={sec.propertyIds.includes(p.id)}
                          onChange={() => toggleSectionProp(sec.id, p.id)}
                        />
                        <Glyph p={p} />
                        <span className="truncate">{p.name}</span>
                      </label>
                    ))}
                  </div>
                }
              >
                <Plus size={14} />
                <small>{sec.propertyIds.length}</small>
              </Pop>
              <button type="button" disabled={readonly} title={dt("remove")} onClick={() => removeSection(sec.id)}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        {!readonly && (
          <div className="db-line">
            <input
              className="db-grow"
              placeholder={dt("newSectionName")}
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSection();
                }
              }}
            />
            <button type="button" disabled={!newSectionName.trim()} onClick={addSection}>
              <Plus size={15} />
              {dt("addSection")}
            </button>
          </div>
        )}
      </div>

      <hr className="db-sep" />

      {!readonly && (
        <button
          type="button"
          className="db-action db-danger"
          onClick={() => patchLayout(() => undefined)}
        >
          <RotateCcw size={15} />
          {dt("resetLayout")}
        </button>
      )}
    </div>
  );
}
