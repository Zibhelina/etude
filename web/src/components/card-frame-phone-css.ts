// How cards look on a phone. A card's own stylesheet serves every device, so the phone's version is added by the
// host (card-frame.tsx) after it, and a desktop frame never receives any of this. `--et-surface` is the phone's
// matte tile colour, sent with the theme (see `theme` in card-frame.tsx).

const SURFACE = "var(--et-surface, var(--card))";
const HOVER = "var(--accent)";
const mark = (color: string, fill: number, ring: number) =>
  `background: color-mix(in srgb, ${color} ${fill}%, ${SURFACE}) !important; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, ${color} ${ring}%, transparent) !important;`;
const RIGHT = "var(--good, var(--success))";
const WRONG = "var(--again, var(--danger))";

const BASE = [
  "html body #card { hyphens: manual; }",
  "html body #card > .prose:first-child, html body #card > .io-header:first-child { font-family: var(--font-sans); font-size: 1.344rem; font-weight: 580; letter-spacing: -0.03em; line-height: 1.36; margin-top: 0.15rem; text-wrap: pretty; }",
  // Some types shrink their question once it's answered. Here it stays put, so nothing jumps under the thumb.
  'html body[data-mode="result"] #card > .prose:first-child { font-size: 1.344rem; line-height: 1.36; margin-top: 0.15rem; }',
  'html body #card > .prose.q-mid:first-child, html body[data-mode="result"] #card > .prose.q-mid:first-child { font-size: 1.25rem; }',
  'html body #card > .prose.q-long:first-child, html body[data-mode="result"] #card > .prose.q-long:first-child { font-size: 1.12rem; line-height: 1.44; letter-spacing: -0.02em; }',
  "html body[data-mode] #card > .prose.q-long:first-child:has(.katex-display):not(:has(pre, ul, ol, table)) { font-size: 1.25rem; line-height: 1.4; }",
  "html body #card .ex-big, html body #card .mx-input { font-family: var(--font-sans); letter-spacing: -0.025em; }",
  "html body #card .e-section-title { font-size: 0.719rem; font-weight: 640; letter-spacing: 0.07em; }",
  "html body #card .e-reveal:not(.ex-res):not(.mx-res):not(.code-res) { border-top: 1px solid var(--border); margin-top: 20px; padding-top: 18px; }",
];

const ORDER = [
  // The gap stays 8px: card.js moves the neighbours of a dragged step by the step's height plus 8.
  "html body #card .blocks { gap: 8px; }",
  `html body #card .block { align-items: center; gap: 11px; min-height: 58px; padding: 11px 14px; border: 0; border-radius: 12px; background: ${SURFACE}; }`,
  `html body #card .block.dragging { background: var(--popover, ${SURFACE}); box-shadow: 0 10px 26px rgb(0 0 0 / 0.32), inset 0 0 0 1.5px var(--foreground); }`,
  "html body #card .block:focus-visible:not(.dragging) { box-shadow: inset 0 0 0 1.5px var(--ring); }",
  // Six dots, drawn: the typed grip sits off centre in the system font.
  "html body #card .block .grip { flex: none; width: 14px; height: 18px; padding: 0; font-size: 0; opacity: 0.62; background: radial-gradient(circle, currentColor 1.4px, transparent 1.75px) 0 0 / 7px 6px; }",
  "html body #card .block .num { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border-radius: 7px; background: var(--accent); font-size: 0.75rem; font-weight: 660; line-height: 1; }",
  "html body #card .block .prose { min-width: 0; font-size: 0.906rem; font-weight: 580; line-height: 1.35; }",
  `html body #card .block.is-correct { ${mark(RIGHT, 14, 55)} }`,
  `html body #card .block.is-wrong { ${mark(WRONG, 13, 52)} }`,
  'html body[data-mode="result"] #card .block .grip { display: none; }',
  // The hint is about a keyboard's Alt and arrow keys.
  "html body #card .help { display: none; }",
];

const MATCH = [
  "html body #card .board { grid-template-columns: minmax(0, 1fr) 44px minmax(0, 1fr); }",
  "html body #card .col { gap: 10px; }",
  `html body #card .chip { align-items: center; gap: 8px; min-height: 54px; padding: 9px 10px; border: 0; border-radius: 12px; background: ${SURFACE}; }`,
  "html body #card .chip .prose { min-width: 0; font-size: 0.844rem; font-weight: 540; line-height: 1.25; }",
  "html body #card .chip .e-key { width: 21px; height: 21px; margin: 0; border: 0; border-radius: 50%; background: var(--accent); font-size: 0.688rem; font-weight: 660; line-height: 1; }",
  "html body #card .chip.linked { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--wire) 68%, transparent); }",
  "html body #card .chip.linked .e-key { background: var(--wire); color: #0c1214; }",
  `html body #card .chip.is-selected { background: ${HOVER}; box-shadow: inset 0 0 0 1.8px var(--foreground); }`,
  `html body #card .chip.is-correct { ${mark(RIGHT, 14, 58)} }`,
  `html body #card .chip.is-wrong { ${mark(WRONG, 13, 54)} }`,
  "html body #card .help { margin: -0.5rem 0 0; font-size: 0.781rem; line-height: 1.45; }",
  // The narrowest phones: the lines give up their room before a formula does.
  "@media (max-width: 330px) { html body #card .board { grid-template-columns: minmax(0, 1fr) 26px minmax(0, 1fr); } html body #card .chip { gap: 6px; padding-inline: 8px; } html body #card .chip .prose { font-size: 0.781rem; } }",
];

const MCQ = [
  "html body #card, html body #card > .prose:first-child { align-items: stretch; text-align: left; max-width: none; }",
  "html body #card .hint { font-size: 0.844rem; margin-top: 6px; }",
  "html body #card .options.e-stack { gap: 8px; width: 100%; margin-top: 16px; }",
  `html body #card .e-option { align-items: center; gap: 11px; min-height: 50px; padding: 10px 13px; border: 0; border-radius: 12px; background: ${SURFACE}; }`,
  "html body #card .e-option .prose { font-size: 0.906rem; font-weight: 500; line-height: 1.4; }",
  "html body #card .e-option .e-key { width: 25px; height: 25px; border: 0; border-radius: 50%; background: var(--accent); font-size: 0.719rem; font-weight: 650; }",
  `html body #card .e-option[aria-pressed="true"] { background: ${HOVER}; box-shadow: inset 0 0 0 1.5px var(--foreground); }`,
  'html body #card .e-option[aria-pressed="true"] .e-key { background: var(--primary); color: var(--primary-foreground); }',
  `html body #card .e-option.is-correct { ${mark(RIGHT, 15, 52)} }`,
  `html body #card .e-option.is-correct .e-key { background: ${RIGHT}; color: var(--background); }`,
  `html body #card .e-option.is-wrong { ${mark(WRONG, 14, 48)} }`,
  `html body #card .e-option.is-wrong .e-key { background: ${WRONG}; color: var(--background); }`,
  // Right, but not picked: a dashed ring, so it doesn't read as one of the learner's own picks.
  `html body #card .e-option.is-missed { background: ${SURFACE} !important; outline: 1.5px dashed color-mix(in srgb, ${RIGHT} 62%, transparent); outline-offset: -1.5px; }`,
  `html body #card .e-option.is-missed .e-key { color: ${RIGHT}; }`,
  // Only the choices that say nothing step back: one with a reason under it is there to be read.
  "html body #card .e-option.dim:not(:has(.e-why:not(:empty))) { opacity: 0.5; }",
  'html body[data-preview="1"] #card .e-option.is-wrong { background: ' + SURFACE + " !important; box-shadow: none !important; }",
  'html body[data-preview="1"] #card .e-option.is-wrong .e-key { background: var(--accent); color: var(--muted-foreground); }',
  "html body #card .e-reveal, html body #card .e-reveal .prose { width: 100%; max-width: none; margin-inline: 0; text-align: left; }",
];

const NUMERIC = [
  "html body #card, html body #card > .prose:first-child { align-items: stretch; text-align: left; max-width: none; }",
  "html body #card .parts { width: 100%; margin-top: 0; gap: 14px; }",
  "html body #card .part-label { font-size: 0.844rem; }",
  `html body #card .part-input { min-height: 52px; padding: 0 16px; gap: 8px; border-radius: 12px; background: ${SURFACE}; }`,
  "html body #card .part-input:focus-within { box-shadow: inset 0 0 0 1.6px color-mix(in srgb, var(--foreground) 26%, transparent); }",
  "html body #card .part-input .e-input { min-height: 40px; padding: 0; border: 0; font-size: 1.25rem; font-weight: 620; font-variant-numeric: tabular-nums; }",
  "html body #card .part-input .e-input::placeholder { font-weight: 450; }",
  "html body #card .part-input .e-unit { font-size: 0.938rem; font-weight: 600; }",
  "html body #card .part-res { align-items: flex-start; }",
  "html body #card .ex-big { font-weight: 620; font-size: 2rem; font-variant-numeric: tabular-nums; }",
  "html body #card .e-reveal, html body #card .e-reveal .prose { width: 100%; max-width: none; margin-inline: 0; text-align: left; }",
];

const MATH = [
  "html body #card .mx { position: relative; gap: 0; }",
  // Without its label the field stands alone on its line, so the app takes it over (runtime/dock.js) and shows it
  // above the keyboard. The typeset reading is then the card's canvas.
  "html body #card .mx-lab { display: none; }",
  `html body #card .mx-preview { order: -1; display: flex; align-items: center; min-height: 76px; padding: 16px 46px 16px 18px; border-radius: 16px 16px 0 0; background: ${SURFACE}; }`,
  'html body #card .mx-preview:empty::before { content: ""; width: 1.8px; height: 24px; border-radius: 2px; background: var(--oru, var(--foreground)); animation: etude-caret 1.15s ease-in-out infinite; }',
  "@keyframes etude-caret { 0%, 48% { opacity: 1; } 52%, 100% { opacity: 0; } }",
  "@media (prefers-reduced-motion: reduce) { html body #card .mx-preview:empty::before { animation: none; } }",
  // Read aloud, but not shown: the canvas says it already.
  "html body #card .mx-reads { display: inline; font-size: 0; }",
  "html body #card .mx-expression { font-size: 1.438rem; line-height: 1.3; }",
  `html body #card .mx-field { padding: 4px 8px 4px 16px; gap: 8px; border-radius: 0 0 16px 16px; border-top: 1px solid var(--border); background: color-mix(in srgb, var(--background) 32%, ${SURFACE}); }`,
  // 16px: iOS zooms the page into a smaller field.
  "html body #card .mx-input { font: 500 1rem/1.35 var(--font-mono); letter-spacing: 0; }",
  "html body #card .mx:has([data-etude-docked]) .mx-preview { border-radius: 16px; }",
  "html body #card .mx:has([data-etude-docked]) .mx-field { position: absolute; top: 8px; right: 8px; padding: 0; border: 0; background: none; }",
  "html body #card .mx-note { margin-top: 10px; padding: 0 4px; }",
  `html body #card .mx-help { margin-top: 10px; padding: 9px 12px; border-radius: 12px; background: ${SURFACE}; font-size: 0.781rem; line-height: 1.7; }`,
  "html body #card .mx-help code { background: var(--accent); color: var(--foreground); }",
  "html body #card .mx-row { margin-top: 12px; }",
  "html body #card .mx-link { min-height: 40px; }",
  `html body #card .mx-sol { background: ${SURFACE}; }`,
];

const CLOZE = [
  "html body[data-mode] #card > .prose.cloze:first-child { font-family: var(--font-sans); font-size: 1.25rem; font-weight: 500; line-height: 1.78; letter-spacing: -0.02em; }",
  "html body[data-mode] #card > .prose.cloze.mid:first-child, html body[data-mode] #card > .prose.cloze.long:first-child { font-size: 1.15rem; font-weight: 500; line-height: 1.74; letter-spacing: -0.015em; }",
  // 16px: iOS zooms the page into a smaller field.
  `html body #card .blank .e-input { height: 32px; padding: 0 10px; margin: 0 3px; border-radius: 8px; background: ${SURFACE}; font-size: 1rem; font-weight: 560; line-height: 32px; vertical-align: baseline; }`,
  "html body #card .blank .e-input::placeholder { font-size: 1em; font-weight: 450; }",
  "html body #card .katex .blank .e-input { height: 26px; padding: 0 6px; line-height: 26px; }",
  "html body #card .czr { padding: 2px 8px; border-radius: 7px; font-size: 0.87em; }",
  `html body #card .czr.ok { background: color-mix(in srgb, ${RIGHT} 16%, ${SURFACE}); }`,
  `html body #card .czr.no { background: color-mix(in srgb, ${WRONG} 14%, ${SURFACE}); }`,
  `html body #card .czr.no b { padding: 0; background: none; color: ${RIGHT}; font-weight: 660; }`,
  'html body[data-preview="1"] #card .czr.no { background: none; padding: 0; }',
];

// The app writes and shows a long answer itself (OpenCanvasAnswer in study-shell.tsx): the card is its question.
const QUESTION_ONLY = ["html body #card .answer-box, html body #card .e-reveal { display: none !important; }"];

const BY_TYPE: Record<string, string[]> = { order: ORDER, match: MATCH, mcq: MCQ, numeric: NUMERIC, math: MATH, cloze: CLOZE };

/** The phone's stylesheet for a card of this type (null: a preview of a type with no name yet). */
export function phoneCardCss(type: string | null, questionOnly = false): string {
  const own = type && Object.hasOwn(BY_TYPE, type) ? BY_TYPE[type] : [];
  return [...BASE, ...own, ...(questionOnly ? QUESTION_ONLY : [])].join("\n");
}
