// Modular lazy-loaded Course v2 Mini-Game Registry.
// Each mini-game chunk is code-split behind React.lazy + Suspense so upcoming
// per-course mini-games plug in cleanly with zero initial bundle bloat.
import {
  Component,
  Suspense,
  lazy,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import { Gamepad2 } from "lucide-react";
import type { CourseGameBlock } from "@/lib/api/types/courses";
import "./blocks.css";

export interface CourseGameProps {
  gameId: string;
  title: string;
  subtitle: string;
  savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}

export type CourseGameComponent = ComponentType<CourseGameProps>;
export type LazyCourseGame = LazyExoticComponent<CourseGameComponent>;

export interface CourseGameRegistryEntry {
  defaultTitle: string;
  Component: LazyCourseGame;
}

/** Wraps a named mini-game export from a dynamically imported course game module. */
export function lazyGame<K extends string>(
  loader: () => Promise<Record<K, CourseGameComponent>>,
  exportName: K,
): LazyCourseGame {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] };
  });
}

/**
 * Central Course v2 Mini-Game Registry.
 * Plug in upcoming per-course lazy mini-games with 1 registry entry each.
 */
export const COURSE_GAME_REGISTRY: Readonly<Record<string, CourseGameRegistryEntry>> = {
  // Calculus 1
  "slope-slicer": {
    defaultTitle: "Slope Match & Derivative Sprint",
    Component: lazyGame(() => import("./game-slope-slicer"), "SlopeSlicerGame"),
  },
  "area-forge": {
    defaultTitle: "Integral Area Builder",
    Component: lazyGame(() => import("./game-area-forge"), "AreaForgeGame"),
  },

  // High School Chemistry
  "equation-balancer": {
    defaultTitle: "Reaction Balancer Lab",
    Component: lazyGame(() => import("./game-equation-balancer"), "EquationBalancerGame"),
  },
  "compound-forge": {
    defaultTitle: "Ion & Formula Forge",
    Component: lazyGame(() => import("./game-compound-forge"), "CompoundForgeGame"),
  },

  // Linear Algebra
  "la-basis-builder": {
    defaultTitle: "Basis & Span Builder",
    Component: lazyGame(() => import("./game-la-basis-builder"), "LaBasisBuilderGame"),
  },
  "la-eigen-hunter": {
    defaultTitle: "Eigenvector Hunter",
    Component: lazyGame(() => import("./game-la-eigen-hunter"), "LaEigenHunterGame"),
  },

  // Algorithms & Data Structures
  "algo-complexity-duel": {
    defaultTitle: "Asymptotic Architecture Duel",
    Component: lazyGame(() => import("./game-algo-complexity-duel"), "AlgoComplexityDuelGame"),
  },
  "algo-graph-navigator": {
    defaultTitle: "Graph Wave Navigator",
    Component: lazyGame(() => import("./game-algo-graph-navigator"), "AlgoGraphNavigatorGame"),
  },

  // Electricity & Magnetism
  "em-charge-architect": {
    defaultTitle: "Electrostatic Charge Architect",
    Component: lazyGame(() => import("./game-em-charge-architect"), "EmChargeArchitectGame"),
  },
  "em-circuit-tuner": {
    defaultTitle: "RLC Resonance Tuner",
    Component: lazyGame(() => import("./game-em-circuit-tuner"), "EmCircuitTunerGame"),
  },

  // Probability & Stochastic Processes
  "prob-bayes-detective": {
    defaultTitle: "Bayesian Evidence Detective",
    Component: lazyGame(() => import("./game-prob-bayes-detective"), "ProbBayesDetectiveGame"),
  },
  "prob-clt-gambler": {
    defaultTitle: "Expectation & CLT Challenge",
    Component: lazyGame(() => import("./game-prob-clt-gambler"), "ProbCltGamblerGame"),
  },

  // Deep Learning & Neural Networks
  "dl-decision-boundary-forge": {
    defaultTitle: "Decision Boundary Forge",
    Component: lazyGame(() => import("./game-dl-decision-boundary"), "DlDecisionBoundaryGame"),
  },
  "dl-hyperparam-tuner": {
    defaultTitle: "Training Diagnostics Lab",
    Component: lazyGame(() => import("./game-dl-hyperparam-tuner"), "DlHyperparamTunerGame"),
  },

  // Operating Systems
  "os-page-fault-defender": {
    defaultTitle: "Page Fault Defender",
    Component: lazyGame(() => import("./game-os-page-fault-defender"), "OsPageFaultDefenderGame"),
  },
  "os-deadlock-breaker": {
    defaultTitle: "Deadlock Breaker",
    Component: lazyGame(() => import("./game-os-deadlock-breaker"), "OsDeadlockBreakerGame"),
  },

  // Computer Networking
  "net-packet-commander": {
    defaultTitle: "Transport Packet Commander",
    Component: lazyGame(() => import("./game-net-packet-commander"), "NetPacketCommanderGame"),
  },
  "net-bgp-router-sim": {
    defaultTitle: "BGP Policy & LPM Router",
    Component: lazyGame(() => import("./game-net-bgp-router-sim"), "NetBgpRouterSimGame"),
  },

  // Distributed Systems & Data Architecture
  "dist-quorum-architect": {
    defaultTitle: "Quorum & Isolation Architect",
    Component: lazyGame(() => import("./game-dist-quorum-architect"), "DistQuorumArchitectGame"),
  },
  "dist-outage-commander": {
    defaultTitle: "Production Outage Commander",
    Component: lazyGame(() => import("./game-dist-outage-commander"), "DistOutageCommanderGame"),
  },

  // Statistical Learning & Data Science
  "sl-overfit-surgeon": {
    defaultTitle: "Overfitting & Leakage Surgeon",
    Component: lazyGame(() => import("./game-sl-overfit-surgeon"), "SlOverfitSurgeonGame"),
  },
  "sl-model-matchmaker": {
    defaultTitle: "Statistical Pipeline Matchmaker",
    Component: lazyGame(() => import("./game-sl-model-matchmaker"), "SlModelMatchmakerGame"),
  },

  // Modern Cryptography & Security
  "cry-protocol-auditor": {
    defaultTitle: "Cryptographic Protocol Auditor",
    Component: lazyGame(() => import("./game-cry-protocol-auditor"), "CryProtocolAuditorGame"),
  },
  "cry-attack-lab": {
    defaultTitle: "Cryptanalysis Attack Lab",
    Component: lazyGame(() => import("./game-cry-attack-lab"), "CryAttackLabGame"),
  },

  // Convex Optimization
  "cvx-problem-classifier": {
    defaultTitle: "Canonical Problem Classifier",
    Component: lazyGame(() => import("./game-cvx-problem-classifier"), "CvxProblemClassifierGame"),
  },
  "cvx-kkt-detective": {
    defaultTitle: "KKT Detective",
    Component: lazyGame(() => import("./game-cvx-kkt-detective"), "CvxKktDetectiveGame"),
  },

  // Discrete Mathematics & Proof
  "dm-proof-architect": {
    defaultTitle: "Proof Architect",
    Component: lazyGame(() => import("./game-dm-proof-architect"), "DmProofArchitectGame"),
  },
  "dm-modular-vault": {
    defaultTitle: "Modular Vault",
    Component: lazyGame(() => import("./game-dm-modular-vault"), "DmModularVaultGame"),
  },

  // Thermal & Statistical Physics
  "th-cycle-engineer": {
    defaultTitle: "Cycle Engineer Challenge",
    Component: lazyGame(() => import("./game-th-cycle-engineer"), "ThCycleEngineerGame"),
  },
  "th-entropy-oracle": {
    defaultTitle: "Entropy Oracle Challenge",
    Component: lazyGame(() => import("./game-th-entropy-oracle"), "ThEntropyOracleGame"),
  },

  // Neuroscience
  "neu-synapse-dispatcher": {
    defaultTitle: "Synapse Dispatcher",
    Component: lazyGame(() => import("./game-neu-synapse-dispatcher"), "NeuSynapseDispatcherGame"),
  },
  "neu-circuit-diagnostician": {
    defaultTitle: "Circuit Diagnostician",
    Component: lazyGame(() => import("./game-neu-circuit-diagnostician"), "NeuCircuitDiagnosticianGame"),
  },

  // Causal Inference
  "ci-dag-surgeon": {
    defaultTitle: "DAG Surgeon",
    Component: lazyGame(() => import("./game-ci-dag-surgeon"), "CiDagSurgeonGame"),
  },
  "ci-design-matcher": {
    defaultTitle: "Research Design Matcher",
    Component: lazyGame(() => import("./game-ci-design-matcher"), "CiDesignMatcherGame"),
  },
};

export function isRegisteredCourseGame(gameType: string): boolean {
  return Object.hasOwn(COURSE_GAME_REGISTRY, gameType);
}

function CourseGameSkeleton({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <section
      className="cb-block cb-game-skeleton"
      role="status"
      aria-busy="true"
      aria-label={`Loading ${title}`}
    >
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Mini-Game</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <p className="cb-subtitle">{subtitle}</p>}
        </div>
      </header>
      <div className="cb-skel-stage" />
      <div className="cb-skel-row">
        <span className="cb-skel-btn" style={{ width: "36%" }} />
        <span className="cb-skel-btn" style={{ width: "24%" }} />
      </div>
    </section>
  );
}

interface GameBoundaryProps {
  resetKey: string;
  title: string;
  gameType: string;
  children: ReactNode;
}

interface GameBoundaryState {
  failed: boolean;
  resetKey: string;
}

class GameErrorBoundary extends Component<GameBoundaryProps, GameBoundaryState> {
  state: GameBoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<GameBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: GameBoundaryProps,
    state: GameBoundaryState,
  ): GameBoundaryState | null {
    if (props.resetKey !== state.resetKey) {
      return { failed: false, resetKey: props.resetKey };
    }
    return null;
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="cb-block" role="alert">
          <header className="cb-head" style={{ marginBottom: 0 }}>
            <div className="cb-head-main">
              <div className="cb-kicker">
                <Gamepad2 size={13} aria-hidden />
                <span>Mini-Game</span>
              </div>
              <h3 className="cb-title">{this.props.title}</h3>
              <p className="cb-subtitle">
                Mini-game <code>{this.props.gameType || "(unspecified)"}</code> could not be loaded.
              </p>
            </div>
          </header>
        </section>
      );
    }
    return this.props.children;
  }
}

export interface CourseGameBlockViewProps {
  block: CourseGameBlock;
  savedBest?: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}

export function CourseGameBlockView({ block, savedBest = 0, onComplete }: CourseGameBlockViewProps) {
  const gameType =
    (typeof block.gameType === "string" && block.gameType.trim()) ||
    (typeof block.game === "string" && block.game.trim()) ||
    "";
  const gameId = block.id ?? (gameType || "game");
  const subtitle =
    (typeof block.subtitle === "string" && block.subtitle.trim()) ||
    (typeof block.description === "string" && block.description.trim()) ||
    "";

  const entry = isRegisteredCourseGame(gameType) ? COURSE_GAME_REGISTRY[gameType] : null;

  if (entry) {
    const GameComponent = entry.Component;
    const title = block.title || entry.defaultTitle;
    return (
      <GameErrorBoundary resetKey={`${gameType}:${gameId}`} title={title} gameType={gameType}>
        <Suspense fallback={<CourseGameSkeleton title={title} subtitle={subtitle} />}>
          <GameComponent
            key={gameId}
            gameId={gameId}
            title={title}
            subtitle={subtitle}
            savedBest={savedBest}
            config={block.config}
            onComplete={onComplete}
          />
        </Suspense>
      </GameErrorBoundary>
    );
  }

  return (
    <section className="cb-block">
      <header className="cb-head" style={{ marginBottom: 0 }}>
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Mini-Game</span>
          </div>
          <h3 className="cb-title">{block.title || "Interactive Challenge"}</h3>
          <p className="cb-subtitle">
            Unknown mini-game type <code>{gameType || "(unspecified)"}</code>.
          </p>
        </div>
      </header>
    </section>
  );
}
