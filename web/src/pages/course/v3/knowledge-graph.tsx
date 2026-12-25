// Calm, frameless Interactive Mastery Map for Etude Courses v3.
// Pure deterministic Kahn-layered topological layout with SVG Bezier connectors on desktop
// and a clean vertical unit-grouped DAG rail on narrow/phone viewports (<= 640px).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Maximize2 } from "lucide-react";
import { computeSkillStates, getFireEncompassedEdges } from "./fire-engine.ts";
import type {
  ComputedSkillState,
  ComputedSkillVisualStatus,
  CourseFsrsStatus,
  CourseSkillNode,
  CourseUnitLike,
  CourseV3ProgressState,
} from "./v3-types.ts";
import "./knowledge-graph.css";

export interface KnowledgeGraphProps {
  skills: readonly CourseSkillNode[];
  units?: readonly CourseUnitLike[];
  progress?: CourseV3ProgressState | null;
  fsrsStatus?: CourseFsrsStatus | null;
  refreshThreshold?: number;
  activeSkillId?: string | null;
  onOpenLesson(lessonId: string, skillId: string): void;
  onSelectSkill?(skillId: string): void;
  className?: string;
}

export interface PositionedGraphNode {
  skill: CourseSkillNode;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PositionedGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  path: string;
}

export interface KnowledgeGraphLayout {
  nodes: PositionedGraphNode[];
  edges: PositionedGraphEdge[];
  width: number;
  height: number;
}

const NODE_W = 224;
const NODE_H = 80;
const COL_GAP = 64;
const ROW_GAP = 16;
const PAD = 18;

export const SKILL_STATUS_META: Record<ComputedSkillVisualStatus, { glyph: string; label: string }> = {
  mastered: { glyph: "✓", label: "Mastered" },
  "in-progress": { glyph: "◐", label: "In progress" },
  "fsrs-due": { glyph: "◔", label: "Refresh due" },
  available: { glyph: "○", label: "Available" },
  "prereq-recommended": { glyph: "◌", label: "Prerequisite recommended" },
  "placed-out": { glyph: "◇", label: "Placed out" },
};

const LEGEND_ORDER: readonly ComputedSkillVisualStatus[] = [
  "mastered",
  "in-progress",
  "fsrs-due",
  "available",
  "prereq-recommended",
  "placed-out",
];

/** Pure deterministic Kahn topological layout honoring optional `skill.layout = { col, row }`. */
export function computeKnowledgeGraphLayout(
  skills: readonly CourseSkillNode[],
  units?: readonly CourseUnitLike[],
): KnowledgeGraphLayout {
  if (skills.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };

  const byId = new Map(skills.map((s) => [s.id, s]));
  const unitOrder = new Map<string, number>((units ?? []).map((u, i) => [u.id, i]));
  for (const s of skills) if (!unitOrder.has(s.unitId)) unitOrder.set(s.unitId, unitOrder.size);

  const inDegree = new Map<string, number>(skills.map((s) => [s.id, 0]));
  const outgoing = new Map<string, string[]>(skills.map((s) => [s.id, []]));
  const inGraphPrereqs = new Map<string, string[]>(skills.map((s) => [s.id, []]));

  for (const s of skills) {
    const seen = new Set<string>();
    for (const p of s.prerequisites ?? []) {
      if (p === s.id || !byId.has(p) || seen.has(p)) continue;
      seen.add(p);
      inGraphPrereqs.get(s.id)!.push(p);
      outgoing.get(p)!.push(s.id);
      inDegree.set(s.id, (inDegree.get(s.id) ?? 0) + 1);
    }
  }

  const layer = new Map<string, number>();
  const queue: string[] = [];
  for (const s of skills) {
    if ((inDegree.get(s.id) ?? 0) === 0) {
      layer.set(s.id, 0);
      queue.push(s.id);
    }
  }

  let visited = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    visited++;
    const curLayer = layer.get(id) ?? 0;
    for (const childId of outgoing.get(id) ?? []) {
      layer.set(childId, Math.max(layer.get(childId) ?? 0, curLayer + 1));
      const deg = (inDegree.get(childId) ?? 1) - 1;
      inDegree.set(childId, deg);
      if (deg === 0) queue.push(childId);
    }
  }

  if (visited < skills.length) {
    const maxLayer = Math.max(0, ...layer.values());
    for (const s of skills) if (!layer.has(s.id)) layer.set(s.id, maxLayer + 1);
  }

  const occupied = new Set<string>();
  const colBuckets = new Map<number, CourseSkillNode[]>();
  const coords = new Map<string, { col: number; row: number }>();

  for (const s of skills) {
    if (s.layout && Number.isFinite(s.layout.col) && Number.isFinite(s.layout.row)) {
      const col = Math.max(0, Math.round(s.layout.col));
      let row = Math.max(0, Math.round(s.layout.row));
      while (occupied.has(`${col}:${row}`)) row++;
      occupied.add(`${col}:${row}`);
      coords.set(s.id, { col, row });
    } else {
      const col = layer.get(s.id) ?? 0;
      const bucket = colBuckets.get(col) ?? [];
      bucket.push(s);
      colBuckets.set(col, bucket);
    }
  }

  const skillIdx = new Map(skills.map((s, i) => [s.id, i]));
  for (const [col, bucket] of colBuckets.entries()) {
    bucket.sort(
      (a, b) => (unitOrder.get(a.unitId) ?? 0) - (unitOrder.get(b.unitId) ?? 0) || (skillIdx.get(a.id) ?? 0) - (skillIdx.get(b.id) ?? 0),
    );
    let row = 0;
    for (const s of bucket) {
      while (occupied.has(`${col}:${row}`)) row++;
      occupied.add(`${col}:${row}`);
      coords.set(s.id, { col, row });
      row++;
    }
  }

  let maxCol = 0;
  let maxRow = 0;
  const nodeById = new Map<string, PositionedGraphNode>();
  const nodes: PositionedGraphNode[] = [];

  for (const s of skills) {
    const c = coords.get(s.id) ?? { col: 0, row: 0 };
    maxCol = Math.max(maxCol, c.col);
    maxRow = Math.max(maxRow, c.row);
    const node: PositionedGraphNode = {
      skill: s,
      col: c.col,
      row: c.row,
      x: PAD + c.col * (NODE_W + COL_GAP),
      y: PAD + c.row * (NODE_H + ROW_GAP),
      width: NODE_W,
      height: NODE_H,
    };
    nodeById.set(s.id, node);
    nodes.push(node);
  }

  const edges: PositionedGraphEdge[] = [];
  for (const s of skills) {
    const target = nodeById.get(s.id);
    if (!target) continue;
    for (const prereqId of inGraphPrereqs.get(s.id) ?? []) {
      const source = nodeById.get(prereqId);
      if (!source) continue;
      let path: string;
      if (target.x > source.x) {
        const x1 = source.x + source.width;
        const y1 = source.y + source.height / 2;
        const x2 = target.x - 4;
        const y2 = target.y + target.height / 2;
        const dx = Math.max(24, (x2 - x1) * 0.5);
        path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      } else {
        const x1 = source.x + source.width / 2;
        const y1 = source.y + source.height;
        const x2 = target.x + target.width / 2;
        const y2 = target.y - 4;
        const dy = Math.max(16, Math.abs(y2 - y1) * 0.45);
        path = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
      }
      edges.push({ id: `${prereqId}->${s.id}`, fromId: prereqId, toId: s.id, path });
    }
  }

  return {
    nodes,
    edges,
    width: PAD * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP,
    height: PAD * 2 + (maxRow + 1) * NODE_H + maxRow * ROW_GAP,
  };
}

export function KnowledgeGraph({
  skills,
  units,
  progress,
  fsrsStatus,
  refreshThreshold,
  activeSkillId,
  onOpenLesson,
  onSelectSkill,
  className,
}: KnowledgeGraphProps) {
  const states = useMemo(
    () => computeSkillStates(skills, progress, fsrsStatus, { refreshThreshold }),
    [skills, progress, fsrsStatus, refreshThreshold],
  );
  const layout = useMemo(() => computeKnowledgeGraphLayout(skills, units), [skills, units]);
  const skillById = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const unitMap = useMemo(() => new Map((units ?? []).map((u) => [u.id, u])), [units]);

  const defaultSelectedId = useMemo(() => {
    if (activeSkillId && skillById.has(activeSkillId)) return activeSkillId;
    for (const target of ["fsrs-due", "in-progress", "available"] as const) {
      const match = skills.find((s) => states[s.id]?.status === target);
      if (match) return match.id;
    }
    return skills[0]?.id ?? null;
  }, [activeSkillId, skillById, skills, states]);

  const [selectedId, setSelectedId] = useState<string | null>(defaultSelectedId);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const userZoomedRef = useRef(false);

  // Frame the first two units (or full layout if smaller) cleanly without slicing nodes mid-word.
  const framingWidth = useMemo(() => {
    if (layout.nodes.length === 0) return layout.width;
    const firstUnitIds: string[] = [];
    for (const u of units ?? []) {
      if (firstUnitIds.length < 2) firstUnitIds.push(u.id);
    }
    if (firstUnitIds.length === 0) {
      for (const n of layout.nodes) {
        if (!firstUnitIds.includes(n.skill.unitId) && firstUnitIds.length < 2) {
          firstUnitIds.push(n.skill.unitId);
        }
      }
    }
    const unitSet = new Set(firstUnitIds);
    let maxRight = 0;
    for (const n of layout.nodes) {
      if (unitSet.has(n.skill.unitId)) {
        maxRight = Math.max(maxRight, n.x + n.width);
      }
    }
    return maxRight > 0 ? Math.min(layout.width, maxRight + PAD) : layout.width;
  }, [layout.nodes, layout.width, units]);

  const computeSmartFitZoom = useCallback(
    (viewportWidth: number): number => {
      if (!viewportWidth || framingWidth <= 0) return 0.82;
      const raw = viewportWidth / framingWidth;
      const clamped = Math.max(0.65, Math.min(1, Math.floor(raw * 100) / 100));
      return clamped;
    },
    [framingWidth],
  );

  const [zoom, setZoom] = useState(() => (framingWidth > 960 ? 0.82 : 1));

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const syncFit = () => {
      if (userZoomedRef.current) return;
      const w = el.clientWidth;
      if (w > 0) setZoom(computeSmartFitZoom(w));
    };
    syncFit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [computeSmartFitZoom]);

  const handleFit = () => {
    userZoomedRef.current = false;
    const el = viewportRef.current;
    const nextZoom = el && el.clientWidth > 0 ? computeSmartFitZoom(el.clientWidth) : framingWidth > 960 ? 0.82 : 1;
    setZoom(nextZoom);
    el?.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  };

  const effectiveSelectedId = selectedId && skillById.has(selectedId) ? selectedId : defaultSelectedId;
  const focusId = hoveredId ?? effectiveSelectedId;

  const summary = useMemo(() => {
    let mastered = 0;
    let due = 0;
    for (const s of skills) {
      const st = states[s.id];
      if (st?.status === "mastered" || st?.status === "placed-out") mastered++;
      if (st?.status === "fsrs-due") due++;
    }
    return { mastered, due, total: skills.length };
  }, [skills, states]);

  const unitGroups = useMemo(() => {
    const byUnit = new Map<string, CourseSkillNode[]>();
    for (const s of skills) {
      const list = byUnit.get(s.unitId) ?? [];
      list.push(s);
      byUnit.set(s.unitId, list);
    }
    return [...byUnit.entries()].map(([unitId, list]) => {
      const u = unitMap.get(unitId);
      return { unitId, unitLabel: u ? `Unit ${u.number} · ${u.title}` : unitId, skills: list };
    });
  }, [skills, unitMap]);

  if (skills.length === 0) {
    return <div className={`cv3-kg-empty ${className ?? ""}`}>No skill map is available for this course yet.</div>;
  }

  const selectedSkill = effectiveSelectedId ? skillById.get(effectiveSelectedId) ?? null : null;
  const selectedState: ComputedSkillState | null = selectedSkill ? states[selectedSkill.id] ?? null : null;
  const selectedUnit = selectedSkill ? unitMap.get(selectedSkill.unitId) ?? null : null;
  const selectedPrereqs = (selectedSkill?.prerequisites ?? [])
    .map((id) => skillById.get(id))
    .filter((s): s is CourseSkillNode => Boolean(s));
  const selectedFireTargets = selectedSkill
    ? getFireEncompassedEdges(selectedSkill)
        .map((e) => ({ skill: skillById.get(e.skillId), weight: e.weight }))
        .filter((x): x is { skill: CourseSkillNode; weight: number } => Boolean(x.skill))
    : [];

  const handleSelect = (skillId: string) => {
    setSelectedId(skillId);
    onSelectSkill?.(skillId);
  };

  return (
    <section className={`cv3-kg-root ${className ?? ""}`} aria-label="Course mastery map">
      <header className="cv3-kg-header">
        <div className="cv3-kg-summary">
          <span className="cv3-kg-summary-count">
            {summary.mastered} of {summary.total} skills mastered
          </span>
          {summary.due > 0 && <span className="cv3-kg-summary-due">· {summary.due} due for refresh</span>}
        </div>
        <div className="cv3-kg-legend" aria-label="Skill status legend">
          {LEGEND_ORDER.map((key) => (
            <span key={key} className={`cv3-kg-legend-item is-${key}`}>
              <span className={`cv3-kg-marker is-${key}`} aria-hidden="true">
                {key === "mastered" ? "✓" : key === "placed-out" ? "◇" : null}
              </span>
              <span>{SKILL_STATUS_META[key].label}</span>
            </span>
          ))}
        </div>
      </header>

      <div className="cv3-kg-desktop">
        <div className="cv3-kg-toolbar" aria-label="Map zoom controls">
          <button
            type="button"
            className="cv3-kg-tool-btn"
            aria-label="Zoom out"
            onClick={() => {
              userZoomedRef.current = true;
              setZoom((z) => Math.max(0.55, Math.round((z - 0.1) * 100) / 100));
            }}
          >
            −
          </button>
          <span className="cv3-kg-zoom-label">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="cv3-kg-tool-btn"
            aria-label="Zoom in"
            onClick={() => {
              userZoomedRef.current = true;
              setZoom((z) => Math.min(1.3, Math.round((z + 0.1) * 100) / 100));
            }}
          >
            +
          </button>
          <button type="button" className="cv3-kg-tool-btn cv3-kg-fit-btn" aria-label="Fit map to view" onClick={handleFit}>
            <Maximize2 size={12} aria-hidden="true" />
            <span>Fit</span>
          </button>
        </div>

        <div ref={viewportRef} className="cv3-kg-viewport" data-no-swipe>
          <div className="cv3-kg-stage" style={{ width: `${Math.round(layout.width * zoom)}px`, height: `${Math.round(layout.height * zoom)}px` }}>
            <div className="cv3-kg-canvas" style={{ width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${zoom})` }}>
              <svg className="cv3-kg-svg" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
                <defs>
                  <marker id="cv3-kg-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 1 1.5 L 6.5 4 L 1 6.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
                  </marker>
                </defs>
                {layout.edges.map((edge) => (
                  <path
                    key={edge.id}
                    d={edge.path}
                    className={`cv3-kg-edge ${focusId !== null && (edge.fromId === focusId || edge.toId === focusId) ? "is-active" : ""}`}
                    markerEnd="url(#cv3-kg-arrow)"
                  />
                ))}
              </svg>

              {layout.nodes.map((node) => {
                const st = states[node.skill.id];
                const status: ComputedSkillVisualStatus = st?.status ?? "available";
                const meta = SKILL_STATUS_META[status];
                const isSelected = effectiveSelectedId === node.skill.id;
                const unit = unitMap.get(node.skill.unitId);
                const dueTag = status === "fsrs-due" ? (st && st.dueCount > 0 ? `${st.dueCount} due` : "Due") : null;
                const pct = Math.round((st?.masteryScore ?? 0) * 100);

                return (
                  <button
                    key={node.skill.id}
                    type="button"
                    className={`cv3-kg-node is-${status} ${isSelected ? "is-selected" : ""}`}
                    style={{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.width}px`, height: `${node.height}px` }}
                    aria-pressed={isSelected}
                    aria-label={`${node.skill.title}, ${meta.label}${dueTag ? `, ${dueTag}` : ""}`}
                    onClick={() => handleSelect(node.skill.id)}
                    onDoubleClick={() => onOpenLesson(node.skill.lessonId, node.skill.id)}
                    onMouseEnter={() => setHoveredId(node.skill.id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === node.skill.id ? null : prev))}
                  >
                    <div className="cv3-kg-node-top">
                      <span className="cv3-kg-node-glyph" aria-hidden="true">{meta.glyph}</span>
                      <span className="cv3-kg-node-unit">{unit ? `Unit ${unit.number}` : node.skill.unitId}</span>
                      {dueTag && <span className="cv3-kg-node-due">{dueTag}</span>}
                    </div>
                    <div className="cv3-kg-node-title">{node.skill.title}</div>
                    {status === "in-progress" && (
                      <div className="cv3-kg-node-bar" aria-hidden="true">
                        <div className="cv3-kg-node-bar-fill" style={{ width: `${Math.max(12, Math.min(100, pct))}%` }} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Narrow / Phone vertical stacked DAG rail grouped by unit */}
      <div className="cv3-kg-mobile" aria-label="Skill progression by unit">
        {unitGroups.map((group) => (
          <div key={group.unitId} className="cv3-kg-unit-group">
            <h3 className="cv3-kg-unit-heading">{group.unitLabel}</h3>
            <ol className="cv3-kg-rail">
              {group.skills.map((skill, idx) => {
                const st = states[skill.id];
                const status: ComputedSkillVisualStatus = st?.status ?? "available";
                const meta = SKILL_STATUS_META[status];
                const isSelected = effectiveSelectedId === skill.id;
                const dueTag = status === "fsrs-due" ? (st && st.dueCount > 0 ? `${st.dueCount} due` : "Due") : null;
                return (
                  <li key={skill.id} className="cv3-kg-rail-item">
                    {idx < group.skills.length - 1 && <span className="cv3-kg-rail-line" aria-hidden="true" />}
                    <button
                      type="button"
                      className={`cv3-kg-rail-btn is-${status} ${isSelected ? "is-selected" : ""}`}
                      aria-expanded={isSelected}
                      onClick={() => handleSelect(skill.id)}
                    >
                      <span className="cv3-kg-rail-glyph" aria-hidden="true">{meta.glyph}</span>
                      <span className="cv3-kg-rail-copy">
                        <span className="cv3-kg-rail-title">{skill.title}</span>
                        <span className="cv3-kg-rail-meta">{meta.label}{dueTag ? ` · ${dueTag}` : ""}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>

      {selectedSkill && selectedState && (
        <div className="cv3-kg-inspector" role="region" aria-label="Selected skill details">
          <div className="cv3-kg-inspector-main">
            <div className="cv3-kg-inspector-meta">
              <span className={`cv3-kg-status-inline is-${selectedState.status}`}>
                <span aria-hidden="true">{SKILL_STATUS_META[selectedState.status].glyph}</span>
                <span>{SKILL_STATUS_META[selectedState.status].label}</span>
              </span>
              {selectedUnit && <span className="cv3-kg-inspector-unit">Unit {selectedUnit.number} · {selectedUnit.title}</span>}
              {selectedState.dueCount > 0 && <span className="cv3-kg-inspector-due">{selectedState.dueCount} due</span>}
              {selectedState.isExplicitFsrs && selectedState.status === "fsrs-due" && (
                <span className="cv3-kg-inspector-note">Priority review</span>
              )}
            </div>
            <h3 className="cv3-kg-inspector-title">{selectedSkill.title}</h3>
            {selectedSkill.summary && <p className="cv3-kg-inspector-summary">{selectedSkill.summary}</p>}
            {selectedState.status === "prereq-recommended" && selectedState.unmetPrerequisites.length > 0 && (
              <p className="cv3-kg-prereq-note">
                Recommended prerequisite: {selectedState.unmetPrerequisites.map((id) => skillById.get(id)?.title ?? id).join(", ")}. You can still open this lesson anytime.
              </p>
            )}
            <div className="cv3-kg-inspector-links">
              {selectedPrereqs.length > 0 && (
                <div className="cv3-kg-link-row">
                  <span className="cv3-kg-link-label">Prerequisites:</span>
                  <div className="cv3-kg-link-list">
                    {selectedPrereqs.map((p) => (
                      <button key={p.id} type="button" className="cv3-kg-chip" onClick={() => handleSelect(p.id)}>
                        <span aria-hidden="true">{SKILL_STATUS_META[states[p.id]?.status ?? "available"].glyph}</span>
                        <span>{p.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {selectedFireTargets.length > 0 && (
                <div className="cv3-kg-link-row">
                  <span className="cv3-kg-link-label">Implicitly refreshes (FIRe):</span>
                  <div className="cv3-kg-link-list">
                    {selectedFireTargets.map(({ skill: target, weight }) => (
                      <button key={target.id} type="button" className="cv3-kg-chip" onClick={() => handleSelect(target.id)}>
                        <span>{target.title}</span>
                        <span className="cv3-kg-chip-weight">{Math.round(weight * 100)}%</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="cv3-kg-inspector-actions">
            <button type="button" className="cv3-kg-open-btn" onClick={() => onOpenLesson(selectedSkill.lessonId, selectedSkill.id)}>
              <span>Open lesson</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
