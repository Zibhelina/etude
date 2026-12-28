// Docks and cards of the action modes: Demon Seal, Listening Scribe and Lantern Riddles, plus Free Valley's scenery bar.

import { useState, type CSSProperties, type RefObject } from "react";
import { Eraser, Flame, Lightbulb, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { CalligraphyPad } from "./CalligraphyPad";
import { MODE_HANZI, fill, gloss, maskWord, type Copy } from "./copy";
import { ToneMark } from "./encounter";
import { CHAPTERS } from "./engine";
import { ModeBar, Stars } from "./entry-screen";
import type { BiomeId, DemonSession, GameMode, LanternSession, ListenSession } from "./modes";
import { DIFFICULTY_TUNING } from "./srs";
import type { ActionControls, ActionRun } from "./use-action-mode";

const share = (value: number): CSSProperties => ({ "--share": Math.min(1, Math.max(0, value)) } as CSSProperties);
const LAMPS = 8;

function Hearts({ copy, session }: { copy: Copy; session: { hearts: number; maxHearts: number } }) {
  return (
    <span className="shanshui-hearts" role="img" aria-label={fill(copy.hearts, { n: session.hearts, total: session.maxHearts })}>
      {Array.from({ length: session.maxHearts }, (_, k) => (
        <Flame key={k} size={19} aria-hidden data-lit={k < session.hearts} />
      ))}
    </span>
  );
}

function Tally({ label, n, total }: { label: string; n: number; total: number }) {
  return (
    <span className="shanshui-tally shanshui-num">
      {label} <b>{n}</b>/{total}
    </span>
  );
}

interface DockProps<S> {
  copy: Copy;
  session: S;
  control: ActionControls;
  dockRef: RefObject<HTMLElement | null>;
}

/** The status line and pad shared by the two writing modes. `idle` shows while nothing is being asked. */
function Writing({ copy, control, strokeIndex, prompt, idle, onListen }: {
  copy: Copy;
  control: ActionControls;
  strokeIndex: number;
  prompt: string;
  idle: string;
  onListen?: () => void;
}) {
  const { entry, message, guide } = control;
  const next = entry && strokeIndex > 0 ? fill(copy.write, { n: strokeIndex + 1, total: entry.strokes.length }) : prompt;
  return (
    <div className="shanshui-work" data-step="write">
      <p className="shanshui-prompt" role="status" data-miss={message?.miss ?? false}>{message?.text ?? (entry ? next : idle)}</p>
      {entry ? (
        <CalligraphyPad
          mode="write"
          entry={entry}
          strokeIndex={strokeIndex}
          guide={guide}
          feedback={control.feedback}
          clearToken={control.clearToken}
          pitch={copy.pitch}
          label={copy.padWrite}
          onBrushLive={control.followBrush}
          onGesture={control.draw}
        />
      ) : (
        <div className="shanshui-pad shanshui-pad-idle" aria-hidden />
      )}
      <div className="shanshui-tools">
        <button type="button" onClick={control.hint} aria-pressed={guide} aria-disabled={guide || !entry} title={`${copy.hint} (H)`}>
          <Lightbulb size={16} aria-hidden />
          {copy.hint} <span lang="zh-CN" aria-hidden>描红</span>
        </button>
        {onListen && (
          <button type="button" onClick={onListen} title={`${copy.listen} (Space)`}>
            <Volume2 size={16} aria-hidden />
            {copy.listen}
          </button>
        )}
        <button type="button" onClick={control.clearInk} title={`${copy.clear} (R)`}>
          <Eraser size={16} aria-hidden />
          {copy.clear}
        </button>
      </div>
    </div>
  );
}

export function DemonDock({ copy, session, control, dockRef }: DockProps<DemonSession>) {
  const charged = session.qi >= session.maxQi;
  const { showMeaning } = DIFFICULTY_TUNING[session.difficulty].demons;
  return (
    <section ref={dockRef} className="shanshui-dock is-mode" aria-label={copy.modes.demons.name} data-testid="shanshui-dock">
      <header className="shanshui-mode-head">
        <Hearts copy={copy} session={session} />
        <Tally label={copy.sealed} n={session.sealed} total={session.targetTotal} />
        <button
          type="button"
          className="shanshui-thunder"
          data-charged={charged}
          data-testid="shanshui-thunder"
          aria-disabled={!charged}
          aria-label={`${copy.thunder}, ${fill(copy.qi, { n: session.qi, total: session.maxQi })}`}
          title={`${copy.thunder} (Q)`}
          onClick={control.thunder}
        >
          <b lang="zh-CN">雷</b>
          <kbd>Q</kbd>
          <span className="shanshui-pips" aria-hidden>
            {Array.from({ length: session.maxQi }, (_, k) => <i key={k} data-on={k < session.qi} />)}
          </span>
        </button>
      </header>
      {session.bossSpawned && !session.bossDefeated && (
        <p className="shanshui-boss"><span lang="zh-CN">山魔</span> · {copy.boss}</p>
      )}
      <div className="shanshui-targets" role="group" aria-label={copy.target}>
        {session.demons.map((demon) => {
          const { char, word } = demon.prompts[demon.promptIndex];
          const seals = demon.prompts.length - demon.promptIndex;
          return (
            <button
              key={demon.id}
              type="button"
              className="shanshui-target"
              data-kind={demon.kind}
              data-demon={demon.id}
              aria-pressed={control.demon?.id === demon.id}
              onClick={() => control.target(demon.id)}
            >
              <small>{copy.demons[demon.kind]}</small>
              <b lang="zh-CN">{maskWord(word.hanzi, char)}</b>
              {showMeaning && <span>{gloss(word, copy)}</span>}
              {demon.prompts.length > 1 && (
                <span className="shanshui-pips" role="img" aria-label={seals === 1 ? copy.oneSeal : fill(copy.seals, { n: seals })}>
                  {demon.prompts.map((_, k) => <i key={k} data-on={k < seals} />)}
                </span>
              )}
              <i className="shanshui-bar" style={share(demon.progress)} aria-hidden />
            </button>
          );
        })}
      </div>
      <Writing copy={copy} control={control} strokeIndex={session.strokeIndex} prompt={copy.writeMissing} idle={copy.noDemons} onListen={control.listen} />
    </section>
  );
}

export function ListenDock({ copy, session, control, dockRef, muted }: DockProps<ListenSession> & { muted: boolean }) {
  const { entry } = control;
  const patience = session.patience / session.maxPatience;
  return (
    <section ref={dockRef} className="shanshui-dock is-mode" aria-label={copy.modes.listen.name} data-testid="shanshui-dock">
      <header className="shanshui-mode-head">
        <Hearts copy={copy} session={session} />
        <span className="shanshui-tally shanshui-num">
          {fill(copy.letter, { n: session.lettersDone + 1, word: session.wordInLetter + 1, words: session.wordsPerLetter })}
        </span>
      </header>
      <div
        className="shanshui-bar is-patience"
        role="progressbar"
        aria-label={copy.patience}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(patience * 100)}
        style={share(patience)}
      />
      <button type="button" className="shanshui-hear" data-testid="shanshui-hear" onClick={control.listen}>
        <Volume2 size={20} aria-hidden />
        {copy.hearWord}
        <kbd>{copy.space}</kbd>
      </button>
      {entry && (
        <div className="shanshui-riddle">
          <span className="shanshui-tiles" lang="zh-CN">
            {[...entry.word.hanzi].map((char, k) => (
              <b key={k} data-blank={char === entry.char}>{char === entry.char ? "□" : char}</b>
            ))}
          </span>
          {DIFFICULTY_TUNING[session.difficulty].listen.showMeaning && <span className="shanshui-cue">{gloss(entry.word, copy)}</span>}
        </div>
      )}
      <Writing copy={copy} control={control} strokeIndex={session.strokeIndex} prompt={muted ? copy.hearMuted : copy.hearHint} idle="" />
    </section>
  );
}

export function LanternDock({ copy, session, control, dockRef }: DockProps<LanternSession>) {
  const { lantern, message, hinted } = control;
  return (
    <section ref={dockRef} className="shanshui-dock is-mode" aria-label={copy.modes.lanterns.name} data-testid="shanshui-dock">
      <header className="shanshui-mode-head">
        <Hearts copy={copy} session={session} />
        <Tally label={copy.lit} n={session.lit} total={session.totalTarget} />
        <span className="shanshui-lamps" role="img" aria-label={`${copy.streak}: ${session.streak}`} title={copy.streak}>
          {Array.from({ length: LAMPS }, (_, k) => <i key={k} data-on={k < session.streak} />)}
        </span>
      </header>
      <div className="shanshui-riddle is-lantern">
        {lantern && (
          <>
            <span className="shanshui-tiles" lang="zh-CN">
              {[...lantern.entry.word.hanzi].map((char, k) => (
                <b key={k} data-gold={char === lantern.entry.char}>{char}</b>
              ))}
            </span>
            {DIFFICULTY_TUNING[session.difficulty].lanterns.showMeaning && <span className="shanshui-cue">{gloss(lantern.entry.word, copy)}</span>}
            <i className="shanshui-bar" style={share(lantern.height)} aria-hidden />
          </>
        )}
      </div>
      <p className="shanshui-prompt" role="status" data-miss={message?.miss ?? false}>{message?.text ?? (lantern ? copy.read : copy.noLanterns)}</p>
      <div className="shanshui-readings">
        {lantern?.choices.map((choice, k) => (
          <button
            key={k}
            type="button"
            className="shanshui-reading"
            data-choice={k}
            data-wrong={choice.wrong}
            data-hinted={hinted === k}
            aria-disabled={choice.wrong}
            onClick={() => control.answer(k)}
          >
            <kbd aria-hidden>{k + 1}</kbd>
            <b>{choice.pinyin}</b>
            <ToneMark tone={choice.tone} />
          </button>
        ))}
      </div>
      <div className="shanshui-tools">
        <button type="button" onClick={control.hint} aria-pressed={hinted >= 0} aria-disabled={hinted >= 0 || !lantern} title={`${copy.hint} (H)`}>
          <Lightbulb size={16} aria-hidden />
          {copy.hint}
        </button>
      </div>
    </section>
  );
}

export function BiomeBar({ copy, current, onChange }: { copy: Copy; current: BiomeId; onChange: (biome: BiomeId) => void }) {
  return (
    <div className="shanshui-biomes" role="group" aria-label={copy.biome} data-testid="shanshui-biomes">
      {CHAPTERS.map(({ id, hanziTitle }) => (
        <button key={id} type="button" data-biome={id} aria-pressed={current === id} onClick={() => onChange(id)}>
          <span lang="zh-CN">{hanziTitle}</span> {copy.biomes[id]}
        </button>
      ))}
    </div>
  );
}

export interface ActionResult {
  readonly run: ActionRun;
  readonly bestCombo: number;
  readonly best: number;
  readonly record: boolean;
}

/** The calm pace has four flames for three stars. */
export const starsOf = (hearts: number): number => Math.min(3, Math.max(1, hearts));

export function progressOf(run: ActionRun, copy: Copy): string {
  if (run.mode === "demons") return `${copy.sealed} ${run.session.sealed}/${run.session.targetTotal}`;
  if (run.mode === "lanterns") return `${copy.lit} ${run.session.lit}/${run.session.totalTarget}`;
  return `${copy.letters} ${run.session.lettersDone}`;
}

export function ModeCompleteCard({ copy, result, scope, onAgain, onSwitch, onMenu }: {
  copy: Copy;
  result: ActionResult;
  scope: string;
  onAgain: () => void;
  onSwitch: (mode: GameMode) => void;
  onMenu: () => void;
}) {
  const [switching, setSwitching] = useState(false);
  const { run, bestCombo, best, record } = result;
  const { won, hearts, maxHearts, score } = run.session;
  const title = won ? copy.victory : copy.defeat;
  const stars = starsOf(hearts);
  return (
    <div className="s3d-overlay-center shanshui-overlay">
      <section className={cn("shanshui-complete", !won && "is-defeat")} aria-label={title} data-testid="shanshui-mode-complete" data-won={won}>
        <span className="shanshui-seal" lang="zh-CN" aria-hidden>{MODE_HANZI[run.mode]}</span>
        <h1>{title}</h1>
        <p>{copy.modes[run.mode].name} · {scope}</p>
        {won && <Stars count={stars} label={fill(copy.starsLabel, { n: stars })} size={30} />}
        <p className="shanshui-score shanshui-num">
          {score} <small>{record ? copy.record : `${copy.best} ${best}`}</small>
        </p>
        <p className="shanshui-num">
          {progressOf(run, copy)} · {copy.bestCombo} ×{bestCombo} · {copy.flames} {hearts}/{maxHearts}
        </p>
        {switching && <ModeBar copy={copy} mode={run.mode} onMode={(mode) => (mode === run.mode ? setSwitching(false) : onSwitch(mode))} />}
        <div className="shanshui-actions">
          <button type="button" className="s3d-btn-primary shanshui-primary" onClick={onAgain}>{copy.again}</button>
          <button type="button" className="s3d-btn-ghost shanshui-ghost" aria-expanded={switching} onClick={() => setSwitching(!switching)}>
            {copy.switchMode}
          </button>
          <button type="button" className="s3d-btn-ghost shanshui-ghost" onClick={onMenu}>{copy.toMenu}</button>
        </div>
      </section>
    </div>
  );
}
