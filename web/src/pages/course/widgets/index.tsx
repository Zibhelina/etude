// Modular lazy-loaded Course v2 Widget Registry.
// Every course widget module is code-split behind React.lazy + Suspense so adding
// new per-course interactive widgets never bloats the initial player bundle.
import "./widgets.css";
import {
  Component,
  Suspense,
  lazy,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import type { WidgetChallengeSpec, WidgetGoalTelemetry, WidgetProps } from "./calc-plot";
import { CourseMath, InlineMathText } from "./math-label";
import { CourseWidgetSkeleton } from "./skeleton";

export interface CourseWidgetBlockInput {
  type?: string;
  id?: string;
  widget?: string;
  widgetType?: string;
  title?: string;
  caption?: string;
  config?: Record<string, unknown>;
  challenge?: WidgetChallengeSpec;
  frameless?: boolean;
  [key: string]: unknown;
}

export type CourseWidgetComponent = ComponentType<WidgetProps>;
export type LazyCourseWidget = LazyExoticComponent<CourseWidgetComponent>;

/** Wraps a named widget export from a dynamically imported course widget module. */
export function lazyWidget<K extends string>(
  loader: () => Promise<Record<K, CourseWidgetComponent>>,
  exportName: K,
): LazyCourseWidget {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] };
  });
}

/** Wraps a widget registered in a module's dictionary map (useful for per-course packs). */
export function lazyWidgetFromMap(
  loader: () => Promise<Record<string, CourseWidgetComponent>>,
  key: string,
): LazyCourseWidget {
  return lazy(async () => {
    const map = await loader();
    const Comp = Object.hasOwn(map, key) ? map[key] : null;
    if (!Comp) {
      throw new Error(`Widget "${key}" not found in lazy course widget module.`);
    }
    return { default: Comp };
  });
}

// Per-course dynamic chunk loaders (each creates its own Vite split chunk on demand).
const loadEtudimWidget = () => import("./widget-etudim");
const loadCalcWidgets = () => import("./calc-widgets");
const loadCalcWidgetsV2 = () => import("./calc-widgets-v2");
const loadCalcWidgetsV3 = () => import("./widget-calc-v3");
const loadChemWidgets = () => import("./chem-widgets");
const loadChemWidgetsV2 = () => import("./chem-widgets-v2");
const loadLaWidgets = () => import("./la-widgets");
const loadAlgoWidgets = () => import("./algo-widgets");
const loadEmWidgets = () => import("./em-widgets");
const loadProbWidgets = () => import("./prob-widgets");
const loadDlWidgets = () => import("./dl-widgets");
const loadOsWidgets = () => import("./os-widgets");
const loadNetWidgets = () => import("./net-widgets");
const loadDistWidgets = () => import("./dist-widgets");
const loadSlWidgets = () => import("./sl-widgets");
const loadCryWidgets = () => import("./cry-widgets");
const loadCvxWidgets = () => import("./cvx-widgets");
const loadDmWidgets = () => import("./dm-widgets");
const loadThWidgets = () => import("./th-widgets");
const loadNeuWidgets = () => import("./neu-widgets");
const loadCiWidgets = () => import("./ci-widgets");

// Lazy widget components (also exported for direct JSX reuse without eager bundling).
export const EtudimWidget = lazyWidget(loadEtudimWidget, "EtudimWidget");
export const LimitZoomWidget = lazyWidget(loadCalcWidgets, "LimitZoomWidget");
export const DerivativeTangentWidget = lazyWidget(loadCalcWidgets, "DerivativeTangentWidget");
export const RiemannIntegralWidget = lazyWidget(loadCalcWidgets, "RiemannIntegralWidget");
export const FtcAccumulatorWidget = lazyWidget(loadCalcWidgets, "FtcAccumulatorWidget");
export const TaylorApproximatorWidget = lazyWidget(loadCalcWidgetsV2, "TaylorApproximatorWidget");
export const VolumeRevolverWidget = lazyWidget(loadCalcWidgetsV2, "VolumeRevolverWidget");
export const BottleCovariationWidget = lazyWidget(loadCalcWidgetsV3, "BottleCovariationWidget");
export const CirclePeelerWidget = lazyWidget(loadCalcWidgetsV3, "CirclePeelerWidget");
export const GearboxChainWidget = lazyWidget(loadCalcWidgetsV3, "GearboxChainWidget");
export const PathologyZoomWidget = lazyWidget(loadCalcWidgetsV3, "PathologyZoomWidget");
export const AtomBuilderWidget = lazyWidget(loadChemWidgets, "AtomBuilderWidget");
export const PeriodicTrendsWidget = lazyWidget(loadChemWidgets, "PeriodicTrendsWidget");
export const BondPolarityWidget = lazyWidget(loadChemWidgets, "BondPolarityWidget");
export const PhTitrationWidget = lazyWidget(loadChemWidgets, "PhTitrationWidget");
export const GasLawLabWidget = lazyWidget(loadChemWidgetsV2, "GasLawLabWidget");
export const EquilibriumShiftLabWidget = lazyWidget(loadChemWidgetsV2, "EquilibriumShiftLabWidget");
export const LaTransformGridWidget = lazyWidget(loadLaWidgets, "LaTransformGridWidget");
export const LaEigenspaceExplorerWidget = lazyWidget(loadLaWidgets, "LaEigenspaceExplorerWidget");
export const LaGramSchmidtLabWidget = lazyWidget(loadLaWidgets, "LaGramSchmidtLabWidget");
export const LaSvdCompressorWidget = lazyWidget(loadLaWidgets, "LaSvdCompressorWidget");
export const AlgoSortingArenaWidget = lazyWidget(loadAlgoWidgets, "AlgoSortingArenaWidget");
export const AlgoBstHashLabWidget = lazyWidget(loadAlgoWidgets, "AlgoBstHashLabWidget");
export const AlgoGraphPathfinderWidget = lazyWidget(loadAlgoWidgets, "AlgoGraphPathfinderWidget");
export const AlgoStringCompressionWidget = lazyWidget(loadAlgoWidgets, "AlgoStringCompressionWidget");
export const EmFieldSandboxWidget = lazyWidget(loadEmWidgets, "EmFieldSandboxWidget");
export const EmGaussPotentialWidget = lazyWidget(loadEmWidgets, "EmGaussPotentialWidget");
export const EmCircuitRlcWidget = lazyWidget(loadEmWidgets, "EmCircuitRlcWidget");
export const EmWavePolarizationWidget = lazyWidget(loadEmWidgets, "EmWavePolarizationWidget");
export const ProbBayesUpdaterWidget = lazyWidget(loadProbWidgets, "ProbBayesUpdaterWidget");
export const ProbDistributionStudioWidget = lazyWidget(loadProbWidgets, "ProbDistributionStudioWidget");
export const ProbMarkovChainWidget = lazyWidget(loadProbWidgets, "ProbMarkovChainWidget");
export const ProbCltSimulatorWidget = lazyWidget(loadProbWidgets, "ProbCltSimulatorWidget");
export const DlReluPiecewiseWidget = lazyWidget(loadDlWidgets, "DlReluPiecewiseWidget");
export const DlGradientOptimizerWidget = lazyWidget(loadDlWidgets, "DlGradientOptimizerWidget");
export const DlAttentionMatrixWidget = lazyWidget(loadDlWidgets, "DlAttentionMatrixWidget");
export const DlConvKernelWidget = lazyWidget(loadDlWidgets, "DlConvKernelWidget");
export const OsSchedulerLabWidget = lazyWidget(loadOsWidgets, "OsSchedulerLabWidget");
export const OsPagingTlbLabWidget = lazyWidget(loadOsWidgets, "OsPagingTlbLabWidget");
export const OsConcurrencyLabWidget = lazyWidget(loadOsWidgets, "OsConcurrencyLabWidget");
export const OsFsJournalLabWidget = lazyWidget(loadOsWidgets, "OsFsJournalLabWidget");
export const NetTcpCwndLabWidget = lazyWidget(loadNetWidgets, "NetTcpCwndLabWidget");
export const NetCidrRoutingLabWidget = lazyWidget(loadNetWidgets, "NetCidrRoutingLabWidget");
export const NetPacketJourneyLabWidget = lazyWidget(loadNetWidgets, "NetPacketJourneyLabWidget");
export const NetTlsHandshakeLabWidget = lazyWidget(loadNetWidgets, "NetTlsHandshakeLabWidget");
export const DistClocksLabWidget = lazyWidget(loadDistWidgets, "DistClocksLabWidget");
export const DistRaftLabWidget = lazyWidget(loadDistWidgets, "DistRaftLabWidget");
export const DistConsistentHashLabWidget = lazyWidget(loadDistWidgets, "DistConsistentHashLabWidget");
export const DistResilienceLabWidget = lazyWidget(loadDistWidgets, "DistResilienceLabWidget");
export const SlRocThresholdLabWidget = lazyWidget(loadSlWidgets, "SlRocThresholdLabWidget");
export const SlRidgeLassoLabWidget = lazyWidget(loadSlWidgets, "SlRidgeLassoLabWidget");
export const SlTreeEnsembleLabWidget = lazyWidget(loadSlWidgets, "SlTreeEnsembleLabWidget");
export const SlSvmMarginLabWidget = lazyWidget(loadSlWidgets, "SlSvmMarginLabWidget");
export const CryCipherModeLabWidget = lazyWidget(loadCryWidgets, "CryCipherModeLabWidget");
export const CryDhEccLabWidget = lazyWidget(loadCryWidgets, "CryDhEccLabWidget");
export const CryRatchetLabWidget = lazyWidget(loadCryWidgets, "CryRatchetLabWidget");
export const CryZkpLabWidget = lazyWidget(loadCryWidgets, "CryZkpLabWidget");
export const CvxConjugateEpigraphLabWidget = lazyWidget(loadCvxWidgets, "CvxConjugateEpigraphLabWidget");
export const CvxDualityKktLabWidget = lazyWidget(loadCvxWidgets, "CvxDualityKktLabWidget");
export const CvxSvmMarginLabWidget = lazyWidget(loadCvxWidgets, "CvxSvmMarginLabWidget");
export const CvxSolverRaceLabWidget = lazyWidget(loadCvxWidgets, "CvxSolverRaceLabWidget");
export const DmLogicQuantifierLabWidget = lazyWidget(loadDmWidgets, "DmLogicQuantifierLabWidget");
export const DmRelationHasseLabWidget = lazyWidget(loadDmWidgets, "DmRelationHasseLabWidget");
export const DmEuclidModularLabWidget = lazyWidget(loadDmWidgets, "DmEuclidModularLabWidget");
export const DmCardinalityBijectionLabWidget = lazyWidget(loadDmWidgets, "DmCardinalityBijectionLabWidget");
export const ThMultiplicityLabWidget = lazyWidget(loadThWidgets, "ThMultiplicityLabWidget");
export const ThCarnotEngineLabWidget = lazyWidget(loadThWidgets, "ThCarnotEngineLabWidget");
export const ThBoltzmannPartitionLabWidget = lazyWidget(loadThWidgets, "ThBoltzmannPartitionLabWidget");
export const ThIsingLatticeLabWidget = lazyWidget(loadThWidgets, "ThIsingLatticeLabWidget");
export const NeuNernstGhkLabWidget = lazyWidget(loadNeuWidgets, "NeuNernstGhkLabWidget");
export const NeuActionPotentialLabWidget = lazyWidget(loadNeuWidgets, "NeuActionPotentialLabWidget");
export const NeuReceptiveFieldLabWidget = lazyWidget(loadNeuWidgets, "NeuReceptiveFieldLabWidget");
export const NeuLtpPlasticityLabWidget = lazyWidget(loadNeuWidgets, "NeuLtpPlasticityLabWidget");
export const CiDagBackdoorLabWidget = lazyWidget(loadCiWidgets, "CiDagBackdoorLabWidget");
export const CiDidExplorerLabWidget = lazyWidget(loadCiWidgets, "CiDidExplorerLabWidget");
export const CiIv2slsLabWidget = lazyWidget(loadCiWidgets, "CiIv2slsLabWidget");
export const CiRddCutoffLabWidget = lazyWidget(loadCiWidgets, "CiRddCutoffLabWidget");

/**
 * Central Course v2 Widget Registry.
 * Plugging in upcoming per-course lazy modules (`calc-widgets-v2`, `chem-widgets-v2`,
 * `la-widgets`, `algo-widgets`, `em-widgets`, `prob-widgets`, `dl-widgets`) takes 1 line
 * per widget using `lazyWidget(loadPack, "ExportName")` or `lazyWidgetFromMap(...)`.
 */
export const COURSE_WIDGET_REGISTRY: Readonly<Record<string, LazyCourseWidget>> = {
  // Declarative Etudim engine (tree, graph, plane, trace, plot, surface3d, equation, manim)
  etudim: EtudimWidget,

  // Calculus 1
  "limit-zoom": LimitZoomWidget,
  "derivative-tangent": DerivativeTangentWidget,
  "riemann-integral": RiemannIntegralWidget,
  "ftc-accumulator": FtcAccumulatorWidget,
  "taylor-approximator": TaylorApproximatorWidget,
  "volume-revolver": VolumeRevolverWidget,
  "bottle-covariation": BottleCovariationWidget,
  "circle-peeler": CirclePeelerWidget,
  "gearbox-chain": GearboxChainWidget,
  "pathology-zoom": PathologyZoomWidget,

  // High School Chemistry
  "atom-builder": AtomBuilderWidget,
  "periodic-trends": PeriodicTrendsWidget,
  "bond-polarity": BondPolarityWidget,
  "ph-titration": PhTitrationWidget,
  "gas-law-lab": GasLawLabWidget,
  "equilibrium-shift-lab": EquilibriumShiftLabWidget,

  // Linear Algebra
  "la-transform-grid": LaTransformGridWidget,
  "la-eigenspace-explorer": LaEigenspaceExplorerWidget,
  "la-gram-schmidt-lab": LaGramSchmidtLabWidget,
  "la-svd-compressor": LaSvdCompressorWidget,

  // Algorithms & Data Structures
  "algo-sorting-arena": AlgoSortingArenaWidget,
  "algo-bst-hash-lab": AlgoBstHashLabWidget,
  "algo-graph-pathfinder": AlgoGraphPathfinderWidget,
  "algo-string-compression-lab": AlgoStringCompressionWidget,

  // Electricity & Magnetism
  "em-field-sandbox": EmFieldSandboxWidget,
  "em-gauss-potential-lab": EmGaussPotentialWidget,
  "em-circuit-rlc-lab": EmCircuitRlcWidget,
  "em-wave-polarization-lab": EmWavePolarizationWidget,

  // Probability & Stochastic Processes
  "prob-bayes-updater": ProbBayesUpdaterWidget,
  "prob-distribution-studio": ProbDistributionStudioWidget,
  "prob-markov-chain-lab": ProbMarkovChainWidget,
  "prob-clt-simulator": ProbCltSimulatorWidget,

  // Deep Learning & Neural Networks
  "dl-relu-piecewise-lab": DlReluPiecewiseWidget,
  "dl-gradient-optimizer-lab": DlGradientOptimizerWidget,
  "dl-attention-matrix-lab": DlAttentionMatrixWidget,
  "dl-conv-kernel-lab": DlConvKernelWidget,

  // Operating Systems
  "os-scheduler-lab": OsSchedulerLabWidget,
  "os-paging-tlb-lab": OsPagingTlbLabWidget,
  "os-concurrency-lab": OsConcurrencyLabWidget,
  "os-fs-journal-lab": OsFsJournalLabWidget,

  // Computer Networking
  "net-tcp-cwnd-lab": NetTcpCwndLabWidget,
  "net-cidr-routing-lab": NetCidrRoutingLabWidget,
  "net-packet-journey-lab": NetPacketJourneyLabWidget,
  "net-tls-handshake-lab": NetTlsHandshakeLabWidget,

  // Distributed Systems & Data Architecture
  "dist-clocks-lab": DistClocksLabWidget,
  "dist-raft-lab": DistRaftLabWidget,
  "dist-consistent-hash-lab": DistConsistentHashLabWidget,
  "dist-resilience-lab": DistResilienceLabWidget,

  // Statistical Learning & Data Science
  "sl-roc-threshold-lab": SlRocThresholdLabWidget,
  "sl-ridge-lasso-lab": SlRidgeLassoLabWidget,
  "sl-tree-ensemble-lab": SlTreeEnsembleLabWidget,
  "sl-svm-margin-lab": SlSvmMarginLabWidget,

  // Modern Cryptography & Security
  "cry-cipher-mode-lab": CryCipherModeLabWidget,
  "cry-dh-ecc-lab": CryDhEccLabWidget,
  "cry-ratchet-lab": CryRatchetLabWidget,
  "cry-zkp-lab": CryZkpLabWidget,

  // Convex Optimization
  "cvx-conjugate-epigraph-lab": CvxConjugateEpigraphLabWidget,
  "cvx-duality-kkt-lab": CvxDualityKktLabWidget,
  "cvx-svm-margin-lab": CvxSvmMarginLabWidget,
  "cvx-solver-race-lab": CvxSolverRaceLabWidget,

  // Discrete Mathematics & Proof
  "dm-logic-quantifier-lab": DmLogicQuantifierLabWidget,
  "dm-relation-hasse-lab": DmRelationHasseLabWidget,
  "dm-euclid-modular-lab": DmEuclidModularLabWidget,
  "dm-cardinality-bijection-lab": DmCardinalityBijectionLabWidget,

  // Thermal & Statistical Physics
  "th-multiplicity-lab": ThMultiplicityLabWidget,
  "th-carnot-engine-lab": ThCarnotEngineLabWidget,
  "th-boltzmann-partition-lab": ThBoltzmannPartitionLabWidget,
  "th-ising-lattice-lab": ThIsingLatticeLabWidget,

  // Neuroscience
  "neu-nernst-ghk-lab": NeuNernstGhkLabWidget,
  "neu-action-potential-lab": NeuActionPotentialLabWidget,
  "neu-receptive-field-lab": NeuReceptiveFieldLabWidget,
  "neu-ltp-plasticity-lab": NeuLtpPlasticityLabWidget,

  // Causal Inference
  "ci-dag-backdoor-lab": CiDagBackdoorLabWidget,
  "ci-did-explorer-lab": CiDidExplorerLabWidget,
  "ci-iv-2sls-lab": CiIv2slsLabWidget,
  "ci-rdd-cutoff-lab": CiRddCutoffLabWidget,
};

export function isRegisteredCourseWidget(kind: string): boolean {
  return Object.hasOwn(COURSE_WIDGET_REGISTRY, kind);
}

interface WidgetBoundaryProps {
  resetKey: string;
  kind: string;
  children: ReactNode;
}

interface WidgetBoundaryState {
  failed: boolean;
  resetKey: string;
}

class WidgetErrorBoundary extends Component<WidgetBoundaryProps, WidgetBoundaryState> {
  state: WidgetBoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<WidgetBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: WidgetBoundaryProps,
    state: WidgetBoundaryState,
  ): WidgetBoundaryState | null {
    if (props.resetKey !== state.resetKey) {
      return { failed: false, resetKey: props.resetKey };
    }
    return null;
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="cw-fallback" role="alert">
          Interactive widget <code>{this.props.kind || "unknown"}</code> could not be loaded.
        </div>
      );
    }
    return this.props.children;
  }
}

export function CourseWidgetBlockView({
  block,
  challenge,
  onGoalChange,
  frameless,
  solved,
}: {
  block: CourseWidgetBlockInput;
  challenge?: WidgetChallengeSpec;
  onGoalChange?: (telemetry: WidgetGoalTelemetry) => void;
  frameless?: boolean;
  solved?: boolean;
}) {
  const kind = String(block.widgetType ?? block.widget ?? "").trim();
  const WidgetComponent = isRegisteredCourseWidget(kind) ? COURSE_WIDGET_REGISTRY[kind] : null;
  const resetKey = `${kind}:${block.id ?? ""}`;
  const effectiveChallenge = challenge ?? block.challenge;
  const effectiveFrameless = frameless ?? Boolean(block.frameless);

  return (
    <section
      className={effectiveFrameless ? "cw-root cw-frameless" : "cw-root"}
      data-widget-type={kind || "unknown"}
      data-frameless={effectiveFrameless ? "true" : undefined}
    >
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
      {WidgetComponent ? (
        <WidgetErrorBoundary resetKey={resetKey} kind={kind}>
          <Suspense fallback={<CourseWidgetSkeleton compact={effectiveFrameless} />}>
            <WidgetComponent
              config={block.config}
              challenge={effectiveChallenge}
              onGoalChange={onGoalChange}
              frameless={effectiveFrameless}
              solved={solved}
            />
          </Suspense>
        </WidgetErrorBoundary>
      ) : (
        <div className="cw-fallback">
          Interactive widget <code>{kind || "unknown"}</code> is not available in this build.
        </div>
      )}
    </section>
  );
}

export { CourseMath, InlineMathText, CourseWidgetSkeleton };
export type { WidgetProps, WidgetGoalTelemetry, WidgetChallengeSpec };
