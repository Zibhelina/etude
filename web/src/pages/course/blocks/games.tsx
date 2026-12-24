import { Gamepad2 } from "lucide-react";
import type { CourseGameBlock } from "@/lib/api/types/courses";
import { SlopeSlicerGame } from "./game-slope-slicer";
import { AreaForgeGame } from "./game-area-forge";
import { EquationBalancerGame } from "./game-equation-balancer";
import { CompoundForgeGame } from "./game-compound-forge";
import "./blocks.css";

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

  if (gameType === "slope-slicer") {
    return (
      <SlopeSlicerGame
        key={gameId}
        gameId={gameId}
        title={block.title || "Slope Match & Derivative Sprint"}
        subtitle={subtitle}
        savedBest={savedBest}
        onComplete={onComplete}
      />
    );
  }

  if (gameType === "area-forge") {
    return (
      <AreaForgeGame
        key={gameId}
        gameId={gameId}
        title={block.title || "Integral Area Builder"}
        subtitle={subtitle}
        savedBest={savedBest}
        onComplete={onComplete}
      />
    );
  }

  if (gameType === "equation-balancer") {
    return (
      <EquationBalancerGame
        key={gameId}
        gameId={gameId}
        title={block.title || "Reaction Balancer Lab"}
        subtitle={subtitle}
        savedBest={savedBest}
        onComplete={onComplete}
      />
    );
  }

  if (gameType === "compound-forge") {
    return (
      <CompoundForgeGame
        key={gameId}
        gameId={gameId}
        title={block.title || "Ion & Formula Forge"}
        subtitle={subtitle}
        savedBest={savedBest}
        onComplete={onComplete}
      />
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
