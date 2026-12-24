import type { ReactNode } from "react";
import { Eye, EyeOff, Plus, Trash2, X } from "lucide-react";
import type { Aggregation, ChartConfig, ChartReferenceLine, DatabaseProperty } from "../../../../../src/core/database.ts";
import { dt, MenuSelect, PropertyChoice, type SelectOption } from "../shared";
import { NumberInput } from "../number-input";
import { CHART_TYPES, HEIGHT_OPTIONS, NUMERIC_AGGS, ORU_PALETTE, Y_AGGREGATIONS, isNumericCandidate, kbColor } from "./format";
import type { ChartModel } from "./use-chart-model";

export function chartConfigDrawer(
  m: ChartModel,
  yPropCandidates: DatabaseProperty[],
  hiddenSet: Set<string>,
  toggleBucketHidden: (key: string) => void,
): ReactNode {
  const {
    readonly, setDrawerOpen, axisProps, config, patchChart, isStacked, colorTheme, effectiveLegend, refDefaultValue,
    db, allBucketsForToggle,
  } = m;
  const yAggOptions: SelectOption[] = Y_AGGREGATIONS.map((op) => ({ value: op, label: dt(op) }));

  const colorThemeOptions: SelectOption[] = [
    { value: "auto", label: dt("auto") },
    { value: "colorful", label: dt("colorful") },
    { value: "monochrome", label: dt("monochrome") },
    ...ORU_PALETTE.map((c) => ({ value: c, label: "● " + dt(c), style: { color: kbColor(c) } })),
  ];

  const sortOptions: SelectOption[] = [
    { value: "manual", label: dt("manual") },
    { value: "x_asc", label: dt("xAsc") },
    { value: "x_desc", label: dt("xDesc") },
    { value: "y_asc", label: dt("yAsc") },
    { value: "y_desc", label: dt("yDesc") },
  ];

  const gridOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "horizontal", label: dt("horizontal") },
    { value: "vertical", label: dt("vertical") },
    { value: "both", label: dt("both") },
  ];

  const axisLabelOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "x_axis", label: dt("xAxis") },
    { value: "y_axis", label: dt("yAxis") },
    { value: "both", label: dt("both") },
  ];

  const legendOptions: SelectOption[] = [
    { value: "off", label: dt("off") },
    { value: "bottom", label: dt("bottom") },
    { value: "side", label: dt("side") },
  ];

  const groupStyleOptions: SelectOption[] = [
    { value: "stacked", label: dt("stacked") },
    { value: "percent", label: dt("percentStacked") },
    { value: "side_by_side", label: dt("sideBySide") },
  ];

  const donutLabelOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "value", label: dt("value") },
    { value: "name", label: dt("name") },
    { value: "name_and_value", label: dt("nameAndValue") },
  ];

  const refColorOptions: SelectOption[] = [
    { value: "", label: dt("default") },
    ...ORU_PALETTE.map((c) => ({ value: c, label: "● " + dt(c), style: { color: kbColor(c) } })),
  ];

  return (
    <aside
      className="db-chart-drawer"
      aria-label={dt("editChart")}
    >
        <div className="db-line" style={{ justifyContent: "space-between" }}>
          <strong style={{ fontSize: 13.5, fontWeight: 600 }}>{dt("editChart")}</strong>
          <button type="button" title={dt("close")} aria-label={dt("close")} onClick={() => setDrawerOpen(false)}>
            <X size={15} />
          </button>
        </div>

        {/* 5-tile Chart Type Selector */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 4 }}>
          {CHART_TYPES.map(({ type, key, Icon }) => {
            const active = config.type === type;
            return (
              <button
                key={type}
                type="button"
                disabled={readonly}
                aria-pressed={active}
                title={dt(key)}
                style={{
                  flexDirection: "column",
                  gap: 3,
                  padding: "7px 2px",
                  fontSize: 10.5,
                  borderRadius: 8,
                  border: `1px solid ${active ? "var(--primary)" : "var(--et-tile-border)"}`,
                }}
                onClick={() => patchChart({ type })}
              >
                <Icon size={15} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", textTransform: "capitalize" }}>
                  {dt(key).replace(/^Chart\s+/i, "")}
                </span>
              </button>
            );
          })}
        </div>

        <hr className="db-sep" />

        {/* Data section */}
        <div className="db-label">{dt("data")}</div>

        {config.type !== "number" && (
          <label>
            <span>{dt("xAxis")}</span>
            <PropertyChoice
              name={dt("xAxis")}
              value={config.xPropertyId}
              options={axisProps}
              change={(xPropertyId) => patchChart({ xPropertyId, hiddenGroups: [] })}
            />
          </label>
        )}

        <label>
          <span>{dt("yAxis")}</span>
          <MenuSelect
            name={dt("yAxis")}
            value={config.yAggregation}
            options={yAggOptions}
            change={(next) => {
              const yAggregation = next as Aggregation;
              const needsProp = yAggregation !== "count_all" && yAggregation !== "none";
              const nextYProp =
                needsProp && !config.yPropertyId
                  ? (NUMERIC_AGGS.has(yAggregation) ? db.properties.find(isNumericCandidate) : axisProps[0])?.id
                  : config.yPropertyId;
              patchChart({ yAggregation, ...(needsProp ? { yPropertyId: nextYProp } : { yPropertyId: undefined }) });
            }}
          />
        </label>

        {config.yAggregation !== "count_all" && config.yAggregation !== "none" && (
          <label>
            <span>{dt("property")}</span>
            <PropertyChoice
              name={dt("property")}
              value={config.yPropertyId}
              options={yPropCandidates}
              change={(yPropertyId) => patchChart({ yPropertyId })}
            />
          </label>
        )}

        {config.type !== "donut" && config.type !== "number" && (
          <label>
            <span>{dt("groupBy")}</span>
            <PropertyChoice
              name={dt("groupBy")}
              value={config.stackPropertyId}
              options={axisProps.filter((p) => p.id !== config.xPropertyId)}
              nullable
              change={(stackPropertyId) => patchChart({ stackPropertyId: stackPropertyId || undefined })}
            />
          </label>
        )}

        {config.type !== "number" && (
          <>
            <label>
              <span>{dt("sort")}</span>
              <MenuSelect
                name={dt("sort")}
                value={config.sort ?? "manual"}
                options={sortOptions}
                change={(sort) => patchChart({ sort: sort as ChartConfig["sort"] })}
              />
            </label>

            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={!!config.hideEmptyGroups}
                onChange={(e) => patchChart({ hideEmptyGroups: e.target.checked })}
              />
              <span>{dt("omitZeroValues")}</span>
            </label>

            {allBucketsForToggle.length > 0 && (
              <details>
                <summary style={{ fontSize: 12.5, padding: "2px 4px" }}>
                  {dt("visibleGroups")} ({allBucketsForToggle.length - hiddenSet.size}/{allBucketsForToggle.length})
                </summary>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 140, overflowY: "auto", paddingTop: 4 }}>
                  {allBucketsForToggle.map((b) => {
                    const isHidden = hiddenSet.has(b.key);
                    return (
                      <button
                        key={b.key}
                        type="button"
                        disabled={readonly}
                        className="db-action"
                        style={{ minHeight: 28, padding: "2px 6px", fontSize: 12.5, opacity: isHidden ? 0.55 : 1 }}
                        onClick={() => toggleBucketHidden(b.key)}
                      >
                        {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.label}</span>
                        <span className="db-muted" style={{ fontVariantNumeric: "tabular-nums" }}>{b.rowIds.length}</span>
                      </button>
                    );
                  })}
                </div>
              </details>
            )}
          </>
        )}

        <hr className="db-sep" />
        <div className="db-label">{dt("style")}</div>

        {config.type !== "number" && (
          <>
            <label>
              <span>{dt("color")}</span>
              <MenuSelect
                name={dt("color")}
                value={colorTheme}
                options={colorThemeOptions}
                change={(colorTheme) => patchChart({ colorTheme })}
              />
            </label>

            {!isStacked && (config.type === "column" || config.type === "bar") && (
              <label>
                <input
                  type="checkbox"
                  disabled={readonly}
                  checked={!!config.colorByValue}
                  onChange={(e) => patchChart({ colorByValue: e.target.checked })}
                />
                <span>{dt("colorByValue")}</span>
              </label>
            )}

            <div className="db-line" style={{ justifyContent: "space-between" }}>
              <span className="db-muted" style={{ fontSize: 13 }}>{dt("height")}</span>
              <div className="db-line" style={{ gap: 2 }}>
                {HEIGHT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={readonly}
                    aria-pressed={(config.height ?? "medium") === opt.value}
                    style={{ minWidth: 30, padding: "2px 6px", fontSize: 12 }}
                    onClick={() => patchChart({ height: opt.value })}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {(config.type === "column" || config.type === "bar" || config.type === "line") && (
          <>
            <label>
              <span>{dt("gridLines")}</span>
              <MenuSelect
                name={dt("gridLines")}
                value={config.gridLines ?? "horizontal"}
                options={gridOptions}
                change={(gridLines) => patchChart({ gridLines: gridLines as ChartConfig["gridLines"] })}
              />
            </label>
            <label>
              <span>{dt("axisLabels")}</span>
              <MenuSelect
                name={dt("axisLabels")}
                value={config.axisLabels ?? "both"}
                options={axisLabelOptions}
                change={(axisLabels) => patchChart({ axisLabels: axisLabels as ChartConfig["axisLabels"] })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={!!config.showDataLabels}
                onChange={(e) => patchChart({ showDataLabels: e.target.checked })}
              />
              <span>{dt("showDataLabels")}</span>
            </label>
          </>
        )}

        {config.type !== "number" && (
          <label>
            <span>{dt("legend")}</span>
            <MenuSelect
              name={dt("legend")}
              value={effectiveLegend}
              options={legendOptions}
              change={(legendPosition) => patchChart({ legendPosition: legendPosition as ChartConfig["legendPosition"] })}
            />
          </label>
        )}

        {(config.type === "column" || config.type === "bar") && isStacked && (
          <label>
            <span>{dt("barStyle")}</span>
            <MenuSelect
              name={dt("barStyle")}
              value={config.groupStyle ?? "stacked"}
              options={groupStyleOptions}
              change={(groupStyle) => patchChart({ groupStyle: groupStyle as ChartConfig["groupStyle"] })}
            />
          </label>
        )}

        {config.type === "line" && (
          <>
            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={!!config.smoothLine}
                onChange={(e) => patchChart({ smoothLine: e.target.checked })}
              />
              <span>{dt("smoothLine")}</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={!!config.cumulative}
                onChange={(e) => patchChart({ cumulative: e.target.checked })}
              />
              <span>{dt("cumulative")}</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={!!config.fillArea}
                onChange={(e) => patchChart({ fillArea: e.target.checked })}
              />
              <span>{dt("fillArea")}</span>
            </label>
          </>
        )}

        {config.type === "donut" && (
          <>
            <label>
              <input
                type="checkbox"
                disabled={readonly}
                checked={config.showCenterValue !== false}
                onChange={(e) => patchChart({ showCenterValue: e.target.checked })}
              />
              <span>{dt("showCenterValue")}</span>
            </label>
            <label>
              <span>{dt("sliceLabels")}</span>
              <MenuSelect
                name={dt("sliceLabels")}
                value={config.donutLabels ?? "none"}
                options={donutLabelOptions}
                change={(donutLabels) => patchChart({ donutLabels: donutLabels as ChartConfig["donutLabels"] })}
              />
            </label>
          </>
        )}

        <label>
          <span>{dt("caption")}</span>
          <input
            type="text"
            disabled={readonly}
            placeholder={dt("caption")}
            value={config.caption ?? ""}
            onChange={(e) => patchChart({ caption: e.target.value })}
          />
        </label>

        {(config.type === "column" || config.type === "bar" || config.type === "line") && (
          <>
            <div className="db-line" style={{ gap: 6 }}>
              <NumberInput
                disabled={readonly}
                aria-label={dt("yMin")}
                placeholder={dt("min")}
                value={config.yMin}
                style={{ flex: 1 }}
                commit={(yMin) => patchChart({ yMin })}
              />
              <NumberInput
                disabled={readonly}
                aria-label={dt("yMax")}
                placeholder={dt("max")}
                value={config.yMax}
                style={{ flex: 1 }}
                commit={(yMax) => patchChart({ yMax })}
              />
            </div>

            {/* Reference Lines Editor */}
            <hr className="db-sep" />
            <div className="db-line" style={{ justifyContent: "space-between" }}>
              <span className="db-label">{dt("referenceLines")}</span>
              {!readonly && (
                <button
                  type="button"
                  className="db-chart-flatten-btn"
                  style={{ fontSize: 12 }}
                  onClick={() =>
                    patchChart({
                      referenceLines: [
                        ...(config.referenceLines ?? []),
                        { value: refDefaultValue, label: dt("target"), dashStyle: "dash", color: "teal" },
                      ],
                    })
                  }
                >
                  <Plus size={13} />
                  {dt("add")}
                </button>
              )}
            </div>

            {(config.referenceLines ?? []).map((ref, idx) => {
              const updateRef = (patch: Partial<ChartReferenceLine>) => {
                const next = (config.referenceLines ?? []).map((item, i) => (i === idx ? { ...item, ...patch } : item));
                patchChart({ referenceLines: next });
              };
              return (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: 8,
                    borderRadius: 8,
                    border: "1px solid var(--et-hairline)",
                    background: "var(--et-tile-bg)",
                  }}
                >
                  <div className="db-line" style={{ gap: 4 }}>
                    <NumberInput
                      disabled={readonly}
                      aria-label={dt("value")}
                      value={ref.value}
                      style={{ width: 76 }}
                      commit={(value) => value !== undefined && updateRef({ value })}
                    />
                    <input
                      type="text"
                      disabled={readonly}
                      aria-label={dt("label")}
                      placeholder={dt("label")}
                      value={ref.label ?? ""}
                      className="db-grow"
                      onChange={(e) => updateRef({ label: e.target.value })}
                    />
                    {!readonly && (
                      <button
                        type="button"
                        title={dt("remove")}
                        aria-label={dt("remove")}
                        onClick={() =>
                          patchChart({
                            referenceLines: (config.referenceLines ?? []).filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <div className="db-line" style={{ gap: 6 }}>
                    <MenuSelect
                      name={dt("color")}
                      value={ref.color ?? ""}
                      options={refColorOptions}
                      style={{ flex: 1 }}
                      change={(color) => updateRef({ color: color || undefined })}
                    />
                    <button
                      type="button"
                      disabled={readonly}
                      aria-pressed={ref.dashStyle !== "dash"}
                      style={{ minHeight: 28, fontSize: 11.5 }}
                      onClick={() => updateRef({ dashStyle: ref.dashStyle === "dash" ? "solid" : "dash" })}
                    >
                      {ref.dashStyle === "dash" ? dt("dashed") : dt("solid")}
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}
    </aside>
  );
}
