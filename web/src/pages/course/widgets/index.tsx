import "./widgets.css";
import { InlineMathText, CourseMath } from "./math-label";
import {
  DerivativeTangentWidget,
  FtcAccumulatorWidget,
  LimitZoomWidget,
  RiemannIntegralWidget,
} from "./calc-widgets";
import {
  AtomBuilderWidget,
  BondPolarityWidget,
  PeriodicTrendsWidget,
  PhTitrationWidget,
} from "./chem-widgets";

export interface CourseWidgetBlockInput {
  type?: string;
  id?: string;
  widget?: string;
  widgetType?: string;
  title?: string;
  caption?: string;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export function CourseWidgetBlockView({ block }: { block: CourseWidgetBlockInput }) {
  const kind = String(block.widgetType ?? block.widget ?? "").trim();

  const renderWidget = () => {
    switch (kind) {
      case "limit-zoom":
        return <LimitZoomWidget config={block.config} />;
      case "derivative-tangent":
        return <DerivativeTangentWidget config={block.config} />;
      case "riemann-integral":
        return <RiemannIntegralWidget config={block.config} />;
      case "ftc-accumulator":
        return <FtcAccumulatorWidget config={block.config} />;
      case "atom-builder":
        return <AtomBuilderWidget config={block.config} />;
      case "periodic-trends":
        return <PeriodicTrendsWidget config={block.config} />;
      case "bond-polarity":
        return <BondPolarityWidget config={block.config} />;
      case "ph-titration":
        return <PhTitrationWidget config={block.config} />;
      default:
        return (
          <div className="cw-fallback">
            Interactive widget <code>{kind || "unknown"}</code> is not available in this build.
          </div>
        );
    }
  };

  return (
    <section className="cw-root" data-widget-type={kind || "unknown"}>
      {(block.title || block.caption) && (
        <header className="cw-header">
          {block.title && (
            <h4 className="cw-title">
              <InlineMathText text={block.title} />
            </h4>
          )}
          {block.caption && (
            <p className="cw-caption">
              <InlineMathText text={block.caption} />
            </p>
          )}
        </header>
      )}
      {renderWidget()}
    </section>
  );
}

export {
  CourseMath,
  InlineMathText,
  LimitZoomWidget,
  DerivativeTangentWidget,
  RiemannIntegralWidget,
  FtcAccumulatorWidget,
  AtomBuilderWidget,
  PeriodicTrendsWidget,
  BondPolarityWidget,
  PhTitrationWidget,
};
