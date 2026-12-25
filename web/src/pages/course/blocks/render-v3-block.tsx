// Shared unified block dispatcher rendering ALL course/2 and course/3 block primitives.
// Used by both Guided Flow (`guided-player.tsx`) and Reference View (`player-lesson.tsx`)
// so every lesson block renders with identical semantics and zero duplication.
import type { ReactNode } from "react";
import type {
  CourseBundledDeck,
  CourseCalloutBlock,
  CourseDeckBlock,
  CourseDeckStatus,
  CourseDrillBlock,
  CourseFigureBlock,
  CourseFsrsStatus,
  CourseGameBlock,
  CourseInteractiveChallengeBlock,
  CourseMarkdownBlock,
  CourseMnemonicBlock,
  CourseMnemonicReviewResult,
  CoursePracticeBlock,
  CourseProofBuilderBlock,
  CourseV3Block,
  CourseV3ProgressState,
  CourseVideoBlock,
  CourseWidgetBlock,
  CourseWorkedExampleBlock,
  DrillProgressRecord,
  WidgetGoalTelemetry,
} from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import { CourseWidgetBlockView, InlineMathText } from "../widgets";
import { CalloutIcon, CourseFigureBlockView } from "../player-helpers";
import { CourseVideoBlockView } from "./video-player";
import { CourseExerciseBlockView } from "./exercise-block";
import { CourseDeckBlockView } from "./deck-block";
import { CourseGameBlockView } from "./games";
import { InteractiveChallengeBlockView } from "./interactive-challenge-block";
import { MnemonicBlockView } from "./mnemonic-block";
import { DrillBlockView } from "./drill-block";
import { WorkedExampleBlockView } from "./worked-example-block";
import { ProofBuilderBlockView } from "./proof-builder-block";

export function decorateLessonMarkdown(root: HTMLElement) {
  root.querySelectorAll("table").forEach((table) => {
    const headers = [...table.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").trim());
    if (headers.length >= 3) {
      table.classList.add("cv2-table-cards");
      table.querySelectorAll("tbody tr").forEach((tr) => {
        [...tr.children].forEach((cell, idx) => {
          if (cell instanceof HTMLElement && headers[idx]) {
            cell.dataset.label = headers[idx];
          }
        });
      });
    }
    if (!table.parentElement?.classList.contains("cv2-table-wrap")) {
      const wrap = document.createElement("div");
      wrap.className = "cv2-table-wrap";
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  });
}

export interface V3BlockRenderContext {
  courseId: string;
  lessonId: string;
  state: CourseV3ProgressState;
  fsrsStatus?: CourseFsrsStatus | null;
  bundledDeckMap: Map<string, CourseBundledDeck>;
  deckStatusMap: Map<string, CourseDeckStatus>;
  /** When true, widgets render frameless (Guided Flow Open Canvas). */
  framelessWidgets?: boolean;
  /** When true, active mnemonic accepts Space / 1-4 keyboard shortcuts. */
  isActiveBeat?: boolean;
  /** True when rendering inside Same-Session Memory Retry beat. */
  isRetryBeat?: boolean;
  /** Expands all faded worked-example steps (Reference View toggle). */
  expandAllDerivations?: boolean;
  /** Incremented by Guided Flow `H` shortcut to reveal the next hint. */
  hintSignal?: number;
  onExerciseResult(blockId: string, passed: boolean): void;
  onGameComplete(gameId: string, score: number): void;
  onDeckInstalled(): void;
  onChallengeResult?(
    blockId: string,
    passed: boolean,
    telemetry: WidgetGoalTelemetry,
    skillIds?: string[],
  ): void;
  onDrillProgress?(blockId: string, record: DrillProgressRecord): void;
  onDrillMastered?(blockId: string, skillIds?: string[]): void;
  onDrillMisconception?(blockId: string, misconceptionId: string, skillIds?: string[]): void;
  onWorkedExampleProgress?(
    blockId: string,
    next: { completedSteps: string[]; mastered: boolean },
    skillIds?: string[],
  ): void;
  onProofResult?(blockId: string, solved: boolean, attempts: number, skillIds?: string[]): void;
  onMnemonicRated?(
    mnemonicId: string,
    rating: 1 | 2 | 3 | 4,
    result: CourseMnemonicReviewResult,
    skillIds?: string[],
  ): void;
}

export function renderV3Block(
  block: CourseV3Block,
  index: number,
  ctx: V3BlockRenderContext,
): ReactNode {
  const key = block.id ? `${block.type}-${block.id}-${index}` : `${block.type}-${index}`;
  const fallbackId = `${ctx.lessonId}-b-${index}`;

  switch (block.type) {
    case "markdown":
    case "explainer": {
      const md = block as CourseMarkdownBlock;
      const text =
        (typeof md.content === "string" && md.content) ||
        (typeof md.body === "string" && md.body) ||
        "";
      if (!text && !md.title) return null;
      return (
        <div key={key} className="cv2-block-md">
          {md.title && (
            <h3 className="cv2-block-title">
              <InlineMathText text={md.title} />
            </h3>
          )}
          {text && <Markdown decorate={decorateLessonMarkdown}>{text}</Markdown>}
        </div>
      );
    }

    case "callout": {
      const co = block as CourseCalloutBlock;
      const text =
        (typeof co.content === "string" && co.content) ||
        (typeof co.body === "string" && co.body) ||
        "";
      return (
        <aside key={key} className="cv2-callout" data-callout-variant={co.variant ?? "note"}>
          <div className="cv2-callout-head">
            <CalloutIcon variant={co.variant} />
            <span>
              <InlineMathText
                text={co.title || (co.variant ? co.variant[0].toUpperCase() + co.variant.slice(1) : "Note")}
              />
            </span>
          </div>
          {text && (
            <div className="cv2-callout-body">
              <Markdown>{text}</Markdown>
            </div>
          )}
        </aside>
      );
    }

    case "video":
      return <CourseVideoBlockView key={key} courseId={ctx.courseId} block={block as CourseVideoBlock} />;

    case "widget":
      return (
        <div key={key} data-swipe-lock="true">
          <CourseWidgetBlockView
            block={block as CourseWidgetBlock}
            frameless={ctx.framelessWidgets}
          />
        </div>
      );

    case "exercise":
    case "practice":
    case "quiz": {
      const ex = block as CoursePracticeBlock;
      const exId = ex.id ?? fallbackId;
      return (
        <CourseExerciseBlockView
          key={key}
          block={ex}
          savedResult={ctx.state.exercises[exId]}
          onResult={(id, passed) => ctx.onExerciseResult(id || exId, passed)}
        />
      );
    }

    case "game":
    case "minigame": {
      const gm = block as CourseGameBlock;
      const gmId = gm.id ?? gm.game ?? fallbackId;
      return (
        <div key={key} data-swipe-lock="true">
          <CourseGameBlockView
            block={gm}
            savedBest={ctx.state.games[gmId]}
            onComplete={(id, score) => ctx.onGameComplete(id || gmId, score)}
          />
        </div>
      );
    }

    case "deck": {
      const dk = block as CourseDeckBlock;
      return (
        <CourseDeckBlockView
          key={key}
          courseId={ctx.courseId}
          block={dk}
          deck={ctx.bundledDeckMap.get(dk.deckId)}
          status={ctx.deckStatusMap.get(dk.deckId)}
          onDeckInstalled={ctx.onDeckInstalled}
        />
      );
    }

    case "image":
    case "figure":
      return <CourseFigureBlockView key={key} courseId={ctx.courseId} block={block as CourseFigureBlock} />;

    case "interactive-challenge": {
      const ic = block as CourseInteractiveChallengeBlock;
      return (
        <InteractiveChallengeBlockView
          key={key}
          block={ic}
          savedProgress={ctx.state.challenges?.[ic.id]}
          hintSignal={ctx.hintSignal}
          onResult={ctx.onChallengeResult}
        />
      );
    }

    case "mnemonic": {
      const mn = block as CourseMnemonicBlock;
      return (
        <MnemonicBlockView
          key={key}
          courseId={ctx.courseId}
          block={mn}
          fsrsCard={ctx.fsrsStatus?.byMnemonic?.[mn.id]}
          savedState={ctx.state.mnemonics?.[mn.id]}
          isActive={ctx.isActiveBeat}
          isRetry={ctx.isRetryBeat}
          onRated={ctx.onMnemonicRated}
        />
      );
    }

    case "drill": {
      const dr = block as CourseDrillBlock;
      return (
        <DrillBlockView
          key={key}
          courseId={ctx.courseId}
          block={dr}
          savedProgress={ctx.state.drills?.[dr.id]}
          hintSignal={ctx.hintSignal}
          onProgressChange={ctx.onDrillProgress}
          onMastered={ctx.onDrillMastered}
          onMisconception={ctx.onDrillMisconception}
        />
      );
    }

    case "worked-example": {
      const we = block as CourseWorkedExampleBlock;
      return (
        <WorkedExampleBlockView
          key={key}
          block={we}
          savedProgress={ctx.state.workedExamples?.[we.id]}
          expandAll={ctx.expandAllDerivations}
          hintSignal={ctx.hintSignal}
          onProgressChange={ctx.onWorkedExampleProgress}
        />
      );
    }

    case "proof-builder": {
      const pb = block as CourseProofBuilderBlock;
      return (
        <ProofBuilderBlockView
          key={key}
          block={pb}
          savedProgress={ctx.state.proofs?.[pb.id]}
          hintSignal={ctx.hintSignal}
          onResult={ctx.onProofResult}
        />
      );
    }

    default:
      return null;
  }
}
