// Calm architectural loading skeleton for lazy-loaded course widgets (zero spinners).

export function CourseWidgetSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`cw-skeleton${compact ? " is-compact" : ""}`}
      role="status"
      aria-busy="true"
      aria-label="Loading interactive widget"
    >
      <div className="cw-skel-row">
        <span className="cw-skel-bar" style={{ width: "28%" }} />
        <span className="cw-skel-bar" style={{ width: "18%" }} />
      </div>
      <div className="cw-skel-stage" />
      {!compact && (
        <div className="cw-skel-metrics">
          <div className="cw-skel-metric">
            <span className="cw-skel-bar" style={{ width: "48%" }} />
            <span className="cw-skel-bar is-strong" style={{ width: "74%" }} />
          </div>
          <div className="cw-skel-metric">
            <span className="cw-skel-bar" style={{ width: "44%" }} />
            <span className="cw-skel-bar is-strong" style={{ width: "68%" }} />
          </div>
          <div className="cw-skel-metric">
            <span className="cw-skel-bar" style={{ width: "52%" }} />
            <span className="cw-skel-bar is-strong" style={{ width: "62%" }} />
          </div>
        </div>
      )}
    </div>
  );
}
