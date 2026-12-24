import { ChevronRight } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { LAYOUTS, TIMELINE_ZOOMS, type DatabaseLayout, type PropertyType } from "../../../../../src/core/database.ts";
import { Choice, dt, layouts, MenuSelect, PropertyChoice, useDb, type DatabaseView } from "../shared";
import { copy, dated } from "./filter-model";

export const boardTypes: PropertyType[] = [
  "select",
  "status",
  "multi_select",
  "checkbox",
  "relation",
  "person",
  "verification",
  "created_by",
  "last_edited_by",
];

export function LayoutPickerGrid({
  active,
  embedded = false,
  onPick,
}: {
  active?: DatabaseLayout;
  embedded?: boolean;
  onPick: (layout: DatabaseLayout) => void;
}) {
  return (
    <div className="db-layout-grid">
      {LAYOUTS.map((layout) => {
        const Icon = layouts[layout];
        const disabled = embedded && layout === "form";
        const tip = disabled
          ? copy("formUnavailableLinked", "Form views are only available on the source database")
          : dt(layout);
        return (
          <button
            key={layout}
            type="button"
            disabled={disabled}
            title={tip}
            aria-pressed={active === layout}
            data-active={active === layout || undefined}
            className="db-layout-tile"
            onClick={() => onPick(layout)}
          >
            <Icon size={17} />
            <span className="truncate max-w-full">{dt(layout)}</span>
          </button>
        );
      })}
    </div>
  );
}

function OpenPagesInControl() {
  const { view, peekMode, setPeekMode } = useDb();
  return (
    <label>
      {copy("openPagesIn", "Open pages in")}
      <MenuSelect
        name={copy("openPagesIn", "Open pages in")}
        value={view.openPagesIn ?? peekMode}
        options={[
          { value: "side", label: dt("side") },
          { value: "center", label: dt("center") },
          { value: "full", label: dt("full") },
        ]}
        change={(m) => setPeekMode(m as "side" | "center" | "full")}
      />
    </label>
  );
}

export function LayoutOptions({ onOpenRoute }: { onOpenRoute?: (r: SettingsRoute) => void } = {}) {
  const { view, setView, db } = useDb();
  const dateProps = db.properties.filter(dated);
  const start = view.dateId ?? dateProps[0]?.id;

  if (view.layout === "table") {
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showVerticalLines", "Show vertical lines")}</span>
          <Switch
            size="sm"
            checked={view.showVerticalLines !== false}
            onCheckedChange={(showVerticalLines) => setView({ showVerticalLines })}
          />
        </div>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("wrapAllColumns", "Wrap all columns")}</span>
          <Switch size="sm" checked={!!view.wrap} onCheckedChange={(wrap) => setView({ wrap })} />
        </div>
        <label>
          {copy("freezeUpToColumn", "Freeze up to column")}
          <MenuSelect
            name={copy("freezeUpToColumn", "Freeze up to column")}
            value={String(view.frozenColumns ?? 1)}
            options={[
              { value: "0", label: dt("none") },
              { value: "1", label: "1" },
              { value: "2", label: "2" },
              { value: "3", label: "3" },
            ]}
            change={(v) => setView({ frozenColumns: Number(v) })}
          />
        </label>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "board" || view.layout === "gallery") {
    const groupProp = db.properties.find((p) => p.id === view.group?.propertyId);
    const subProp = db.properties.find((p) => p.id === view.subgroup?.propertyId);
    return (
      <>
        {view.layout === "board" && onOpenRoute && (
          <>
            <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("group")}>
              <span>{copy("groupBy", "Group by")}</span>
              <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
                {groupProp?.name ?? dt("none")}
                <ChevronRight size={14} />
              </span>
            </button>
            <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("subgroup")}>
              <span>{copy("subgroup", "Sub-group")}</span>
              <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
                {subProp?.name ?? dt("none")}
                <ChevronRight size={14} />
              </span>
            </button>
          </>
        )}
        {view.layout === "board" && (
          <div className="db-line justify-between py-1">
            <span className="db-muted text-[13px]">{copy("colorColumns", "Color columns")}</span>
            <Switch size="sm" checked={!!view.colorColumns} onCheckedChange={(colorColumns) => setView({ colorColumns })} />
          </div>
        )}
        <label>
          {dt("preview")}
          <Choice
            name={dt("preview")}
            value={view.preview ?? "none"}
            options={["none", "cover", "content", "files"] as const}
            change={(preview) => setView({ preview })}
          />
        </label>
        <label>
          {dt("size")}
          <Choice
            name={dt("size")}
            value={view.size ?? "medium"}
            options={["small", "medium", "large"] as const}
            change={(size) => setView({ size })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("fitImage", "Fit image")}</span>
          <Switch
            size="sm"
            checked={view.fit === "contain"}
            onCheckedChange={(fit) => setView({ fit: fit ? "contain" : "cover" })}
          />
        </div>
        <label>
          {copy("cardLayout", "Card layout")}
          <MenuSelect
            name={copy("cardLayout", "Card layout")}
            value={view.cardLayout ?? "list"}
            options={[
              { value: "list", label: dt("list") },
              { value: "compact", label: copy("compact", "Compact") },
            ]}
            change={(cardLayout) => setView({ cardLayout: cardLayout as "list" | "compact" })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showPropertyNames", "Show property names")}</span>
          <Switch
            size="sm"
            checked={!!view.showPropertyNames}
            onCheckedChange={(showPropertyNames) => setView({ showPropertyNames })}
          />
        </div>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "list") {
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showPropertyNames", "Show property names")}</span>
          <Switch
            size="sm"
            checked={view.showPropertyNames !== false}
            onCheckedChange={(showPropertyNames) => setView({ showPropertyNames })}
          />
        </div>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "calendar") {
    return (
      <>
        <label>
          {copy("showCalendarBy", "Show calendar by")}
          <PropertyChoice
            name={copy("showCalendarBy", "Show calendar by")}
            value={start}
            options={dateProps}
            change={(dateId) => setView({ dateId })}
          />
        </label>
        <label>
          {copy("showAs", "Show as")}
          <MenuSelect
            name={copy("showAs", "Show as")}
            value={view.calendar ?? "month"}
            options={[
              { value: "month", label: dt("month") },
              { value: "week", label: dt("week") },
            ]}
            change={(calendar) => setView({ calendar: calendar as "month" | "week" })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showWeekends", "Show weekends")}</span>
          <Switch
            size="sm"
            checked={view.showWeekends !== false}
            onCheckedChange={(showWeekends) => setView({ showWeekends })}
          />
        </div>
        <label>
          {copy("startWeekOn", "Start week on")}
          <MenuSelect
            name={copy("startWeekOn", "Start week on")}
            value={String(view.startDayOfWeek ?? 1)}
            options={[
              { value: "0", label: copy("sunday", "Sunday") },
              { value: "1", label: copy("monday", "Monday") },
            ]}
            change={(v) => setView({ startDayOfWeek: Number(v) === 0 ? 0 : 1 })}
          />
        </label>
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "timeline") {
    return (
      <>
        <label>
          {copy("timelineBy", "Timeline by")}
          <PropertyChoice
            name={copy("timelineBy", "Timeline by")}
            value={start}
            options={dateProps}
            change={(dateId) => setView({ dateId, endDateId: dateId === view.endDateId ? undefined : view.endDateId })}
          />
        </label>
        <label>
          {dt("end")}
          <PropertyChoice
            nullable
            name={dt("end")}
            value={view.endDateId}
            options={dateProps.filter((x) => x.id !== start)}
            change={(endDateId) => setView({ endDateId: endDateId || undefined })}
          />
        </label>
        <label>
          {copy("zoom", "Zoom")}
          <MenuSelect
            name={copy("zoom", "Zoom")}
            value={view.zoom ?? "week"}
            options={TIMELINE_ZOOMS.map((z) => ({
              value: z,
              label: z === "bi_week" ? copy("biWeek", "Bi-week") : z === "5_years" ? copy("fiveYears", "5 years") : dt(z),
            }))}
            change={(zoom) => setView({ zoom: zoom as DatabaseView["zoom"] })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{dt("rail")}</span>
          <Switch size="sm" checked={view.rail !== false} onCheckedChange={(rail) => setView({ rail })} />
        </div>
        {onOpenRoute && (
          <button type="button" className="db-action justify-between" onClick={() => onOpenRoute("dependencies")}>
            <span>{copy("dependencies", "Dependencies")}</span>
            <span className="db-muted ml-auto flex items-center gap-1 text-[12.5px]">
              {db.dependencies?.enabled ? copy("on", "On") : copy("off", "Off")}
              <ChevronRight size={14} />
            </span>
          </button>
        )}
        <OpenPagesInControl />
      </>
    );
  }

  if (view.layout === "chart") {
    const chart = view.chart ?? { type: "column" as const, yAggregation: "count_all" as const };
    const patchChart = (patch: Partial<NonNullable<DatabaseView["chart"]>>) => setView({ chart: { ...chart, ...patch } });
    return (
      <>
        <label>
          {copy("chartType", "Chart type")}
          <MenuSelect
            name={copy("chartType", "Chart type")}
            value={chart.type}
            options={[
              { value: "column", label: copy("column", "Column") },
              { value: "bar", label: dt("bar") },
              { value: "line", label: copy("line", "Line") },
              { value: "donut", label: copy("donut", "Donut") },
              { value: "number", label: dt("number") },
            ]}
            change={(type) => patchChart({ type: type as NonNullable<DatabaseView["chart"]>["type"] })}
          />
        </label>
        <label>
          {copy("height", "Height")}
          <MenuSelect
            name={copy("height", "Height")}
            value={chart.height ?? "medium"}
            options={[
              { value: "small", label: dt("small") },
              { value: "medium", label: dt("medium") },
              { value: "large", label: dt("large") },
              { value: "extra_large", label: copy("extraLarge", "Extra large") },
            ]}
            change={(height) => patchChart({ height: height as NonNullable<DatabaseView["chart"]>["height"] })}
          />
        </label>
        <label>
          {copy("legend", "Legend")}
          <MenuSelect
            name={copy("legend", "Legend")}
            value={chart.legendPosition ?? "bottom"}
            options={[
              { value: "off", label: copy("off", "Off") },
              { value: "bottom", label: copy("bottom", "Bottom") },
              { value: "side", label: copy("sideLabel", "Side") },
            ]}
            change={(legendPosition) => patchChart({ legendPosition: legendPosition as NonNullable<DatabaseView["chart"]>["legendPosition"] })}
          />
        </label>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("showDataLabels", "Show data labels")}</span>
          <Switch size="sm" checked={!!chart.showDataLabels} onCheckedChange={(showDataLabels) => patchChart({ showDataLabels })} />
        </div>
      </>
    );
  }

  if (view.layout === "form") {
    const form = view.form ?? { questions: [] };
    const patchForm = (patch: Partial<NonNullable<DatabaseView["form"]>>) => setView({ form: { ...form, ...patch } });
    return (
      <>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("acceptResponses", "Accept responses")}</span>
          <Switch size="sm" checked={!form.closed} onCheckedChange={(open) => patchForm({ closed: !open })} />
        </div>
        <div className="db-line justify-between py-1">
          <span className="db-muted text-[13px]">{copy("anonymousResponses", "Anonymous responses")}</span>
          <Switch size="sm" checked={!!form.anonymous} onCheckedChange={(anonymous) => patchForm({ anonymous })} />
        </div>
      </>
    );
  }

  // Feed
  const feed = view.feed ?? {};
  const patchFeed = (patch: Partial<NonNullable<DatabaseView["feed"]>>) => setView({ feed: { ...feed, ...patch } });
  return (
    <>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showCover", "Show cover")}</span>
        <Switch size="sm" checked={feed.showCover !== false} onCheckedChange={(showCover) => patchFeed({ showCover })} />
      </div>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showComposer", "Show composer")}</span>
        <Switch size="sm" checked={feed.showComposer !== false} onCheckedChange={(showComposer) => patchFeed({ showComposer })} />
      </div>
      <div className="db-line justify-between py-1">
        <span className="db-muted text-[13px]">{copy("showAuthor", "Show author")}</span>
        <Switch size="sm" checked={feed.showAuthor !== false} onCheckedChange={(showAuthor) => patchFeed({ showAuthor })} />
      </div>
      <label>
        {copy("excerptLines", "Excerpt lines")}
        <MenuSelect
          name={copy("excerptLines", "Excerpt lines")}
          value={String(feed.excerptLines ?? 3)}
          options={[
            { value: "0", label: copy("hidden", "Hidden") },
            { value: "2", label: "2" },
            { value: "3", label: "3" },
            { value: "5", label: "5" },
            { value: "8", label: "8" },
          ]}
          change={(v) => patchFeed({ excerptLines: Number(v) })}
        />
      </label>
      <OpenPagesInControl />
    </>
  );
}

export type SettingsRoute =
  | "root"
  | "layout"
  | "properties"
  | "filter"
  | "sort"
  | "group"
  | "subgroup"
  | "colors"
  | "subitems"
  | "dependencies"
  | "automations"
  | "customize"
  | "export"
  | "archived";
