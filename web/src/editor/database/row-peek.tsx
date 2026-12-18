import { useMemo, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import {
  Archive,
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerDownRight,
  Ellipsis,
  ExternalLink,
  File,
  GripVertical,
  ImagePlus,
  Link2,
  Maximize2,
  PanelRight,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { NoteIcon } from "../note-icon";
import { currentLocale, intlLocale, t as tr } from "@/lib/i18n";
import { AddPropertyPopover } from "./property";
import { toast } from "sonner";
import {
  addTemplate,
  databaseId,
  editTemplate,
  isComputed,
  removeRow,
  removeTemplate,
  uniqueTemplateName,
  type DatabaseProperty,
  type DatabaseTemplate,
  type DatabaseVerification,
  type PageLayoutConfig,
  type PageLayoutSection,
} from "../../../../src/core/database.ts";
import { formatDateValue } from "../../../../src/core/database-query.ts";
import {
  deleteRowsWithSubitems,
  duplicateRowWithSubitems,
  setRowParent,
  subitemDescendants,
  unlinkDependency,
  verificationStatus,
  verifyRow,
} from "../../../../src/core/database-structure.ts";
import type { NoteLinkOptions } from "../note-link";
import { Cell, copyLink, FilePicker, Pill } from "./cell";
import { Cover } from "./cards";
import {
  colors,
  dayKey,
  dt,
  fieldOrder,
  Glyph,
  IconPicker,
  label,
  MenuSelect,
  message,
  moved,
  personLabel,
  Pop,
  Reorder,
  RowIcon,
  strings,
  tone,
  toVerifyEndIso,
  useDb,
  verifyEndToDateInput,
  type DatabaseRow,
  type Editor,
  type Result,
} from "./shared";

const gradients = [
  "linear-gradient(120deg,#395b69,#71bbaa)",
  "linear-gradient(145deg,#ba704b,#e5b887)",
  "linear-gradient(110deg,#626e9d,#b093ad)",
  "linear-gradient(140deg,#2f5148,#87a398)",
];

const VERIFY_PRESETS: { key: string; days: number | null }[] = [
  { key: "verify7d", days: 7 },
  { key: "verify30d", days: 30 },
  { key: "verify90d", days: 90 },
  { key: "verify6m", days: 180 },
  { key: "verify1y", days: 365 },
  { key: "verifyIndefinitely", days: null },
];

function CoverPicker({ set }: { set: (x: string | null) => void }) {
  return (
    <Pop
      label={dt("cover")}
      body={(close) => (
        <>
          <div className="db-chips">
            {[...colors, ...gradients].map((c, i) => (
              <button
                title={i < colors.length ? dt(c) : dt("gradient") + " " + (i - colors.length + 1)}
                key={c}
                style={{ background: c.startsWith("linear") ? c : tone(c) }}
                onClick={() => {
                  set(c);
                  close();
                }}
              />
            ))}
          </div>
          <FilePicker
            cover
            files={[]}
            change={(list) => {
              set(list[0]);
              close();
            }}
          />
          <button
            onClick={() => {
              set(null);
              close();
            }}
          >
            {dt("removeCover")}
          </button>
        </>
      )}
    >
      <ImagePlus size={16} />
      {dt("cover")}
    </Pop>
  );
}

function isPropertyEmpty(row: DatabaseRow, p: DatabaseProperty, result: Result): boolean {
  const val = isComputed(p.type) ? result.values[row.id]?.[p.id] : row.props[p.id];
  if (val == null || val === "") return true;
  if (Array.isArray(val)) return val.length === 0;
  if (p.type === "checkbox") return val !== true;
  if (p.type === "verification" && typeof val === "object" && "state" in val) {
    return (val as DatabaseVerification).state !== "verified";
  }
  return false;
}

function VerificationPopoverBody({
  row,
  prop,
  close,
}: {
  row: DatabaseRow;
  prop: DatabaseProperty;
  close: () => void;
}) {
  const { verify, update, actor } = useDb();
  const raw = row.props[prop.id] as DatabaseVerification | undefined;
  const [customEnd, setCustomEnd] = useState(() => verifyEndToDateInput(raw?.end));

  const applyVerify = (opts: { state: "verified" | "unverified"; days?: number | null; end?: string | null }) => {
    if (typeof verify === "function") {
      verify(row, prop, opts);
    } else {
      update((d) => verifyRow(d, row.id, prop.id, { ...opts, verifiedBy: actor }));
    }
    close();
  };

  return (
    <>
      <div className="db-label">{dt("verifyPage")}</div>
      {VERIFY_PRESETS.map((preset) => (
        <button
          type="button"
          key={preset.key}
          className="db-action"
          onClick={() => applyVerify({ state: "verified", days: preset.days })}
        >
          <BadgeCheck size={15} />
          {dt(preset.key)}
        </button>
      ))}
      <hr className="db-sep" />
      <label>
        {dt("untilDate")}
        <input type="date" min={dayKey()} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
      </label>
      <div className="db-line db-end">
        {raw?.state === "verified" && (
          <button
            type="button"
            className="db-danger"
            onClick={() => applyVerify({ state: "unverified" })}
          >
            {dt("removeVerification")}
          </button>
        )}
        <button
          type="button"
          className="db-primary"
          disabled={!customEnd || customEnd < dayKey()}
          onClick={() => applyVerify({ state: "verified", end: toVerifyEndIso(customEnd) })}
        >
          {dt("apply")}
        </button>
      </div>
    </>
  );
}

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

type PeekMode = "side" | "center" | "full";
type Child = { links: NoteLinkOptions; renderEditor?: Editor };

function Frame({
  children,
  actions,
  close,
  name,
  side,
  drawer,
}: {
  side?: boolean;
  children: ReactNode;
  actions: ReactNode;
  close: () => void;
  name: string;
  drawer?: ReactNode;
}) {
  const { peekMode, setPeekMode } = useDb();
  const [overrideMode, setOverrideMode] = useState<PeekMode | null>(() => (side ? "side" : null));
  const [fallbackMode, setFallbackMode] = useState<PeekMode>(() => {
    if (side) return "side";
    const m = localStorage.getItem("etude.database.peek");
    return m === "center" || m === "full" ? m : "side";
  });
  const mode: PeekMode = overrideMode ?? peekMode ?? fallbackMode;

  const chooseMode = (next: PeekMode) => {
    setOverrideMode(next);
    setFallbackMode(next);
    setPeekMode?.(next);
    localStorage.setItem("etude.database.peek", next);
  };

  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="db-scrim" />
        <Dialog.Content
          className={"db-peek db-" + mode}
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            const suggestion = document.querySelector(".note-slash-host:not([data-closing])");
            if (suggestion || document.querySelector(".db-pop[data-state=open],.db-dialog[data-state=open]")) e.preventDefault();
            suggestion?.dispatchEvent(new Event("dismiss-suggestion"));
          }}
          onPointerDownOutside={(e) => {
            if ((e.target as HTMLElement)?.closest(".db-pop,.db-dialog,.note-slash-host")) e.preventDefault();
          }}
        >
          <Dialog.Title className="sr-only">{name}</Dialog.Title>
          <div className="db-ui db-peek-head">
            <div className="db-line">
              {(
                [
                  ["side", PanelRight],
                  ["center", Square],
                  ["full", Maximize2],
                ] as const
              ).map(([key, Icon]) => (
                <button
                  key={key}
                  aria-pressed={mode === key}
                  title={dt(key)}
                  onClick={() => chooseMode(key)}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
            {actions}
            <button title={dt("close")} onClick={close}>
              <X size={19} />
            </button>
          </div>
          <div className="db-peek-body" style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden" }}>
            <div className="db-peek-scroll">{children}</div>
            {drawer && (
              <aside
                className="db-peek-drawer"
                style={{
                  width: "min(320px, 44%)",
                  flex: "none",
                  overflowY: "auto",
                  borderLeft: "var(--line)",
                  padding: "14px",
                  background: "var(--card)",
                }}
              >
                {drawer}
              </aside>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Page({
  row,
  patch,
  links,
  renderEditor,
  template = false,
}: { row: DatabaseRow; patch: (patch: Partial<DatabaseRow>) => void; template?: boolean } & Child) {
  const { note, view, title, db, result, property, setView, readonly, open, update, create, verify, actor } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const [expanded, expand] = useState(false);
  const [subitemsOpen, setSubitemsOpen] = useState(true);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const pageLayout = template ? undefined : db.pageLayout;
  const showIcons = pageLayout?.showPropertyIcons !== false;
  const pinnedIds = useMemo(() => (pageLayout?.pinned ?? []).slice(0, 15), [pageLayout?.pinned]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const all = fieldOrder(db, view).filter((p) => p.type !== "title" && (!template || !isComputed(p.type)));
  const pinnedProps = pinnedIds
    .map((id) => all.find((p) => p.id === id))
    .filter((p): p is DatabaseProperty => Boolean(p));

  const inspectorPool = all.filter((p) => !pinnedSet.has(p.id));
  const isPropHidden = (p: DatabaseProperty): boolean => {
    if (template) return false;
    const vis = pageLayout?.visibility?.[p.id];
    if (vis === "always") return false;
    if (vis === "always_hide") return true;
    if (vis === "hide_when_empty") return isPropertyEmpty(row, p, result);
    return !!view.hidden?.includes(p.id);
  };

  const hiddenCount = inspectorPool.filter(isPropHidden).length;
  const visiblePool = expanded || template ? inspectorPool : inspectorPool.filter((p) => !isPropHidden(p));

  const sections: PageLayoutSection[] = pageLayout?.sections ?? [];
  const sectionedIds = useMemo(() => new Set(sections.flatMap((s) => s.propertyIds)), [sections]);
  const unsectionedList = visiblePool.filter((p) => !sectionedIds.has(p.id));

  // Splice reorder inside the full fieldOrder so hidden properties are never dropped.
  const reorderInFull = (list: DatabaseProperty[], fromIdx: number, toIdx: number) => {
    const fromId = list[fromIdx]?.id;
    const toId = list[toIdx]?.id;
    if (!fromId || !toId) return;
    const fullIds = fieldOrder(db, view).map((x) => x.id);
    const a = fullIds.indexOf(fromId);
    const b = fullIds.indexOf(toId);
    if (a < 0 || b < 0) return;
    setView({ propertyOrder: moved(fullIds, a, b) });
  };

  // Verification status banner.
  const verProp = !template ? db.properties.find((p) => p.type === "verification") : undefined;
  const verRaw = verProp ? (row.props[verProp.id] as DatabaseVerification | undefined) : undefined;
  const verStatus = verProp ? verificationStatus(verRaw) : "unverified";
  const verifierInfo = verRaw?.verifiedBy ? personLabel(db, verRaw.verifiedBy) : null;
  const formattedEnd = verRaw?.end
    ? formatDateValue(verRaw.end, { dateFormat: "short", timeFormat: "hidden" }, intlLocale(currentLocale()))
    : null;

  // Sub-items section data.
  const subCfg = !template && db.subitems?.enabled && pageLayout?.subitemsDisplay !== "off" ? db.subitems : undefined;
  const childRows = useMemo(() => {
    if (!subCfg) return [];
    const seen = new Set<string>();
    const out: DatabaseRow[] = [];
    const byId = new Map(db.rows.map((r) => [r.id, r]));
    for (const id of strings(row.props[subCfg.childPropertyId])) {
      const r = byId.get(id);
      if (r && !r.archived && r.id !== row.id && !seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
    }
    for (const r of db.rows) {
      if (r.archived || r.id === row.id || seen.has(r.id)) continue;
      if (strings(r.props[subCfg.parentPropertyId])[0] === row.id) {
        seen.add(r.id);
        out.push(r);
      }
    }
    return out;
  }, [db.rows, row.id, row.props, subCfg]);
  const statusProp = db.properties.find((p) => p.type === "status");

  // Dependencies data.
  const depCfg = !template && db.dependencies?.enabled ? db.dependencies : undefined;
  const rowById = useMemo(() => new Map(db.rows.map((r) => [r.id, r])), [db.rows]);
  const blockingRows = depCfg
    ? strings(row.props[depCfg.blockingPropertyId])
        .map((id) => rowById.get(id))
        .filter((r): r is DatabaseRow => Boolean(r && !r.archived))
    : [];
  const blockedByRows = depCfg
    ? strings(row.props[depCfg.blockedByPropertyId])
        .map((id) => rowById.get(id))
        .filter((r): r is DatabaseRow => Boolean(r && !r.archived))
    : [];

  // Incoming self-relation backlinks (excluding subitems/dependencies properties).
  const backlinksMode = template ? "off" : (pageLayout?.backlinks ?? "hover");
  const backlinks = useMemo(() => {
    if (backlinksMode === "off") return [];
    const skip = new Set(
      [
        db.subitems?.parentPropertyId,
        db.subitems?.childPropertyId,
        db.dependencies?.blockingPropertyId,
        db.dependencies?.blockedByPropertyId,
      ].filter((x): x is string => Boolean(x))
    );
    const selfRels = db.properties.filter(
      (p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self") && !skip.has(p.id)
    );
    if (!selfRels.length) return [];
    const hits: { row: DatabaseRow; prop: DatabaseProperty }[] = [];
    for (const other of db.rows) {
      if (other.archived || other.id === row.id) continue;
      for (const rel of selfRels) {
        if (strings(other.props[rel.id]).includes(row.id)) {
          hits.push({ row: other, prop: rel });
          break;
        }
      }
    }
    return hits;
  }, [backlinksMode, db.dependencies, db.properties, db.rows, db.subitems, row.id]);

  const createSubitem = () => {
    if (!subCfg || readonly) return;
    if (create({}, undefined, { open: false, parentId: row.id })) {
      setSubitemsOpen(true);
    }
  };

  const renderPropRow = (p: DatabaseProperty, i: number, list: DatabaseProperty[]) => (
    <div className="db-prop" key={p.id}>
      <div className="db-line">
        <button className="db-grow" disabled={readonly || template} title={p.name} onClick={() => property(p)}>
          {showIcons && <Glyph p={p} />}
          <span className="truncate">{p.name}</span>
        </button>
        {!readonly && !template && (
          <div className="db-line db-hover">
            <Reorder i={i} n={list.length} move={(j) => reorderInFull(list, i, j)} />
          </div>
        )}
      </div>
      <Cell p={p} row={row} empty change={(v) => patch({ props: { [p.id]: v } })} />
    </div>
  );

  return (
    <>
      {row.cover && <Cover cover={row.cover} />}
      <div
        className={"db-sheet" + (pageLayout?.fullWidth ? " db-sheet-full" : "")}
        data-full-width={pageLayout?.fullWidth ? "true" : undefined}
      >
        <div className="db-ui">
          {verProp && (verStatus === "verified" || verStatus === "expired") && (
            <div className="db-verify-banner" data-state={verStatus}>
              {verStatus === "verified" ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
              <div className="db-grow">
                <strong>
                  {verStatus === "verified" ? dt("verified") : dt("verificationExpired")}
                </strong>
                <small>
                  {verifierInfo ? dt("verifiedBy") + " " + verifierInfo.name : ""}
                  {verifierInfo && (formattedEnd || verStatus === "verified") ? " · " : ""}
                  {formattedEnd
                    ? (verStatus === "expired" ? dt("expiredOn") : dt("validUntil")) + " " + formattedEnd
                    : verStatus === "verified"
                    ? dt("indefinitely")
                    : ""}
                </small>
              </div>
              {!readonly && (
                <button
                  type="button"
                  onClick={() => {
                    const opts = { state: "verified" as const, days: verProp.verificationDefaultDays ?? 90 };
                    if (typeof verify === "function") verify(row, verProp, opts);
                    else update((d) => verifyRow(d, row.id, verProp.id, { ...opts, verifiedBy: actor }));
                  }}
                >
                  {dt("reverify")}
                </button>
              )}
            </div>
          )}

          <div className="db-line db-page-tools">
            <IconPicker icon={row.icon} size={36} locked={readonly} onPick={(icon) => patch({ icon })} />
            {!readonly && <CoverPicker set={(cover) => patch({ cover })} />}
          </div>
          <input
            className="db-page-title"
            aria-label={titleProp.name}
            autoFocus={!row.props[titleProp.id]}
            placeholder={dt("untitled")}
            readOnly={readonly}
            value={String(row.props[titleProp.id] ?? "")}
            onChange={(e) => patch({ props: { [titleProp.id]: e.target.value } })}
          />

          {pinnedProps.length > 0 && (
            <div className="db-pinned-strip">
              {pinnedProps.map((p) => (
                <div key={p.id} className="db-pinned-item">
                  <span className="db-label db-line" title={p.name}>
                    {showIcons && <Glyph p={p} />}
                    <span>{p.name}</span>
                  </span>
                  <Cell p={p} row={row} empty change={(v) => patch({ props: { [p.id]: v } })} />
                </div>
              ))}
            </div>
          )}

          <div className="db-inspector">
            {unsectionedList.map((p, i) => renderPropRow(p, i, unsectionedList))}

            {sections.map((sec) => {
              const secProps = sec.propertyIds
                .map((id) => visiblePool.find((p) => p.id === id))
                .filter((p): p is DatabaseProperty => Boolean(p));
              if (!secProps.length) return null;
              const isCollapsed = collapsedSections[sec.id] ?? !!sec.collapsed;
              return (
                <div key={sec.id} className="db-prop-section">
                  <button
                    type="button"
                    className="db-section-toggle"
                    aria-expanded={!isCollapsed}
                    onClick={() => setCollapsedSections((cur) => ({ ...cur, [sec.id]: !isCollapsed }))}
                  >
                    {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    <span>{sec.name}</span>
                    <small>{secProps.length}</small>
                  </button>
                  {!isCollapsed && secProps.map((p, i) => renderPropRow(p, i, secProps))}
                </div>
              );
            })}

            <div className="db-line">
              {!template && hiddenCount > 0 && (
                <button className="db-add" aria-expanded={expanded} onClick={() => expand(!expanded)}>
                  <ChevronDown size={15} />
                  {dt(expanded ? "hide" : "show")} {hiddenCount} · {dt("properties")}
                </button>
              )}
              {!readonly && !template && typeof AddPropertyPopover === "function" && (
                <AddPropertyPopover
                  align="start"
                  trigger={
                    <button type="button" className="db-add" title={dt("addProperty")}>
                      <Plus size={16} />
                      {dt("addProperty")}
                    </button>
                  }
                />
              )}
            </div>
          </div>

          {subCfg && (
            <section className="db-peek-section db-peek-subitems">
              <div className="db-line db-peek-section-head">
                <button
                  type="button"
                  className="db-section-toggle db-grow"
                  aria-expanded={subitemsOpen}
                  onClick={() => setSubitemsOpen((v) => !v)}
                >
                  {subitemsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <CornerDownRight size={14} />
                  <span>{dt("subitems")}</span>
                  <small>{childRows.length}</small>
                </button>
                {!readonly && (
                  <button type="button" onClick={createSubitem}>
                    <Plus size={14} />
                    {dt("newSubitem")}
                  </button>
                )}
              </div>
              {subitemsOpen && childRows.length > 0 && (
                <div className="db-peek-sublist">
                  {childRows.map((child) => {
                    const stOpt = statusProp?.options?.find((o) => o.id === child.props[statusProp.id]);
                    return (
                      <div key={child.id} className="db-line db-peek-subitem">
                        <button type="button" className="db-grow" onClick={() => open(child.id)}>
                          <RowIcon row={child} />
                          <span className="truncate">{label(child, titleProp)}</span>
                          {stOpt && <Pill option={stOpt} />}
                        </button>
                        {!readonly && (
                          <button
                            type="button"
                            className="db-hover"
                            title={dt("unlinkSubitem")}
                            onClick={() => update((d) => setRowParent(d, child.id, null))}
                          >
                            <Unlink size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {depCfg && (blockingRows.length > 0 || blockedByRows.length > 0) && (
            <section className="db-peek-section db-peek-deps">
              {blockedByRows.length > 0 && (
                <div className="db-line db-peek-dep-row">
                  <span className="db-label">{dt("blockedBy")}</span>
                  <div className="db-chips">
                    {blockedByRows.map((blocker) => (
                      <span key={blocker.id} className="db-dep-chip">
                        <button type="button" onClick={() => open(blocker.id)}>
                          <RowIcon row={blocker} />
                          <span className="truncate">{label(blocker, titleProp)}</span>
                        </button>
                        {!readonly && (
                          <button
                            type="button"
                            title={dt("removeDependency")}
                            onClick={() => update((d) => unlinkDependency(d, blocker.id, row.id))}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {blockingRows.length > 0 && (
                <div className="db-line db-peek-dep-row">
                  <span className="db-label">{dt("blocking")}</span>
                  <div className="db-chips">
                    {blockingRows.map((targetRow) => (
                      <span key={targetRow.id} className="db-dep-chip">
                        <button type="button" onClick={() => open(targetRow.id)}>
                          <ArrowRight size={13} />
                          <span className="truncate">{label(targetRow, titleProp)}</span>
                        </button>
                        {!readonly && (
                          <button
                            type="button"
                            title={dt("removeDependency")}
                            onClick={() => update((d) => unlinkDependency(d, row.id, targetRow.id))}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {backlinks.length > 0 && (
            <section className={"db-peek-section db-peek-backlinks db-backlinks" + (backlinksMode === "hover" ? " db-backlinks-hover" : "")}>
              <div className="db-label">
                {dt("backlinks")} · {backlinks.length}
              </div>
              <div className="db-chips">
                {backlinks.map(({ row: refRow, prop: relProp }) => (
                  <button
                    type="button"
                    key={refRow.id + ":" + relProp.id}
                    onClick={() => open(refRow.id)}
                  >
                    <RowIcon row={refRow} />
                    <span className="truncate">{label(refRow, titleProp)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="note-body db-body">
          {renderEditor?.({
            doc: row.doc,
            onChange: (doc) => patch({ doc }),
            links,
            page: { id: note.id, title: label(row, titleProp) },
            editable: !readonly,
          })}
        </div>
      </div>
    </>
  );
}

export function RowPeek({ row, links, renderEditor, side }: { row: DatabaseRow; side?: boolean } & Child) {
  const { open, title, note, result, db, readonly, update, mutate, duplicate, edit, customizeLayoutOpen, setCustomizeLayoutOpen } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const [version, setVersion] = useState(0);
  const [customizeOpen, setLocalCustomize] = useState(false);
  const setCustomize = (next: boolean) => {
    setLocalCustomize(next);
    if (next && customizeLayoutOpen) setCustomizeLayoutOpen(false);
  };

  const close = () => {
    setLocalCustomize(false);
    open(null);
  };
  const index = result.rows.findIndex((r) => r.id === row.id);
  const apply = (t: DatabaseTemplate) => {
    if (row.doc.content?.some((n) => n.content?.length) && !confirm(dt("replaceBody"))) return;
    edit(row, { icon: t.icon, cover: t.cover, props: t.props, doc: t.doc });
    setVersion((x) => x + 1);
  };

  const parentId = db.subitems?.enabled ? strings(row.props[db.subitems.parentPropertyId])[0] : undefined;
  const parentRow = parentId ? db.rows.find((r) => r.id === parentId && !r.archived) : undefined;

  const verProp = db.properties.find((p) => p.type === "verification");
  const verStatus = verProp ? verificationStatus(row.props[verProp.id]) : null;

  return (
    <Frame
      close={close}
      side={side}
      name={label(row, titleProp)}
      drawer={customizeOpen ? <CustomizeLayoutPanel onClose={() => setCustomize(false)} /> : undefined}
      actions={
        <>
          <div className="db-line">
            <button title={dt("previous")} disabled={index < 1} onClick={() => open(result.rows[index - 1].id)}>
              <ChevronLeft size={17} />
            </button>
            <button
              title={dt("next")}
              disabled={index < 0 || index >= result.rows.length - 1}
              onClick={() => open(result.rows[index + 1].id)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          {parentRow && (
            <nav className="db-line db-peek-crumb" aria-label={dt("parentItem")}>
              <button type="button" className="db-crumb" onClick={() => open(parentRow.id)}>
                <RowIcon row={parentRow} />
                <span className="truncate">{label(parentRow, titleProp)}</span>
              </button>
              <span className="db-crumb-sep" aria-hidden>
                /
              </span>
              <span className="db-crumb-cur truncate">{label(row, titleProp)}</span>
            </nav>
          )}
          <span className="db-grow" />
          {verProp && verStatus && (
            <Pop
              disabled={readonly}
              label={dt("verify")}
              align="end"
              classes="db-verify"
              body={(done) => <VerificationPopoverBody row={row} prop={verProp} close={done} />}
            >
              <span className="db-verify-inner" data-state={verStatus}>
                {verStatus === "verified" ? (
                  <ShieldCheck size={14} />
                ) : verStatus === "expired" ? (
                  <ShieldAlert size={14} />
                ) : (
                  <Shield size={14} />
                )}
                <span>{dt(verStatus === "unverified" ? "verify" : verStatus)}</span>
              </span>
            </Pop>
          )}
          <button
            title={dt("copyLink")}
            onClick={() => void copyLink(note.id, row.id).then(() => toast.success(dt("copied")), message)}
          >
            <Link2 size={16} />
          </button>
          {!readonly && (
            <Pop
              label={dt("rowActions")}
              align="end"
              body={(done) => (
                <>
                  <button
                    onClick={() => {
                      setCustomize(!customizeOpen);
                      done();
                    }}
                  >
                    <SlidersHorizontal size={16} />
                    {dt("customizeLayout")}
                  </button>
                  <button
                    onClick={() => {
                      if (db.subitems?.enabled && subitemDescendants(db, [row.id]).size > 0) {
                        mutate((d, { actor }) => {
                          const beforeIds = new Set(d.rows.map((r) => r.id));
                          const next = duplicateRowWithSubitems(d, row.id, actor);
                          const addedIds = next.rows.filter((r) => !beforeIds.has(r.id)).map((r) => r.id);
                          return { doc: next, addedIds };
                        });
                      } else {
                        duplicate([row]);
                      }
                      done();
                    }}
                  >
                    <Copy size={16} />
                    {dt("duplicate")}
                  </button>
                  <button
                    onClick={() => {
                      edit(row, { archived: !row.archived });
                      close();
                    }}
                  >
                    <Archive size={16} />
                    {dt(row.archived ? "restore" : "archive")}
                  </button>
                  <button
                    onClick={() => {
                      // Deduplicate template names via uniqueTemplateName.
                      if (
                        update((d) =>
                          addTemplate(d, {
                            name: uniqueTemplateName(d, label(row, titleProp)),
                            props: row.props,
                            icon: row.icon,
                            cover: row.cover,
                            doc: row.doc,
                          })
                        )
                      ) {
                        done();
                      }
                    }}
                  >
                    <Plus size={16} />
                    {dt("saveTemplate")}
                  </button>
                  {!!db.templates.length && <div className="db-label">{dt("applyTemplate")}</div>}
                  {db.templates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        apply(t);
                        done();
                      }}
                    >
                      <ExternalLink size={15} />
                      {t.name}
                    </button>
                  ))}
                  <button
                    className="db-danger"
                    onClick={() => {
                      const hasSub = !!db.subitems?.enabled && subitemDescendants(db, [row.id]).size > 0;
                      if (
                        confirm(dt(hasSub ? "deleteRowsWithSubitems" : "deleteRows")) &&
                        update((d) => (hasSub ? deleteRowsWithSubitems(d, [row.id]) : removeRow(d, row.id)))
                      ) {
                        close();
                      }
                    }}
                  >
                    <Trash2 size={16} />
                    {dt("delete")}
                  </button>
                </>
              )}
            >
              <Ellipsis size={18} />
            </Pop>
          )}
        </>
      }
    >
      <Page
        key={row.id + ":" + version}
        row={row}
        patch={(patch) => edit(row, patch)}
        links={links}
        renderEditor={renderEditor}
      />
    </Frame>
  );
}

function Templates({ close, edit }: { close: () => void; edit: (t: DatabaseTemplate) => void }) {
  const { db, note, create, update } = useDb();
  const current = db.templates.find((t) => t.isDefault);
  const choose = (id: string | null) => {
    close();
    create({}, id);
  };
  const open = (t: DatabaseTemplate) => {
    close();
    edit(t);
  };
  const badge = <small className="db-default">{dt("defaultBadge")}</small>;
  const menu = (item?: DatabaseTemplate) => (
    <Pop
      label={dt("more")}
      align="end"
      body={(done) => (
        <>
          {item && (
            <button onClick={() => open(item)}>
              <Pencil size={15} />
              {dt("editTemplate")}
            </button>
          )}
          <button
            disabled={current === item}
            onClick={() => {
              if (item || current) update((d) => editTemplate(d, (item ?? current)!.id, { isDefault: !!item }));
              done();
            }}
          >
            {dt("setDefault")}
          </button>
          {item && (
            <>
              <button
                onClick={() => {
                  update((d) =>
                    addTemplate(d, {
                      ...item,
                      id: databaseId(),
                      name: uniqueTemplateName(d, item.name + " " + dt("copy")),
                      isDefault: false,
                    })
                  );
                  done();
                }}
              >
                <Copy size={15} />
                {dt("duplicate")}
              </button>
              <button
                className="db-danger"
                onClick={() => {
                  if (confirm(dt("deleteTemplate"))) update((d) => removeTemplate(d, item.id));
                  done();
                }}
              >
                <Trash2 size={15} />
                {dt("delete")}
              </button>
            </>
          )}
        </>
      )}
    >
      <Ellipsis size={17} />
    </Pop>
  );
  return (
    <div className="db-templates">
      <div className="db-label">
        {tr("notes.database.templatesFor", { name: note.local?.pageTitle || note.title || dt("untitled") })}
      </div>
      {db.templates.map((item, i) => {
        const move = (from: number, to: number) => update((d) => ({ ...d, templates: moved(d.templates, from, to) }));
        return (
          <div
            key={item.id}
            className="db-line"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("application/x-db-template")) e.preventDefault();
            }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("application/x-db-template");
              if (id) {
                e.preventDefault();
                move(
                  db.templates.findIndex((t) => t.id === id),
                  i
                );
              }
            }}
          >
            <span
              className="db-grip"
              draggable
              tabIndex={0}
              aria-label={dt("order")}
              onDragStart={(e) => e.dataTransfer.setData("application/x-db-template", item.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                }
              }}
            >
              <GripVertical size={15} />
            </span>
            <button className="db-grow" onClick={() => choose(item.id)}>
              {item.icon ? <NoteIcon icon={item.icon} /> : <File size={16} />}
              <span className="truncate">{item.name}</span>
              {item.isDefault && badge}
            </button>
            {menu(item)}
          </div>
        );
      })}
      <div className="db-line">
        <span className="db-grip" />
        <button className="db-grow" onClick={() => choose(null)}>
          <File size={16} />
          {dt("empty")}
          {!current && badge}
        </button>
        {menu()}
      </div>
      <hr className="db-sep" />
      <button
        className="db-action"
        onClick={() =>
          open({ id: databaseId(), name: "", cover: null, icon: null, props: {}, doc: { type: "doc", content: [] } })
        }
      >
        <Plus size={16} />
        {dt("newTemplate")}
      </button>
    </div>
  );
}

export function NewRows({ links, renderEditor }: Child) {
  const { db, create, update } = useDb();
  const [draft, set] = useState<DatabaseTemplate>();
  const existing = db.templates.some((t) => t.id === draft?.id);
  return (
    <>
      <div className="db-split">
        <button onClick={() => create()}>{dt("new")}</button>
        <Pop
          label={dt("templates")}
          align="end"
          contentClass="db-template-pop"
          body={(close) => <Templates close={close} edit={set} />}
        >
          <ChevronDown size={15} />
        </Pop>
      </div>
      {draft && (
        <Frame
          name={dt("templates")}
          close={() => set(undefined)}
          actions={
            <>
              <span className="db-grow" />
              {existing && (
                <button
                  title={dt("delete")}
                  onClick={() => {
                    if (confirm(dt("deleteTemplate")) && update((d) => removeTemplate(d, draft.id))) set(undefined);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
              <button
                className="db-primary"
                disabled={!draft.name.trim()}
                onClick={() => {
                  if (update((d) => (existing ? editTemplate(d, draft.id, draft) : addTemplate(d, draft)))) {
                    set(undefined);
                  }
                }}
              >
                {dt("save")}
              </button>
            </>
          }
        >
          <div className="db-ui db-template">
            <input
              autoFocus
              placeholder={dt("templateName")}
              value={draft.name}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
            <label>
              <input
                type="checkbox"
                checked={!!draft.isDefault}
                onChange={(e) => set({ ...draft, isDefault: e.target.checked })}
              />
              {dt("default")}
            </label>
          </div>
          <Page
            template
            row={{ ...draft, archived: false, created: "", updated: "", order: 0, uniqueId: 0 }}
            patch={(patch) => set((prev) => prev && { ...prev, ...patch, props: { ...prev.props, ...patch.props } })}
            links={links}
            renderEditor={renderEditor}
          />
        </Frame>
      )}
    </>
  );
}
