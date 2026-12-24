import { useEffect, useState } from "react";
import { CustomizeLayoutPanel } from "./customize-layout";
import {
  Archive,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FileText,
  GitBranch,
  LayoutGrid,
  Layers,
  ListFilter,
  ListTree,
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  PanelRight,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
  Zap,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { ToolPopover } from "@/components/ui/workspace";
import { t } from "@/lib/i18n";
import type { DatabaseLayout } from "../../../../src/core/database.ts";
import { dt, label, layouts, MenuSelect, Pop, useDb } from "./shared";
import { copy, countRules, groupFilter } from "./settings/filter-model";
import { Rules } from "./settings/filter-rules";
import { Sorts } from "./settings/sorts";
import { Grouping } from "./settings/grouping";
import { Properties } from "./settings/properties";
import { LayoutOptions, LayoutPickerGrid, type SettingsRoute } from "./settings/layout-options";
import { ConditionalColorsPanel } from "./settings/conditional-colors";
import { DependenciesPanel, SubitemsPanel } from "./settings/structure-panels";
import { AutomationsPanel } from "./settings/automations";

export { groupFilter, ruleFor, countRules } from "./settings/filter-model";
export { boardTypes, LayoutPickerGrid, LayoutOptions, type SettingsRoute } from "./settings/layout-options";
export { Sorts } from "./settings/sorts";
export { Properties } from "./settings/properties";
export { AutomationsPanel } from "./settings/automations";
export { FilterBar } from "./settings/filter-bar";

// ---------------------------------------------------------------- Streamlined Toolbar Tools

export function Tools({
  filterOpen,
  setFilterOpen,
}: {
  filterOpen: boolean;
  setFilterOpen: (v: boolean) => void;
}) {
  const { db, view, readonly } = useDb();
  if (readonly) return null;
  const activeAutos = (db.automations ?? []).filter((a) => a.enabled).length;
  const hasAutoError = (db.automations ?? []).some((a) => !!a.lastError);
  return (
    <>
      <button
        type="button"
        title={dt("filter")}
        aria-label={dt("filter")}
        aria-expanded={filterOpen}
        data-active={!!countRules(groupFilter(view.filter))}
        onClick={() => setFilterOpen(!filterOpen)}
      >
        <ListFilter size={17} />
      </button>
      <Pop
        label={dt("sort")}
        classes={view.sorts?.length ? "is-sorted" : ""}
        wide
        align="end"
        body={<Sorts />}
      >
        <ArrowUpDown size={16} />
      </Pop>
      <Pop
        label={copy("automations", "Automations")}
        classes={hasAutoError ? "db-danger is-sorted" : activeAutos > 0 ? "is-sorted" : ""}
        wide
        align="end"
        body={<AutomationsPanel />}
      >
        <Zap size={16} />
      </Pop>
    </>
  );
}

export interface SettingsProps {
  embedded?: boolean;
  canWrite?: boolean;
  onLock?: () => void;
  onDuplicateView?: () => void;
  onDeleteView?: () => void;
  onChooseLayout?: (layout: DatabaseLayout) => void;
  onImportCsv?: () => void;
  onImportJson?: () => void;
  onImportNotion?: () => void;
  onExportCsvView?: () => void;
  onExportCsvAll?: () => void;
  onExportJson?: () => void;
  onExportMarkdown?: () => void;
}

export function Settings({
  embedded = false,
  canWrite = true,
  onLock,
  onDuplicateView,
  onDeleteView,
  onChooseLayout,
  onImportCsv,
  onImportJson,
  onImportNotion,
  onExportCsvView,
  onExportCsvAll,
  onExportJson,
  onExportMarkdown,
}: SettingsProps) {
  const {
    db,
    view,
    setView,
    readonly,
    open: openRow,
    title,
    turnIntoPage,
    turnIntoInline,
    customizeLayoutOpen,
    setCustomizeLayoutOpen,
  } = useDb();
  const [open, setOpen] = useState(false);
  const [stack, setStack] = useState<SettingsRoute[]>(["root"]);

  useEffect(() => {
    if (customizeLayoutOpen) {
      setOpen(true);
      setStack(["root", "customize"]);
    }
  }, [customizeLayoutOpen]);

  if (readonly && !canWrite) return null;

  const route = stack[stack.length - 1];
  const push = (r: SettingsRoute) => setStack((s) => [...s, r]);
  const pop = () =>
    setStack((s) => {
      const next = s.length > 1 ? s.slice(0, -1) : s;
      if (next[next.length - 1] !== "customize" && customizeLayoutOpen) setCustomizeLayoutOpen(false);
      return next;
    });
  const close = () => {
    setOpen(false);
    setStack(["root"]);
    if (customizeLayoutOpen) setCustomizeLayoutOpen(false);
  };

  const LayoutIcon = layouts[view.layout];
  const shownProps = db.properties.length - (view.hidden?.length ?? 0);
  const filterCount = countRules(groupFilter(view.filter));
  const sortCount = view.sorts?.length ?? 0;
  const colorCount = (view.conditionalColors ?? []).filter((r) => r.enabled).length;
  const activeAutos = (db.automations ?? []).filter((a) => a.enabled).length;
  const hasAutoError = (db.automations ?? []).some((a) => !!a.lastError);
  const groupProp = db.properties.find((p) => p.id === view.group?.propertyId);
  const subProp = db.properties.find((p) => p.id === view.subgroup?.propertyId);
  const archivedRows = db.rows.filter((r) => r.archived);
  const supportsGroup = view.layout === "table" || view.layout === "board" || view.layout === "list" || view.layout === "gallery";
  const supportsSubgroup = view.layout === "board" || view.layout === "table" || view.layout === "list";

  const routeTitle: Record<SettingsRoute, string> = {
    root: dt("viewSettings"),
    layout: dt("layout"),
    properties: dt("properties"),
    filter: dt("filter"),
    sort: dt("sort"),
    group: dt("group"),
    subgroup: copy("subgroup", "Sub-group"),
    colors: copy("conditionalColor", "Conditional color"),
    subitems: copy("subitems", "Sub-items"),
    dependencies: copy("dependencies", "Dependencies"),
    automations: copy("automations", "Automations"),
    customize: copy("customizePage", "Customize page"),
    export: copy("exportMenu", "Export"),
    archived: dt("archived"),
  };

  const handleLayoutPick = (layout: DatabaseLayout) => {
    if (onChooseLayout) {
      onChooseLayout(layout);
    } else {
      setView({ layout, ...(layout === "board" ? {} : { group: view.group, subgroup: view.subgroup }) });
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setOpen(true);
          setStack(["root"]);
        } else {
          close();
        }
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" title={dt("viewSettings")} aria-label={dt("viewSettings")}>
          <SlidersHorizontal size={16} />
        </button>
      </PopoverTrigger>
      <ToolPopover
        align="end"
        sideOffset={7}
        collisionPadding={10}
        className={
          "db-ui db-pop db-settings-pop !w-[min(320px,calc(100vw-20px))] " +
          (route === "filter" || route === "automations" || route === "colors" ? "!w-[min(380px,calc(100vw-20px))]" : "")
        }
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          if (stack.length > 1) {
            e.preventDefault();
            pop();
          }
        }}
      >
        {route !== "root" && (
          <div className="db-settings-nav sticky top-0 z-10 bg-[var(--card)]">
            <button type="button" title={copy("back", "Back")} onClick={pop}>
              <ChevronLeft size={16} />
            </button>
            <strong>{routeTitle[route]}</strong>
            <button type="button" title={dt("close")} onClick={close}>
              <X size={15} />
            </button>
          </div>
        )}

        {route === "root" && (
          <div className="db-settings-section">
            {!readonly && (
              <>
                <button type="button" className="db-settings-row" onClick={() => push("layout")}>
                  <LayoutIcon size={15} />
                  <span>{dt("layout")}</span>
                  <span className="db-settings-meta">{dt(view.layout)}</span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("properties")}>
                  <LayoutGrid size={15} />
                  <span>{dt("properties")}</span>
                  <span className="db-settings-meta">
                    {shownProps} {copy("shown", "shown")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("filter")}>
                  <ListFilter size={15} />
                  <span>{dt("filter")}</span>
                  {filterCount > 0 && <span className="db-settings-meta">{filterCount}</span>}
                  <ChevronRight size={14} className={filterCount > 0 ? undefined : "ml-auto"} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("sort")}>
                  <ArrowUpDown size={15} />
                  <span>{dt("sort")}</span>
                  {sortCount > 0 && <span className="db-settings-meta">{sortCount}</span>}
                  <ChevronRight size={14} className={sortCount > 0 ? undefined : "ml-auto"} />
                </button>
                {supportsGroup && (
                  <button type="button" className="db-settings-row" onClick={() => push("group")}>
                    <Layers size={15} />
                    <span>{dt("group")}</span>
                    <span className="db-settings-meta">{groupProp?.name ?? dt("none")}</span>
                    <ChevronRight size={14} />
                  </button>
                )}
                {supportsSubgroup && (
                  <button type="button" className="db-settings-row" onClick={() => push("subgroup")}>
                    <Layers size={15} />
                    <span>{copy("subgroup", "Sub-group")}</span>
                    <span className="db-settings-meta">{subProp?.name ?? dt("none")}</span>
                    <ChevronRight size={14} />
                  </button>
                )}
                <button type="button" className="db-settings-row" onClick={() => push("colors")}>
                  <Palette size={15} />
                  <span>{copy("conditionalColor", "Conditional color")}</span>
                  {colorCount > 0 && <span className="db-settings-meta">{colorCount}</span>}
                  <ChevronRight size={14} className={colorCount > 0 ? undefined : "ml-auto"} />
                </button>

                <hr className="db-sep" />

                <button type="button" className="db-settings-row" onClick={() => push("subitems")}>
                  <ListTree size={15} />
                  <span>{copy("subitems", "Sub-items")}</span>
                  <span className="db-settings-meta">{db.subitems?.enabled ? copy("on", "On") : copy("off", "Off")}</span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("dependencies")}>
                  <GitBranch size={15} />
                  <span>{copy("dependencies", "Dependencies")}</span>
                  <span className="db-settings-meta">
                    {db.dependencies?.enabled ? copy("on", "On") : copy("off", "Off")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("automations")}>
                  <Zap size={15} className={hasAutoError ? "db-danger" : undefined} />
                  <span>{copy("automations", "Automations")}</span>
                  <span className={"db-settings-meta " + (hasAutoError ? "db-danger" : "")}>
                    {hasAutoError ? copy("error", "Error") : activeAutos > 0 ? `${activeAutos} ${copy("active", "active")}` : copy("off", "Off")}
                  </span>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="db-settings-row" onClick={() => push("customize")}>
                  <PanelRight size={15} />
                  <span>{copy("customizePage", "Customize page")}</span>
                  <ChevronRight size={14} className="ml-auto" />
                </button>

                <hr className="db-sep" />

                <label className="px-2">
                  {copy("loadLimit", "Load limit")}
                  <MenuSelect
                    name={copy("loadLimit", "Load limit")}
                    value={view.loadLimit == null ? "" : String(view.loadLimit)}
                    options={[
                      { value: "10", label: "10" },
                      { value: "25", label: "25" },
                      { value: "50", label: "50" },
                      { value: "100", label: "100" },
                      { value: "", label: copy("all", "All") },
                    ]}
                    change={(v) => setView({ loadLimit: v ? (Number(v) as 10 | 25 | 50 | 100) : null })}
                  />
                </label>
                <div className="db-line justify-between px-2 py-1">
                  <span className="db-muted text-[13px]">{copy("wrapAllColumns", "Wrap all columns")}</span>
                  <Switch size="sm" checked={!!view.wrap} onCheckedChange={(wrap) => setView({ wrap })} />
                </div>
              </>
            )}

            {canWrite && onLock && (
              <div className="db-line justify-between px-2 py-1">
                <span className="db-line db-muted gap-2 text-[13px]">
                  {db.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  {dt("lock")}
                </span>
                <Switch size="sm" checked={!!db.locked} onCheckedChange={() => onLock()} />
              </div>
            )}

            <hr className="db-sep" />

            {embedded && turnIntoPage && !readonly && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  turnIntoPage();
                }}
              >
                <Maximize2 size={15} />
                {copy("turnIntoFullPage", "Turn into full page")}
              </button>
            )}
            {!embedded && turnIntoInline && !readonly && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  turnIntoInline();
                }}
              >
                <Minimize2 size={15} />
                {copy("turnIntoInline", "Turn into inline")}
              </button>
            )}
            {!readonly && onImportCsv && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportCsv();
                }}
              >
                <FileSpreadsheet size={15} />
                {dt("import")}
              </button>
            )}
            {!readonly && onImportJson && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportJson();
                }}
              >
                <FileJson size={15} />
                {copy("importJson", "Import JSON")}
              </button>
            )}
            {!embedded && onImportNotion && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  close();
                  onImportNotion();
                }}
              >
                <FileArchive size={15} />
                {t("notes.notion.import")}
              </button>
            )}
            {(onExportCsvView || onExportCsvAll || onExportJson || onExportMarkdown) && (
              <button type="button" className="db-action justify-between" onClick={() => push("export")}>
                <Download size={15} />
                <span className="db-grow truncate">{copy("exportMenu", "Export")}</span>
                <ChevronRight size={14} />
              </button>
            )}
            <button type="button" className="db-action justify-between" onClick={() => push("archived")}>
              <Archive size={15} />
              <span className="db-grow truncate">{dt("archived")}</span>
              <span className="db-muted text-[12px]">{archivedRows.length}</span>
              <ChevronRight size={14} />
            </button>
            {!readonly && onDuplicateView && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onDuplicateView();
                  close();
                }}
              >
                <Copy size={15} />
                {copy("duplicateView", "Duplicate view")}
              </button>
            )}
            {!readonly && onDeleteView && (
              <button
                type="button"
                className="db-action db-danger"
                disabled={db.views.length <= 1}
                onClick={() => {
                  onDeleteView();
                  close();
                }}
              >
                <Trash2 size={15} />
                {dt("deleteView")}
              </button>
            )}
          </div>
        )}

        {route === "layout" && (
          <div className="flex flex-col gap-2">
            <LayoutPickerGrid active={view.layout} embedded={embedded} onPick={handleLayoutPick} />
            <hr className="db-sep" />
            <LayoutOptions onOpenRoute={push} />
          </div>
        )}

        {route === "properties" && <Properties onPick={close} />}

        {route === "filter" && (
          <Rules group={groupFilter(view.filter)} change={(g) => setView({ filter: g.rules.length ? g : undefined })} />
        )}

        {route === "sort" && <Sorts />}

        {route === "group" && <Grouping />}

        {route === "subgroup" && <Grouping sub />}

        {route === "colors" && <ConditionalColorsPanel />}

        {route === "subitems" && <SubitemsPanel />}

        {route === "dependencies" && <DependenciesPanel />}

        {route === "automations" && <AutomationsPanel />}

        {route === "customize" && <CustomizeLayoutPanel embedded />}

        {route === "export" && (
          <div className="flex flex-col gap-1">
            {onExportCsvView && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportCsvView();
                  close();
                }}
              >
                <FileSpreadsheet size={15} />
                {copy("exportCsvView", "Export CSV (current view)")}
              </button>
            )}
            {onExportCsvAll && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportCsvAll();
                  close();
                }}
              >
                <FileSpreadsheet size={15} />
                {copy("exportCsvAll", "Export CSV (all rows)")}
              </button>
            )}
            {onExportJson && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportJson();
                  close();
                }}
              >
                <FileJson size={15} />
                {dt("exportJson")}
              </button>
            )}
            {onExportMarkdown && (
              <button
                type="button"
                className="db-action"
                onClick={() => {
                  onExportMarkdown();
                  close();
                }}
              >
                <FileText size={15} />
                {copy("exportMarkdown", "Export Markdown")}
              </button>
            )}
          </div>
        )}

        {route === "archived" && (
          <div className="flex flex-col gap-1">
            {archivedRows.length === 0 ? (
              <span className="db-muted px-2 py-2 text-[12.5px]">{copy("noArchivedRows", "No archived rows")}</span>
            ) : (
              archivedRows.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className="db-action"
                  onClick={() => {
                    close();
                    openRow(r.id);
                  }}
                >
                  <RotateCcw size={14} />
                  <span className="truncate">{label(r, title)}</span>
                </button>
              ))
            )}
          </div>
        )}
      </ToolPopover>
    </Popover>
  );
}
