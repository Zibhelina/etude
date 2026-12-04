/**
 * BIG-O INVADERS — Retro 16-bit Japanese CRT Arcade Shoot-'Em-Up
 * Self-contained ES module for Algorithms (Big-O & Master Theorem).
 *
 * Contract: export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {})
 * Returns cleanup() that cancels RAF, timers, audio, and event listeners cleanly.
 */

const STYLE_ID = "arcade";
const CANVAS_W = 960;
const CANVAS_H = 480;
const SHIELD_Y = 368;
const TURRET_Y = 412;
const DECK_Y = 432;
const LANE_XS = [120, 360, 600, 840];
const HI_SCORE_KEY = "etude_big_o_invaders_hi_v1";

const TURRET_META = [
  { key: "1", label: "O(1)",       color: "#26e8ff", dark: "#0a4c6e", glow: "rgba(38, 232, 255, 0.55)" },
  { key: "2", label: "O(log n)",   color: "#32ffad", dark: "#0b5940", glow: "rgba(50, 255, 173, 0.55)" },
  { key: "3", label: "O(n log n)", color: "#ffbe2e", dark: "#6c4308", glow: "rgba(255, 190, 46, 0.55)" },
  { key: "4", label: "O(n²)",      color: "#ff38c8", dark: "#690c52", glow: "rgba(255, 56, 200, 0.55)" },
];

const QUESTION_BANK = [
  // O(1) — index 0
  {
    ans: 0,
    tagEn: "DATA STRUCT", tagPt: "ESTRUTURA",
    en: "Hash lookup", pt: "Busca em Hash",
    whyEn: "Hash lookup → direct bucket index via hash(k) = O(1) avg",
    whyPt: "Busca em Hash → acesso direto ao bucket via hash(k) = O(1) médio",
    hintEn: "Direct key-to-bucket jump — constant time regardless of n!",
    hintPt: "Salto direto da chave ao bucket — tempo constante para qualquer n!",
  },
  {
    ans: 0,
    tagEn: "MEMORY", tagPt: "MEMÓRIA",
    en: "Array a[i]", pt: "Vetor a[i]",
    whyEn: "Array a[i] → base address + i × element size = O(1)",
    whyPt: "Vetor a[i] → endereço base + i × tamanho do elemento = O(1)",
    hintEn: "Random-access pointer arithmetic takes 1 step!",
    hintPt: "Aritmética de ponteiro com acesso aleatório leva 1 passo!",
  },
  {
    ans: 0,
    tagEn: "DATA STRUCT", tagPt: "ESTRUTURA",
    en: "Stack pop()", pt: "Pilha pop()",
    whyEn: "Stack pop() → moves top pointer once, independent of n = O(1)",
    whyPt: "Pilha pop() → move o ponteiro do topo uma vez, sem depender de n = O(1)",
    hintEn: "Only touches the top of the stack — never scans elements!",
    hintPt: "Só mexe no topo da pilha — nunca percorre os elementos!",
  },
  {
    ans: 0,
    tagEn: "DATA STRUCT", tagPt: "ESTRUTURA",
    en: "Deque pushFront()", pt: "Deque pushFront()",
    whyEn: "Deque pushFront() → updates head pointer directly = O(1)",
    whyPt: "Deque pushFront() → atualiza o ponteiro inicial direto = O(1)",
    hintEn: "Doubly linked / ring-buffer front insertion is constant time!",
    hintPt: "Inserção na frente em deque/buffer circular é tempo constante!",
  },

  // O(log n) — index 1
  {
    ans: 1,
    tagEn: "SEARCH", tagPt: "BUSCA",
    en: "Binary search", pt: "Busca binária",
    whyEn: "Binary search → T(n) = T(n/2) + 1 → halves input = O(log n)",
    whyPt: "Busca binária → T(n) = T(n/2) + 1 → corta pela metade = O(log n)",
    hintEn: "Discards half the array every comparison!",
    hintPt: "Descarta metade do vetor a cada comparação!",
  },
  {
    ans: 1,
    tagEn: "MASTER THM", tagPt: "TEOR. MESTRE",
    en: "T(n)=T(n/2)+1", pt: "T(n)=T(n/2)+1",
    whyEn: "T(n) = T(n/2) + 1 → Master Case 2 (a=1, b=2, d=0) = O(log n)",
    whyPt: "T(n) = T(n/2) + 1 → Mestre Caso 2 (a=1, b=2, d=0) = O(log n)",
    hintEn: "Master Theorem: a=1, b=2, log₂(1)=0 matches n⁰ → Case 2!",
    hintPt: "Teorema Mestre: a=1, b=2, log₂(1)=0 bate com n⁰ → Caso 2!",
  },
  {
    ans: 1,
    tagEn: "TREE", tagPt: "ÁRVORE",
    en: "Balanced BST", pt: "ABB balanceada",
    whyEn: "Balanced BST → follows root-to-leaf height h = O(log n)",
    whyPt: "ABB balanceada → desce a altura h da árvore = O(log n)",
    hintEn: "AVL / Red-Black tree keeps height logarithmic in n!",
    hintPt: "Árvore AVL / Rubro-Negra mantém altura logarítmica em n!",
  },
  {
    ans: 1,
    tagEn: "HEAP", tagPt: "HEAP",
    en: "Heap insert()", pt: "Heap insert()",
    whyEn: "Heap insert() → sifts up along tree height = O(log n)",
    whyPt: "Heap insert() → sobe pela altura da árvore binária = O(log n)",
    hintEn: "Bubbles up at most the height of a complete binary tree!",
    hintPt: "Sobe no máximo a altura de uma árvore binária completa!",
  },
  {
    ans: 1,
    tagEn: "DIV & CONQ", tagPt: "DIV & CONQ",
    en: "Fast power xⁿ", pt: "Potência rápida xⁿ",
    whyEn: "Fast power xⁿ → repeated squaring halves exponent = O(log n)",
    whyPt: "Potência rápida xⁿ → quadratura repetida divide n por 2 = O(log n)",
    hintEn: "Each step halves the exponent n → logarithmic steps!",
    hintPt: "Cada passo divide o expoente n por 2 → passos logarítmicos!",
  },

  // O(n log n) — index 2
  {
    ans: 2,
    tagEn: "SORTING", tagPt: "ORDENAÇÃO",
    en: "Merge sort", pt: "Merge sort",
    whyEn: "Merge sort → T(n) = 2T(n/2) + n = O(n log n)",
    whyPt: "Merge sort → T(n) = 2T(n/2) + n = O(n log n)",
    hintEn: "Splits in two recursively and merges linearly at each level!",
    hintPt: "Divide em dois e faz merge linear em cada nível da árvore!",
  },
  {
    ans: 2,
    tagEn: "MASTER THM", tagPt: "TEOR. MESTRE",
    en: "T(n)=2T(n/2)+n", pt: "T(n)=2T(n/2)+n",
    whyEn: "T(n) = 2T(n/2) + n → Master Case 2 (a=2, b=2, d=1) = O(n log n)",
    whyPt: "T(n) = 2T(n/2) + n → Mestre Caso 2 (a=2, b=2, d=1) = O(n log n)",
    hintEn: "Master Theorem: log₂(2)=1 matches f(n)=n¹ → Case 2 adds log n!",
    hintPt: "Teorema Mestre: log₂(2)=1 iguala f(n)=n¹ → Caso 2 multiplica por log n!",
  },
  {
    ans: 2,
    tagEn: "SORTING", tagPt: "ORDENAÇÃO",
    en: "Heap sort", pt: "Heap sort",
    whyEn: "Heap sort → n extract-max ops × O(log n) = O(n log n)",
    whyPt: "Heap sort → n extrações do máximo × O(log n) = O(n log n)",
    hintEn: "Extracts the max n times, each heapify costs log n!",
    hintPt: "Extrai o máximo n vezes, cada heapify custa log n!",
  },
  {
    ans: 2,
    tagEn: "SORTING", tagPt: "ORDENAÇÃO",
    en: "Quicksort (avg)", pt: "Quicksort (médio)",
    whyEn: "Quicksort (avg) → balanced partitions yield T(n) = O(n log n)",
    whyPt: "Quicksort (médio) → partições equilibradas dão O(n log n)",
    hintEn: "Average-case recursive partitioning does O(n) work per log n levels!",
    hintPt: "Partições médias fazem trabalho O(n) ao longo de log n níveis!",
  },

  // O(n²) — index 3
  {
    ans: 3,
    tagEn: "LOOPS", tagPt: "LAÇOS",
    en: "All pairs (i,j)", pt: "Todos pares (i,j)",
    whyEn: "All pairs (i,j) → n(n−1)/2 nested pairs = O(n²)",
    whyPt: "Todos pares (i,j) → n(n−1)/2 pares aninhados = O(n²)",
    hintEn: "Two nested loops over n items produce ~n²/2 pairs!",
    hintPt: "Dois laços aninhados sobre n itens geram ~n²/2 pares!",
  },
  {
    ans: 3,
    tagEn: "SORTING", tagPt: "ORDENAÇÃO",
    en: "Bubble sort", pt: "Bubble sort",
    whyEn: "Bubble sort → nested adjacent swaps take O(n²)",
    whyPt: "Bubble sort → trocas adjacentes aninhadas levam O(n²)",
    hintEn: "Passes up to n times, scanning ~n elements each pass!",
    hintPt: "Faz até n passadas, varrendo ~n elementos em cada passada!",
  },
  {
    ans: 3,
    tagEn: "SORTING", tagPt: "ORDENAÇÃO",
    en: "Insertion (worst)", pt: "Insertion (pior)",
    whyEn: "Insertion (worst) → reverse-sorted input shifts ~n²/2 = O(n²)",
    whyPt: "Insertion (pior) → vetor invertido desloca ~n²/2 = O(n²)",
    hintEn: "In reverse order, element k shifts past all k−1 prior elements!",
    hintPt: "Em ordem inversa, o elemento k desloca todos os k−1 anteriores!",
  },
  {
    ans: 3,
    tagEn: "MASTER THM", tagPt: "TEOR. MESTRE",
    en: "T(n)=2T(n/2)+n²", pt: "T(n)=2T(n/2)+n²",
    whyEn: "T(n) = 2T(n/2) + n² → Master Case 3 (root n² dominates) = O(n²)",
    whyPt: "T(n) = 2T(n/2) + n² → Mestre Caso 3 (raiz n² domina) = O(n²)",
    hintEn: "Master Theorem: f(n)=n² grows faster than n^(log₂2)=n → Case 3!",
    hintPt: "Teorema Mestre: f(n)=n² cresce mais rápido que n^(log₂2)=n → Caso 3!",
  },
];

// 4 authentic 16-bit pixel-art alien/cyber-drone ship matrices (2 frames each, 11x7 or 12x7)
// Legend: '.' empty, 'H' hull main, 'L' highlight, 'D' dark armor, 'E' eye/LED, 'W' wing accent
const SHIP_SPRITES = [
  // Archetype 0: Classic Cyber-Crab Cruiser
  [
    [
      "..W.....W..",
      "...W...W...",
      "..HHHHHHH..",
      ".HHLHHHLHH.",
      "HHEHHHHHEHH",
      "HHHHHHHHHHH",
      "H.HDDDDDH.H",
    ],
    [
      "...W...W...",
      "W..W...W..W",
      "W.HHHHHHH.W",
      "HHHLHHHLHHH",
      "HHEHHHHHEHH",
      ".HHHHHHHHH.",
      "..D.D.D.D..",
    ],
  ],
  // Archetype 1: Neo-Taito Plasma Saucer
  [
    [
      "...LLLLL...",
      "..HHHHHHH..",
      ".HHHEHEHHH.",
      "HHHHHHHHHHH",
      "WDDDDDDDDDW",
      ".WW..E..WW.",
      ".....W.....",
    ],
    [
      "...LLLLL...",
      "..HHHHHHH..",
      ".HHEHHHEHH.",
      "HHHHHHHHHHH",
      "WDDDDDDDDDW",
      "..W.EEE.W..",
      "...W...W...",
    ],
  ],
  // Archetype 2: Twin-Fang Cyber Interceptor
  [
    [
      "W...LLL...W",
      "W..HHHHH..W",
      "HH.HHEHH.HH",
      "HHHHHHHHHHH",
      "HHDHHHHHDHH",
      ".H..DDD..H.",
      "W.........W",
    ],
    [
      "....LLL....",
      "W..HHHHH..W",
      "HH.HEHEH.HH",
      "HHHHHHHHHHH",
      ".HDHHHHHDH.",
      "H...DDD...H",
      ".W.......W.",
    ],
  ],
  // Archetype 3: Armored Data Dreadnought
  [
    [
      "..LLLLLLL..",
      ".HHHHHHHHH.",
      "HHHEHHHEHHH",
      "HHDHHHHHDHH",
      "HHHHHHHHHHH",
      ".WWDDDDDWW.",
      ".W.......W.",
    ],
    [
      "..LLLLLLL..",
      ".HHHHHHHHH.",
      "HHEHHHHHEHH",
      "HHDHHHHHDHH",
      "HHHHHHHHHHH",
      "WW.DDDDD.WW",
      "W...W.W...W",
    ],
  ],
];

// Hull color palettes (rotated independently of answer so players never color-cheat!)
const SHIP_PALETTES = [
  { H: "#7d6bff", L: "#c7c0ff", D: "#38288a", E: "#26e8ff", W: "#ff38c8" },
  { H: "#22b8e6", L: "#a6f4ff", D: "#114b7a", E: "#ffbe2e", W: "#ff48b0" },
  { H: "#d946b8", L: "#ffb3ef", D: "#6e1664", E: "#32ffad", W: "#26e8ff" },
  { H: "#5c85ff", L: "#b8d0ff", D: "#26388c", E: "#ff5c7c", W: "#ffbe2e" },
];

const CSS = `
.gm-arcade-root {
  --arc-bg: #070614;
  --arc-bezel: #121026;
  --arc-bezel-hi: #27234d;
  --arc-cyan: #26e8ff;
  --arc-mint: #32ffad;
  --arc-amber: #ffbe2e;
  --arc-pink: #ff38c8;
  --arc-red: #ff3b5c;
  --arc-ink: #f4f7ff;
  --arc-muted: #98a2cc;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  font-family: "JetBrains Mono", "SF Mono", "Fira Code", ui-monospace, Menlo, Consolas, monospace;
  color: var(--arc-ink);
  user-select: none;
  -webkit-user-select: none;
}

.gm-arcade-root *,
.gm-arcade-root *::before,
.gm-arcade-root *::after {
  box-sizing: border-box;
}

.gm-arcade-root .gm-arc-cabinet {
  position: relative;
  width: 100%;
  background: linear-gradient(180deg, #171530 0%, #0d0b1e 48%, #090816 100%);
  border: 2px solid #2b2756;
  border-radius: 14px;
  padding: 6px;
  box-shadow:
    0 18px 42px rgba(3, 2, 14, 0.72),
    inset 0 1px 0 rgba(162, 184, 255, 0.22),
    inset 0 -2px 0 rgba(0, 0, 0, 0.65),
    0 0 0 1px rgba(38, 232, 255, 0.14);
  overflow: hidden;
}

/* Subtle neon arcade cabinet accent stripe along top rim */
.gm-arcade-root .gm-arc-cabinet::before {
  content: "";
  position: absolute;
  top: 0;
  left: 16px;
  right: 16px;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--arc-cyan) 22%, var(--arc-pink) 78%, transparent);
  opacity: 0.85;
  pointer-events: none;
}

/* TOP ARCADE LED HUD BAR */
.gm-arcade-root .gm-arc-hud {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px 7px;
  min-height: 36px;
  background: linear-gradient(180deg, #0b091c 0%, #070612 100%);
  border: 1px solid #23204a;
  border-bottom: none;
  border-radius: 9px 9px 0 0;
}

.gm-arcade-root .gm-arc-hud-left,
.gm-arcade-root .gm-arc-hud-center,
.gm-arcade-root .gm-arc-hud-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.gm-arcade-root .gm-arc-stat {
  display: flex;
  align-items: baseline;
  gap: 5px;
  line-height: 1;
}

.gm-arcade-root .gm-arc-stat-lbl {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.11em;
  color: #7d86b8;
  text-transform: uppercase;
}

.gm-arcade-root .gm-arc-stat-val {
  font-size: 14px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.06em;
  color: var(--arc-cyan);
  text-shadow: 0 0 8px rgba(38, 232, 255, 0.5);
}

.gm-arcade-root .gm-arc-stat-val.is-hi {
  color: var(--arc-amber);
  text-shadow: 0 0 8px rgba(255, 190, 46, 0.4);
}

.gm-arcade-root .gm-arc-stat-val.is-wave {
  color: var(--arc-mint);
  text-shadow: 0 0 8px rgba(50, 255, 173, 0.45);
}

/* Combo Pill + Energy Bar */
.gm-arcade-root .gm-arc-combo {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 5px;
  background: rgba(18, 15, 42, 0.92);
  border: 1px solid #2b2758;
  transition: border-color 140ms ease, box-shadow 140ms ease, transform 120ms ease;
}

.gm-arcade-root .gm-arc-combo.is-hot {
  border-color: var(--arc-amber);
  box-shadow: 0 0 12px rgba(255, 190, 46, 0.38);
}

.gm-arcade-root .gm-arc-combo.is-blazing {
  border-color: var(--arc-pink);
  box-shadow: 0 0 14px rgba(255, 56, 200, 0.5);
}

.gm-arcade-root .gm-arc-combo-txt {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.06em;
  color: #d6dcff;
  font-variant-numeric: tabular-nums;
}

.gm-arcade-root .gm-arc-combo.is-hot .gm-arc-combo-txt {
  color: var(--arc-amber);
}

.gm-arcade-root .gm-arc-combo.is-blazing .gm-arc-combo-txt {
  color: #ff7ae0;
}

.gm-arcade-root .gm-arc-combo-bar {
  width: 36px;
  height: 5px;
  border-radius: 2px;
  background: #171433;
  overflow: hidden;
  border: 1px solid #2a2654;
}

.gm-arcade-root .gm-arc-combo-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, var(--arc-cyan), var(--arc-amber), var(--arc-pink));
  transition: width 160ms ease;
}

/* Hearts */
.gm-arcade-root .gm-arc-hearts {
  display: flex;
  align-items: center;
  gap: 4px;
}

.gm-arcade-root .gm-arc-heart {
  width: 15px;
  height: 14px;
  display: block;
  filter: drop-shadow(0 0 5px rgba(255, 59, 92, 0.72));
  transition: transform 180ms ease, opacity 200ms ease, filter 200ms ease;
}

.gm-arcade-root .gm-arc-heart.is-lost {
  opacity: 0.22;
  filter: grayscale(1);
  transform: scale(0.86);
}

/* Tiny Cabinet Icon Buttons */
.gm-arcade-root .gm-arc-actions {
  display: flex;
  align-items: center;
  gap: 5px;
}

.gm-arcade-root .gm-arc-icon-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 24px;
  padding: 0;
  border-radius: 5px;
  border: 1px solid #302c5f;
  background: linear-gradient(180deg, #1b183a 0%, #100e26 100%);
  color: #b8c2f0;
  cursor: pointer;
  transition: border-color 120ms ease, color 120ms ease, transform 80ms ease, box-shadow 120ms ease;
}

.gm-arcade-root .gm-arc-icon-btn:hover {
  border-color: var(--arc-cyan);
  color: var(--arc-cyan);
  box-shadow: 0 0 8px rgba(38, 232, 255, 0.28);
}

.gm-arcade-root .gm-arc-icon-btn:active {
  transform: translateY(1px);
}

.gm-arcade-root .gm-arc-icon-btn.is-muted {
  color: #6a7199;
  border-color: #252248;
}

/* MAIN CRT SCREEN FRAME */
.gm-arcade-root .gm-arc-crt {
  position: relative;
  width: 100%;
  aspect-ratio: 2 / 1;
  background: #06041b;
  border: 2px solid #24214d;
  border-radius: 4px;
  overflow: hidden;
  box-shadow:
    inset 0 0 28px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(38, 232, 255, 0.14);
}

.gm-arcade-root .gm-arc-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: crosshair;
  touch-action: manipulation;
}

/* Subtle CRT scanlines + glass vignette overlay */
.gm-arcade-root .gm-arc-scanlines {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    repeating-linear-gradient(
      0deg,
      rgba(0, 0, 0, 0.15) 0px,
      rgba(0, 0, 0, 0.15) 1px,
      transparent 1px,
      transparent 3px
    ),
    radial-gradient(ellipse at 50% 42%, transparent 62%, rgba(2, 1, 10, 0.42) 100%);
  z-index: 2;
}

/* Faint top CRT glass sheen */
.gm-arcade-root .gm-arc-scanlines::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(165, 225, 255, 0.045) 0%, transparent 18%);
}

/* 4 TURRET PEDESTAL TRIGGER DECK (overlaid along bottom deck on desktop) */
.gm-arcade-root .gm-arc-deck {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 10.6%;
  min-height: 36px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 4px 10px 5px;
  background: linear-gradient(180deg, rgba(8, 7, 22, 0.68) 0%, rgba(7, 6, 18, 0.96) 100%);
  border-top: 1px solid rgba(114, 128, 220, 0.28);
  z-index: 4;
}

.gm-arcade-root .gm-arc-fire-btn {
  appearance: none;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1.5px solid color-mix(in srgb, var(--btn-c) 52%, #1d1a3d);
  background: linear-gradient(180deg, rgba(22, 20, 48, 0.92) 0%, rgba(11, 10, 28, 0.98) 100%);
  color: #f4f8ff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.02em;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 2px 0 rgba(0, 0, 0, 0.72),
    0 0 10px color-mix(in srgb, var(--btn-c) 18%, transparent);
  transition: transform 65ms ease, box-shadow 110ms ease, border-color 110ms ease, background 110ms ease;
  touch-action: manipulation;
}

.gm-arcade-root .gm-arc-fire-btn:hover,
.gm-arcade-root .gm-arc-fire-btn.is-aim {
  border-color: var(--btn-c);
  background: linear-gradient(180deg, color-mix(in srgb, var(--btn-c) 22%, #161436) 0%, rgba(12, 10, 30, 0.98) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    0 0 14px color-mix(in srgb, var(--btn-c) 46%, transparent);
}

.gm-arcade-root .gm-arc-fire-btn:active,
.gm-arcade-root .gm-arc-fire-btn.is-firing {
  transform: translateY(2px);
  border-color: #ffffff;
  box-shadow:
    0 0 18px var(--btn-c),
    inset 0 0 10px color-mix(in srgb, var(--btn-c) 45%, transparent);
}

.gm-arcade-root .gm-arc-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  height: 19px;
  padding: 0 4px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 900;
  color: #070614;
  background: var(--btn-c);
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.45);
  line-height: 1;
}

.gm-arcade-root .gm-arc-btn-lbl {
  white-space: nowrap;
  color: #f6f9ff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}

/* GAME OVER OVERLAY */
.gm-arcade-root .gm-arc-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
  background: radial-gradient(circle at 50% 45%, rgba(14, 9, 36, 0.88) 0%, rgba(5, 4, 15, 0.94) 100%);
  backdrop-filter: blur(2px);
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms ease;
}

.gm-arcade-root .gm-arc-overlay.is-open {
  opacity: 1;
  pointer-events: auto;
}

.gm-arcade-root .gm-arc-over-title {
  font-size: clamp(22px, 4vw, 34px);
  font-weight: 900;
  letter-spacing: 0.14em;
  color: #ff446e;
  text-shadow: 0 0 18px rgba(255, 56, 108, 0.72), 0 3px 0 #3f071c;
  text-transform: uppercase;
  line-height: 1.05;
}

.gm-arcade-root .gm-arc-over-stats {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 8px 16px;
  border-radius: 7px;
  background: rgba(14, 12, 34, 0.92);
  border: 1px solid #35306b;
  font-size: 13px;
  font-weight: 800;
}

.gm-arcade-root .gm-arc-over-stats b {
  color: var(--arc-cyan);
  margin-left: 5px;
}

.gm-arcade-root .gm-arc-over-stats .is-hi {
  color: var(--arc-amber);
}

.gm-arcade-root .gm-arc-over-new {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.14em;
  color: var(--arc-amber);
  text-shadow: 0 0 10px rgba(255, 190, 46, 0.7);
  min-height: 15px;
}

.gm-arcade-root .gm-arc-coin-btn {
  appearance: none;
  margin-top: 2px;
  padding: 10px 22px;
  border-radius: 6px;
  border: 2px solid var(--arc-cyan);
  background: linear-gradient(180deg, #163d66 0%, #0b1c3b 100%);
  color: #ffffff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 0 18px rgba(38, 232, 255, 0.45), 0 3px 0 #071124;
  transition: transform 80ms ease, box-shadow 140ms ease, background 140ms ease;
}

.gm-arcade-root .gm-arc-coin-btn:hover {
  background: linear-gradient(180deg, #1d578c 0%, #102a54 100%);
  box-shadow: 0 0 24px rgba(38, 232, 255, 0.72), 0 3px 0 #071124;
}

.gm-arcade-root .gm-arc-coin-btn:active {
  transform: translateY(2px);
}

/* TACTICAL DEBRIEF STRIP */
.gm-arcade-root .gm-arc-debrief {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 5px;
  padding: 6px 10px;
  min-height: 32px;
  border-radius: 0 0 8px 8px;
  background: linear-gradient(180deg, #0b0a1d 0%, #070614 100%);
  border: 1px solid #221f48;
  font-size: 12px;
  line-height: 1.3;
  overflow: hidden;
}

.gm-arcade-root .gm-arc-debrief-tag {
  flex: 0 0 auto;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  background: rgba(38, 232, 255, 0.14);
  color: var(--arc-cyan);
  border: 1px solid rgba(38, 232, 255, 0.35);
}

.gm-arcade-root .gm-arc-debrief.is-hit .gm-arc-debrief-tag {
  background: rgba(50, 255, 173, 0.14);
  color: var(--arc-mint);
  border-color: rgba(50, 255, 173, 0.42);
}

.gm-arcade-root .gm-arc-debrief.is-miss .gm-arc-debrief-tag {
  background: rgba(255, 59, 92, 0.16);
  color: #ff6b86;
  border-color: rgba(255, 59, 92, 0.45);
}

.gm-arcade-root .gm-arc-debrief-txt {
  flex: 1 1 auto;
  min-width: 0;
  color: #d7e0ff;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* RESPONSIVE MOBILE CABINET (<= 560px) */
@media (max-width: 560px) {
  .gm-arcade-root .gm-arc-cabinet {
    padding: 5px;
    border-radius: 11px;
  }

  .gm-arcade-root .gm-arc-hud {
    padding: 5px 7px;
    gap: 6px;
    flex-wrap: nowrap;
  }

  .gm-arcade-root .gm-arc-hud-left,
  .gm-arcade-root .gm-arc-hud-center,
  .gm-arcade-root .gm-arc-hud-right {
    gap: 6px;
  }

  .gm-arcade-root .gm-arc-stat-hi,
  .gm-arcade-root .gm-arc-combo-bar {
    display: none;
  }

  .gm-arcade-root .gm-arc-stat-lbl {
    font-size: 8.5px;
  }

  .gm-arcade-root .gm-arc-stat-val {
    font-size: 12px;
  }

  .gm-arcade-root .gm-arc-combo {
    padding: 2px 6px;
  }

  .gm-arcade-root .gm-arc-combo-txt {
    font-size: 10.5px;
  }

  .gm-arcade-root .gm-arc-heart {
    width: 12px;
    height: 11px;
  }

  .gm-arcade-root .gm-arc-icon-btn {
    width: 24px;
    height: 22px;
  }

  /* Dock turret buttons cleanly below the CRT screen as a tactile 2x2 arcade pad */
  .gm-arcade-root .gm-arc-deck {
    position: relative;
    height: auto;
    min-height: 0;
    grid-template-columns: repeat(2, 1fr);
    gap: 7px;
    padding: 8px 2px 3px;
    background: transparent;
    border-top: none;
  }

  .gm-arcade-root .gm-arc-fire-btn {
    min-height: 44px;
    font-size: 13.5px;
    border-radius: 7px;
    justify-content: flex-start;
    padding: 0 12px;
    gap: 9px;
  }

  .gm-arcade-root .gm-arc-debrief {
    margin-top: 6px;
    padding: 7px 8px;
    font-size: 11px;
    align-items: flex-start;
  }

  .gm-arcade-root .gm-arc-debrief-txt {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
  }

  .gm-arcade-root .gm-arc-over-stats {
    gap: 12px;
    font-size: 11.5px;
    padding: 6px 12px;
  }
}
`;

function injectStylesOnce() {
  if (document.querySelector(`style[data-gm="${STYLE_ID}"]`)) return;
  const style = document.createElement("style");
  style.dataset.gm = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function readHiScore() {
  try {
    const v = parseInt(localStorage.getItem(HI_SCORE_KEY) || "0", 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

function writeHiScore(score) {
  try {
    localStorage.setItem(HI_SCORE_KEY, String(score));
  } catch {
    // ignore storage errors in private browsing
  }
}

function heartSVG() {
  // Crisp 8-bit pixel heart
  return `<svg class="gm-arc-heart" viewBox="0 0 11 10" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#ff3b5c" d="M2 0h2v1h1v1h1V1h1V0h2v1h1v1h1v3h-1v1H9v1H8v1H7v1H6v1H5V9H4V8H3V7H2V6H1V5H0V2h1V1h1z"/>
    <path fill="#ff9eb0" d="M2 1h1v1H2zM1 2h1v2H1z"/>
    <path fill="#b80f36" d="M9 3h1v2H9zM8 5h1v1H8zM7 6h1v1H7zM6 7h1v1H6zM5 8h1v1H5z"/>
  </svg>`;
}

function speakerSVG(muted) {
  if (muted) {
    return `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 6h3l4-3v10L5 10H2V6z" fill="currentColor"/>
      <path d="M11 5.5l4 5M15 5.5l-4 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>
    </svg>`;
  }
  return `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M2 6h3l4-3v10L5 10H2V6z" fill="currentColor"/>
    <path d="M11.2 5.2a3.8 3.8 0 010 5.6M13.2 3.2a6.4 6.4 0 010 9.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>
  </svg>`;
}

function resetSVG() {
  return `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M13 8a5 5 0 11-1.35-3.42" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>
    <path d="M13 2.5v3.3H9.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>
  </svg>`;
}

/**
 * Quiet, crisp 8-bit chiptune Web Audio synthesizer.
 * Lazily unlocked on first user interaction.
 */
function createAudioEngine() {
  let ctx = null;
  let muted = false;
  let noiseBuf = null;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      // Pre-bake short white noise buffer for crunchy arcade explosions
      const len = Math.floor(ctx.sampleRate * 0.25);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        // Quantized 4-bit-ish LFSR crunch feel
        data[i] = Math.round((Math.random() * 2 - 1) * 4) / 4;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playLaser(turretIdx) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "square";
    const baseF = 760 + turretIdx * 95;
    osc.frequency.setValueAtTime(baseF, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.11);
    g.gain.setValueAtTime(0.065, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.115);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  function playExplosion(combo) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;

    // 1. Crunchy bandpass noise burst
    if (noiseBuf) {
      const src = c.createBufferSource();
      src.buffer = noiseBuf;
      const filter = c.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.18);
      filter.Q.value = 1.4;
      const ng = c.createGain();
      ng.gain.setValueAtTime(0.08, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(c.destination);
      src.start(now);
      src.stop(now + 0.21);
    }

    // 2. Low arcade punch boom
    const sub = c.createOscillator();
    const sg = c.createGain();
    sub.type = "triangle";
    sub.frequency.setValueAtTime(155, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    sg.gain.setValueAtTime(0.085, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    sub.connect(sg);
    sg.connect(c.destination);
    sub.start(now);
    sub.stop(now + 0.18);

    // 3. Rising combo arpeggio chime
    const rootSemi = Math.min(combo - 1, 7) * 2;
    const baseHz = 523.25 * Math.pow(2, rootSemi / 12);
    const notes = combo >= 3 ? [1, 1.25, 1.5, 2] : [1, 1.25, 1.5];
    notes.forEach((mult, i) => {
      const o = c.createOscillator();
      const og = c.createGain();
      const t = now + 0.03 + i * 0.038;
      o.type = "square";
      o.frequency.setValueAtTime(baseHz * mult, t);
      og.gain.setValueAtTime(0.045, t);
      og.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);
      o.connect(og);
      og.connect(c.destination);
      o.start(t);
      o.stop(t + 0.08);
    });
  }

  function playMiss() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [142, 150].forEach((f) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f, now);
      o.frequency.setValueAtTime(f * 0.72, now + 0.08);
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
      o.connect(g);
      g.connect(c.destination);
      o.start(now);
      o.stop(now + 0.2);
    });
  }

  function playWaveUp() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      const t = now + i * 0.06;
      o.type = "square";
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.055, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + 0.12);
    });
  }

  function playGameOver() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const freqs = [392, 370, 349.23, 293.66];
    freqs.forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      const t = now + i * 0.12;
      o.type = "square";
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.055, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + 0.15);
    });
  }

  return {
    isMuted: () => muted,
    toggleMute: () => {
      muted = !muted;
      return muted;
    },
    playLaser,
    playExplosion,
    playMiss,
    playWaveUp,
    playGameOver,
    destroy: () => {
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
      noiseBuf = null;
    },
  };
}

export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  injectStylesOnce();

  const T = pt
    ? {
        score: "PONTOS",
        hi: "REC",
        wave: "ONDA",
        combo: "COMBO",
        readyTag: "PRONTO",
        readyMsg: "Pressione 1–4 ou clique numa torre para abater o invasor Big-O!",
        hitTag: "ABATIDO",
        missTag: "DESVIADO",
        breachTag: "ESCUDO!",
        waveBanner: (w) => `ONDA ${String(w).padStart(2, "0")} · VELOCIDADE +`,
        gameOver: "FIM DE JOGO",
        finalScore: "PONTOS",
        hiScore: "RECORDE",
        newHi: "★ NOVO RECORDE! ★",
        playAgain: "INSERIR FICHA / JOGAR",
        muteAria: "Silenciar ou ativar som",
        resetAria: "Reiniciar jogo",
        deflectFloat: "ESCUDO!",
        breachFloat: "IMPACTO!",
        lockHint: "ALVO TRAVADO · TECLAS 1–4",
      }
    : {
        score: "SCORE",
        hi: "HI",
        wave: "WAVE",
        combo: "COMBO",
        readyTag: "READY",
        readyMsg: "Press 1–4 or click any plasma turret to blast the descending Big-O invader!",
        hitTag: "KILL",
        missTag: "RICOCHET",
        breachTag: "BREACH!",
        waveBanner: (w) => `WAVE ${String(w).padStart(2, "0")} · SPEED UP!`,
        gameOver: "GAME OVER",
        finalScore: "SCORE",
        hiScore: "HIGH SCORE",
        newHi: "★ NEW HIGH SCORE! ★",
        playAgain: "INSERT COIN · PLAY AGAIN",
        muteAria: "Toggle sound effects",
        resetAria: "Restart arcade game",
        deflectFloat: "SHIELDED!",
        breachFloat: "BREACH!",
        lockHint: "TARGET LOCKED · KEYS 1–4",
      };

  const audio = createAudioEngine();

  // Build Cabinet DOM
  container.innerHTML = "";
  const root = document.createElement("div");
  root.className = "gm-arcade-root";
  root.innerHTML = `
    <div class="gm-arc-cabinet">
      <div class="gm-arc-hud">
        <div class="gm-arc-hud-left">
          <div class="gm-arc-stat">
            <span class="gm-arc-stat-lbl">${T.score}</span>
            <span class="gm-arc-stat-val" data-el="score">00000</span>
          </div>
          <div class="gm-arc-stat gm-arc-stat-hi">
            <span class="gm-arc-stat-lbl">${T.hi}</span>
            <span class="gm-arc-stat-val is-hi" data-el="hi">00000</span>
          </div>
          <div class="gm-arc-stat">
            <span class="gm-arc-stat-lbl">${T.wave}</span>
            <span class="gm-arc-stat-val is-wave" data-el="wave">01</span>
          </div>
        </div>
        <div class="gm-arc-hud-center">
          <div class="gm-arc-combo" data-el="comboBox">
            <span class="gm-arc-combo-txt" data-el="comboTxt">×1</span>
            <div class="gm-arc-combo-bar"><div class="gm-arc-combo-fill" data-el="comboFill"></div></div>
          </div>
        </div>
        <div class="gm-arc-hud-right">
          <div class="gm-arc-hearts" data-el="hearts" aria-label="Lives">
            ${heartSVG()}${heartSVG()}${heartSVG()}
          </div>
          <div class="gm-arc-actions">
            <button type="button" class="gm-arc-icon-btn" data-el="muteBtn" aria-label="${T.muteAria}" title="${T.muteAria}">${speakerSVG(false)}</button>
            <button type="button" class="gm-arc-icon-btn" data-el="resetBtn" aria-label="${T.resetAria}" title="${T.resetAria}">${resetSVG()}</button>
          </div>
        </div>
      </div>

      <div class="gm-arc-crt" data-el="crt">
        <canvas class="gm-arc-canvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="gm-arc-scanlines"></div>
        <div class="gm-arc-overlay" data-el="overlay">
          <div class="gm-arc-over-title">${T.gameOver}</div>
          <div class="gm-arc-over-stats">
            <span>${T.finalScore}<b data-el="overScore">00000</b></span>
            <span>${T.hiScore}<b class="is-hi" data-el="overHi">00000</b></span>
          </div>
          <div class="gm-arc-over-new" data-el="overNew"></div>
          <button type="button" class="gm-arc-coin-btn" data-el="coinBtn">${T.playAgain}</button>
        </div>
      </div>

      <div class="gm-arc-deck" data-el="deck">
        ${TURRET_META.map(
          (t, idx) => `
          <button type="button" class="gm-arc-fire-btn" data-turret="${idx}" style="--btn-c:${t.color}">
            <span class="gm-arc-keycap">${t.key}</span>
            <span class="gm-arc-btn-lbl">${t.label}</span>
          </button>`
        ).join("")}
      </div>

      <div class="gm-arc-debrief" data-el="debrief">
        <span class="gm-arc-debrief-tag" data-el="debriefTag">${T.readyTag}</span>
        <span class="gm-arc-debrief-txt" data-el="debriefTxt">${T.readyMsg}</span>
      </div>
    </div>
  `;
  container.appendChild(root);

  const crtEl = root.querySelector('[data-el="crt"]');
  const deckEl = root.querySelector('[data-el="deck"]');
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");

  const elScore = root.querySelector('[data-el="score"]');
  const elHi = root.querySelector('[data-el="hi"]');
  const elWave = root.querySelector('[data-el="wave"]');
  const elComboBox = root.querySelector('[data-el="comboBox"]');
  const elComboTxt = root.querySelector('[data-el="comboTxt"]');
  const elComboFill = root.querySelector('[data-el="comboFill"]');
  const elHearts = Array.from(root.querySelectorAll(".gm-arc-heart"));
  const elMuteBtn = root.querySelector('[data-el="muteBtn"]');
  const elResetBtn = root.querySelector('[data-el="resetBtn"]');
  const elOverlay = root.querySelector('[data-el="overlay"]');
  const elOverScore = root.querySelector('[data-el="overScore"]');
  const elOverHi = root.querySelector('[data-el="overHi"]');
  const elOverNew = root.querySelector('[data-el="overNew"]');
  const elCoinBtn = root.querySelector('[data-el="coinBtn"]');
  const elDebrief = root.querySelector('[data-el="debrief"]');
  const elDebriefTag = root.querySelector('[data-el="debriefTag"]');
  const elDebriefTxt = root.querySelector('[data-el="debriefTxt"]');
  const fireButtons = Array.from(root.querySelectorAll(".gm-arc-fire-btn"));

  // Responsive placement: on desktop (>560px), mount deck inside CRT bottom; on mobile, dock right under CRT
  function syncDeckMount() {
    const narrow = root.clientWidth > 0 && root.clientWidth <= 560;
    if (narrow) {
      if (deckEl.parentElement === crtEl) {
        crtEl.insertAdjacentElement("afterend", deckEl);
      }
    } else {
      if (deckEl.parentElement !== crtEl) {
        crtEl.appendChild(deckEl);
      }
    }
  }
  syncDeckMount();

  // Load real pixel-art background
  const bgImg = new Image();
  let bgLoaded = false;
  bgImg.onload = () => {
    bgLoaded = true;
  };
  const cleanBase = assetBase.endsWith("/") ? assetBase : assetBase + "/";
  bgImg.src = `${cleanBase}arcade-bg.webp`;

  // Twinkling parallax starfield layered over space void
  const stars = Array.from({ length: 44 }, (_, i) => ({
    x: (i * 97.3) % CANVAS_W,
    y: 12 + ((i * 53.7) % (SHIELD_Y - 40)),
    size: i % 5 === 0 ? 3 : 2,
    phase: i * 0.9,
    speed: 1.4 + (i % 4) * 0.7,
    drift: 4 + (i % 3) * 4,
    color: i % 7 === 0 ? "#8cf6ff" : i % 11 === 0 ? "#ff9be9" : "#dce6ff",
  }));

  // Game State
  let hiScore = readHiScore();
  let score = 0;
  let wave = 1;
  let kills = 0;
  let combo = 0;
  let lives = 3;
  let gameOver = false;
  let hasInteracted = false; // Idle grace patrol until first shot so game never dies offscreen
  let hoverLane = -1;
  let elapsed = 0;
  let hitStopTimer = 0;
  let shakeMag = 0;
  let shieldFlash = 0; // Red crack flash intensity 0..1
  let shieldCrackX = CANVAS_W / 2;
  let waveBannerText = "";
  let waveBannerTimer = 0;
  let lastQuestionIdx = -1;
  let deckBag = [];

  // Entities
  let invaders = [];
  let bolts = [];
  let particles = [];
  let shockwaves = [];
  let popups = [];

  // 4 physical turrets
  const turrets = TURRET_META.map((m, idx) => ({
    idx,
    x: LANE_XS[idx],
    y: TURRET_Y,
    angle: -Math.PI / 2,
    recoil: 0,
    muzzle: 0,
    flashBtnTimer: 0,
  }));

  let nextInvaderId = 1;
  const timers = new Set();

  function setSafeTimeout(fn, ms) {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function formatNum(n, digits = 5) {
    return String(Math.max(0, Math.floor(n))).padStart(digits, "0");
  }

  function updateHUD() {
    elScore.textContent = formatNum(score, 5);
    elHi.textContent = formatNum(Math.max(hiScore, score), 5);
    elWave.textContent = formatNum(wave, 2);

    const mult = Math.min(8, Math.max(1, combo === 0 ? 1 : 1 + Math.floor(combo / 2)));
    elComboTxt.textContent = combo >= 2 ? `×${mult} · ${combo}` : `×1`;
    const pct = Math.min(100, (combo / 10) * 100);
    elComboFill.style.width = `${pct}%`;
    elComboBox.classList.toggle("is-hot", combo >= 3 && combo < 6);
    elComboBox.classList.toggle("is-blazing", combo >= 6);

    elHearts.forEach((h, i) => {
      h.classList.toggle("is-lost", i >= lives);
    });
  }

  function setDebrief(mode, tag, msg) {
    elDebrief.classList.remove("is-hit", "is-miss");
    if (mode === "hit") elDebrief.classList.add("is-hit");
    if (mode === "miss") elDebrief.classList.add("is-miss");
    elDebriefTag.textContent = tag;
    elDebriefTxt.textContent = msg;
  }

  function nextQuestion(isFirst = false) {
    if (isFirst) {
      // Iconic, unmistakable opener (Binary search or Merge sort or Hash lookup)
      const openers = [4, 9, 0];
      const pick = openers[Math.floor(Math.random() * openers.length)];
      lastQuestionIdx = pick;
      return QUESTION_BANK[pick];
    }
    if (deckBag.length === 0) {
      deckBag = QUESTION_BANK.map((_, i) => i);
      for (let i = deckBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deckBag[i], deckBag[j]] = [deckBag[j], deckBag[i]];
      }
      if (deckBag[deckBag.length - 1] === lastQuestionIdx && deckBag.length > 1) {
        [deckBag[0], deckBag[deckBag.length - 1]] = [deckBag[deckBag.length - 1], deckBag[0]];
      }
    }
    const idx = deckBag.pop();
    lastQuestionIdx = idx;
    return QUESTION_BANK[idx];
  }

  function spawnInvader(isFirst = false) {
    const q = nextQuestion(isFirst);
    const spriteIdx = Math.floor(Math.random() * SHIP_SPRITES.length);
    const palIdx = Math.floor(Math.random() * SHIP_PALETTES.length);
    // Keep horizontal position well inside safe margin so badge never clips edges
    let x = isFirst ? CANVAS_W * 0.5 : 195 + Math.random() * (CANVAS_W - 390);
    // Avoid overlapping an existing invader horizontally if possible
    if (invaders.length > 0) {
      const other = invaders[0];
      x = other.x < CANVAS_W * 0.5
        ? 560 + Math.random() * 200
        : 200 + Math.random() * 200;
    }

    const baseSpeed = Math.min(78, 34 + (wave - 1) * 7.5);
    invaders.push({
      id: nextInvaderId++,
      q,
      spriteIdx,
      palIdx,
      x,
      anchorX: x,
      y: isFirst ? 112 : -44,
      vy: baseSpeed,
      swayAmp: isFirst ? 44 : 26 + Math.random() * 28,
      swayFreq: 0.75 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      shieldFlash: 0,
      wrongCount: 0,
      dying: false,
      dead: false,
    });
  }

  function getLockedInvader() {
    const alive = invaders.filter((inv) => !inv.dying && !inv.dead);
    if (alive.length === 0) return null;
    alive.sort((a, b) => b.y - a.y);
    return alive[0];
  }

  function triggerGameOver() {
    gameOver = true;
    let isNewHi = false;
    if (score > hiScore) {
      hiScore = score;
      writeHiScore(hiScore);
      isNewHi = true;
    }
    updateHUD();
    audio.playGameOver();
    elOverScore.textContent = formatNum(score, 5);
    elOverHi.textContent = formatNum(hiScore, 5);
    elOverNew.textContent = isNewHi && score > 0 ? T.newHi : "";
    elOverlay.classList.add("is-open");
  }

  function resetGame() {
    score = 0;
    wave = 1;
    kills = 0;
    combo = 0;
    lives = 3;
    gameOver = false;
    hasInteracted = false;
    hitStopTimer = 0;
    shakeMag = 0;
    shieldFlash = 0;
    waveBannerTimer = 0;
    invaders = [];
    bolts = [];
    particles = [];
    shockwaves = [];
    popups = [];
    deckBag = [];
    elOverlay.classList.remove("is-open");
    setDebrief("ready", T.readyTag, T.readyMsg);
    spawnInvader(true);
    updateHUD();
  }

  function spawnExplosion(x, y, primaryColor, hullColor) {
    // Multi-ring shockwaves
    shockwaves.push({ x, y, r: 10, maxR: 92, color: primaryColor, alpha: 1, width: 4.5 });
    shockwaves.push({ x, y, r: 4, maxR: 60, color: "#ffffff", alpha: 0.95, width: 3 });

    // 30 chunky pixel-square debris particles
    const palette = [primaryColor, "#ffffff", hullColor, "#ffbe2e", "#ff38c8"];
    for (let i = 0; i < 30; i++) {
      const ang = (Math.PI * 2 * i) / 30 + (Math.random() - 0.5) * 0.25;
      const spd = 95 + Math.random() * 290;
      particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: i % 3 === 0 ? 7 : i % 2 === 0 ? 5 : 4,
        color: palette[i % palette.length],
        life: 0.42 + Math.random() * 0.36,
        maxLife: 0.78,
        gravity: 340,
      });
    }
  }

  function spawnRicochetSparks(x, y, color) {
    for (let i = 0; i < 14; i++) {
      const ang = Math.PI * 0.15 + Math.random() * Math.PI * 0.7;
      const spd = 120 + Math.random() * 220;
      particles.push({
        x,
        y: y + 18,
        vx: (Math.random() < 0.5 ? -1 : 1) * Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.7,
        size: 4,
        color: i % 2 === 0 ? "#ff5c7c" : color,
        life: 0.25 + Math.random() * 0.2,
        maxLife: 0.45,
        gravity: 260,
      });
    }
  }

  function fireTurret(turretIdx) {
    if (gameOver) return;
    if (turretIdx < 0 || turretIdx > 3) return;
    hasInteracted = true;

    const target = getLockedInvader();
    const turret = turrets[turretIdx];
    const meta = TURRET_META[turretIdx];

    // Visual button pulse
    turret.flashBtnTimer = 0.13;
    const btn = fireButtons[turretIdx];
    if (btn) {
      btn.classList.add("is-firing");
      setSafeTimeout(() => btn.classList.remove("is-firing"), 130);
    }

    const aimX = target ? target.x : turret.x;
    const aimY = target ? target.y : 80;
    const angle = Math.atan2(aimY - turret.y, aimX - turret.x);
    turret.angle = angle;
    turret.recoil = 14;
    turret.muzzle = 1.0;

    // Muzzle spark burst
    const tipX = turret.x + Math.cos(angle) * 30;
    const tipY = turret.y + Math.sin(angle) * 30;
    for (let i = 0; i < 7; i++) {
      const spread = angle + (Math.random() - 0.5) * 0.65;
      const spd = 90 + Math.random() * 140;
      particles.push({
        x: tipX,
        y: tipY,
        vx: Math.cos(spread) * spd,
        vy: Math.sin(spread) * spd,
        size: 3,
        color: i % 2 === 0 ? "#ffffff" : meta.color,
        life: 0.14 + Math.random() * 0.1,
        maxLife: 0.24,
        gravity: 0,
      });
    }

    audio.playLaser(turretIdx);

    bolts.push({
      x: tipX,
      y: tipY,
      prevX: tipX,
      prevY: tipY,
      tx: aimX,
      ty: aimY,
      targetId: target ? target.id : null,
      turretIdx,
      color: meta.color,
      speed: 1750,
      trail: [{ x: tipX, y: tipY }],
    });
  }

  function handleBoltImpact(bolt, inv) {
    const meta = TURRET_META[bolt.turretIdx];
    if (!inv || inv.dying || inv.dead) return;

    if (bolt.turretIdx === inv.q.ans) {
      // DIRECT HIT — KILL!
      inv.dying = true;
      inv.hitFlash = 1.0;
      hitStopTimer = 0.036; // Crisp 36ms arcade hit-stop!
      shakeMag = Math.max(shakeMag, 5.5);

      combo += 1;
      kills += 1;
      const mult = Math.min(8, 1 + Math.floor(combo / 2));
      const pts = 100 * mult;
      score += pts;
      if (score > hiScore) {
        hiScore = score;
        writeHiScore(hiScore);
      }

      const pal = SHIP_PALETTES[inv.palIdx];
      spawnExplosion(inv.x, inv.y, meta.color, pal.H);
      audio.playExplosion(combo);

      // Clear any lingering miss popups near this ship so score popup never collides
      popups = popups.filter((p) => Math.hypot(p.x - inv.x, p.y - inv.y) > 90);

      popups.push({
        x: inv.x,
        y: inv.y - 16,
        text: combo >= 2 ? `+${pts} ×${mult}!` : `+${pts}`,
        color: combo >= 4 ? "#ffbe2e" : meta.color,
        life: 0.95,
        maxLife: 0.95,
        scale: combo >= 3 ? 1.24 : 1.06,
      });

      setDebrief("hit", T.hitTag, pt ? inv.q.whyPt : inv.q.whyEn);

      // Wave up every 5 kills
      const nextWave = 1 + Math.floor(kills / 5);
      if (nextWave > wave) {
        wave = nextWave;
        waveBannerText = T.waveBanner(wave);
        waveBannerTimer = 1.65;
        audio.playWaveUp();
      }

      // Mark dead immediately after brief flash frame
      setSafeTimeout(() => {
        inv.dead = true;
        invaders = invaders.filter((item) => !item.dead);
        if (!gameOver && invaders.length === 0) {
          spawnInvader(false);
        }
      }, 45);

      updateHUD();
    } else {
      // WRONG TURRET — RICOCHET + SHIELD CRACK!
      inv.shieldFlash = 1.0;
      inv.wrongCount += 1;
      inv.y = Math.min(SHIELD_Y - 56, inv.y + 12);
      combo = 0;
      lives = Math.max(0, lives - 1);
      shakeMag = 10.5;
      shieldFlash = 1.0;
      shieldCrackX = inv.x;

      spawnRicochetSparks(inv.x, inv.y, meta.color);
      audio.playMiss();

      // Prevent stacked miss popups from overlapping
      popups = popups.filter((p) => Math.hypot(p.x - inv.x, p.y - inv.y) > 80);

      popups.push({
        x: inv.x,
        y: inv.y - 26,
        text: T.deflectFloat,
        color: "#ff486b",
        life: 0.85,
        maxLife: 0.85,
        scale: 1.05,
      });

      // Show sharp tactical hint on first miss, or full proof if lives ran out / 2nd miss
      if (lives <= 0 || inv.wrongCount >= 2) {
        setDebrief("miss", T.missTag, pt ? inv.q.whyPt : inv.q.whyEn);
      } else {
        setDebrief("miss", T.missTag, pt ? inv.q.hintPt : inv.q.hintEn);
      }

      updateHUD();
      if (lives <= 0) {
        triggerGameOver();
      }
    }
  }

  function handleBreach(inv) {
    inv.dead = true;
    invaders = invaders.filter((item) => !item.dead);
    combo = 0;
    lives = Math.max(0, lives - 1);
    shakeMag = 13;
    shieldFlash = 1.0;
    shieldCrackX = inv.x;
    spawnExplosion(inv.x, SHIELD_Y - 6, "#ff3b5c", "#ffbe2e");
    audio.playMiss();

    popups.push({
      x: inv.x,
      y: SHIELD_Y - 36,
      text: T.breachFloat,
      color: "#ff3b5c",
      life: 1.0,
      maxLife: 1.0,
      scale: 1.15,
    });

    setDebrief("miss", T.breachTag, pt ? inv.q.whyPt : inv.q.whyEn);
    updateHUD();

    if (lives <= 0) {
      triggerGameOver();
    } else if (invaders.length === 0) {
      spawnInvader(false);
    }
  }

  // ==================== UPDATE LOOP ====================
  function update(dt) {
    elapsed += dt;

    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - dt);
      return;
    }

    if (shakeMag > 0) {
      shakeMag = Math.max(0, shakeMag - dt * 36);
    }
    if (shieldFlash > 0) {
      shieldFlash = Math.max(0, shieldFlash - dt * 2.4);
    }
    if (waveBannerTimer > 0) {
      waveBannerTimer = Math.max(0, waveBannerTimer - dt);
    }

    // Parallax star twinkle
    for (const s of stars) {
      s.y += s.drift * dt;
      if (s.y > SHIELD_Y - 24) {
        s.y = 8;
        s.x = (s.x + 173) % CANVAS_W;
      }
    }

    // Update invaders
    if (!gameOver) {
      for (const inv of invaders) {
        if (inv.dying) continue;
        inv.hitFlash = Math.max(0, inv.hitFlash - dt * 6);
        inv.shieldFlash = Math.max(0, inv.shieldFlash - dt * 4);

        if (!hasInteracted) {
          // Friendly live attract descent down to patrol altitude y=218, never dies offscreen
          if (inv.y < 214) {
            inv.y += 26 * dt;
          }
          inv.x = inv.anchorX + Math.sin(elapsed * 0.95 + inv.phase) * 95;
        } else {
          inv.y += inv.vy * dt;
          inv.x = inv.anchorX + Math.sin(elapsed * inv.swayFreq + inv.phase) * inv.swayAmp;
          inv.x = Math.max(150, Math.min(CANVAS_W - 150, inv.x));

          if (inv.y >= SHIELD_Y - 46) {
            handleBreach(inv);
            break;
          }
        }
      }

      // From Wave 3+, spawn a wingman once lead invader passes midpoint
      if (hasInteracted && wave >= 3 && invaders.length === 1 && !invaders[0].dying && invaders[0].y > 185) {
        spawnInvader(false);
      }
    }

    // Turrets smoothly track locked invader
    const locked = getLockedInvader();
    for (const t of turrets) {
      const targetAngle = locked
        ? Math.atan2(locked.y - t.y, locked.x - t.x)
        : -Math.PI / 2;
      // Smooth angular interpolation
      let diff = targetAngle - t.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      t.angle += diff * Math.min(1, dt * 14);
      t.recoil = Math.max(0, t.recoil - dt * 62);
      t.muzzle = Math.max(0, t.muzzle - dt * 12);
    }

    // Plasma bolts
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      const inv = invaders.find((item) => item.id === b.targetId && !item.dead);
      if (inv && !inv.dying) {
        b.tx = inv.x;
        b.ty = inv.y;
      }
      const dx = b.tx - b.x;
      const dy = b.ty - b.y;
      const dist = Math.hypot(dx, dy);
      const step = b.speed * dt;
      b.prevX = b.x;
      b.prevY = b.y;
      if (dist <= step + 14) {
        b.x = b.tx;
        b.y = b.ty;
        handleBoltImpact(b, inv);
        bolts.splice(i, 1);
      } else {
        b.x += (dx / dist) * step;
        b.y += (dy / dist) * step;
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 7) b.trail.shift();
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= 0.985;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 13) + 60 * dt;
      sw.alpha -= dt * 3.1;
      if (sw.alpha <= 0 || sw.r >= sw.maxR) {
        shockwaves.splice(i, 1);
      }
    }

    // Floating score popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.life -= dt;
      pop.y -= 48 * dt;
      if (pop.life <= 0) {
        popups.splice(i, 1);
      }
    }
  }

  // ==================== CANVAS RENDERER ====================
  function drawBackground() {
    ctx.fillStyle = "#06041b";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (bgLoaded) {
      // Exact 1:1 pixel ratio mapping of 1440x810 into 960x440:
      // Top nebulae slice (0..330) -> (0..220) AND bottom city skyline slice (480..810) -> (220..440)
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bgImg, 0, 0, 1440, 330, 0, 0, CANVAS_W, 220);
      ctx.drawImage(bgImg, 0, 480, 1440, 330, 0, 220, CANVAS_W, 220);
    }

    // Twinkling parallax stars
    for (const s of stars) {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * s.speed + s.phase));
      ctx.globalAlpha = tw;
      ctx.fillStyle = s.color;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawCityShield() {
    // Subtle translucent plasma shield line right above the pixel skyline
    const isCrack = shieldFlash > 0.05;
    const pulse = 0.55 + 0.25 * Math.sin(elapsed * 3.2);

    ctx.save();
    // Soft glow band under shield
    const grad = ctx.createLinearGradient(0, SHIELD_Y - 12, 0, SHIELD_Y + 18);
    if (isCrack) {
      grad.addColorStop(0, "rgba(255, 59, 92, 0)");
      grad.addColorStop(0.5, `rgba(255, 59, 92, ${0.42 * shieldFlash})`);
      grad.addColorStop(1, "rgba(255, 59, 92, 0)");
    } else {
      grad.addColorStop(0, "rgba(38, 232, 255, 0)");
      grad.addColorStop(0.5, `rgba(38, 232, 255, ${0.14 * pulse})`);
      grad.addColorStop(1, "rgba(38, 232, 255, 0)");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, SHIELD_Y - 12, CANVAS_W, 30);

    // Segmented pixel energy shield line
    ctx.fillStyle = isCrack
      ? `rgba(255, 76, 108, ${0.55 + 0.45 * shieldFlash})`
      : `rgba(38, 232, 255, ${0.38 + 0.25 * pulse})`;
    for (let x = 14; x < CANVAS_W - 14; x += 18) {
      ctx.fillRect(x, SHIELD_Y, 12, 2);
    }

    // Jagged red crack lightning bolt across shield on miss/breach
    if (isCrack) {
      ctx.strokeStyle = `rgba(255, 86, 118, ${shieldFlash})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      const cx = shieldCrackX;
      ctx.moveTo(cx - 85, SHIELD_Y);
      ctx.lineTo(cx - 42, SHIELD_Y - 11);
      ctx.lineTo(cx - 12, SHIELD_Y + 8);
      ctx.lineTo(cx + 14, SHIELD_Y - 14);
      ctx.lineTo(cx + 46, SHIELD_Y + 7);
      ctx.lineTo(cx + 88, SHIELD_Y);
      ctx.stroke();

      // Screen edge red damage vignette
      ctx.fillStyle = `rgba(255, 36, 76, ${0.18 * shieldFlash})`;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }
    ctx.restore();
  }

  function drawDefenseDeckAndTurrets(locked) {
    // Bottom armored defense deck band (y = DECK_Y..CANVAS_H)
    ctx.fillStyle = "rgba(8, 7, 24, 0.92)";
    ctx.fillRect(0, DECK_Y, CANVAS_W, CANVAS_H - DECK_Y);
    ctx.fillStyle = "#262354";
    ctx.fillRect(0, DECK_Y, CANVAS_W, 2);

    // Faint tactical sightline from hovered turret lane toward locked invader
    if (hoverLane >= 0 && locked && !gameOver) {
      const ht = turrets[hoverLane];
      const hm = TURRET_META[hoverLane];
      ctx.save();
      ctx.strokeStyle = hm.color;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(ht.x, ht.y);
      ctx.lineTo(locked.x, locked.y);
      ctx.stroke();
      ctx.restore();
    }

    for (const t of turrets) {
      const m = TURRET_META[t.idx];
      const isHover = hoverLane === t.idx;

      // Painted armored bay socket plate along bottom deck (crisp reactor bays on mobile, seamlessly framed under buttons on desktop)
      const bx = t.x - 104;
      ctx.fillStyle = isHover ? "rgba(32, 30, 68, 0.96)" : "rgba(15, 13, 36, 0.94)";
      ctx.fillRect(bx, DECK_Y + 6, 208, 36);
      ctx.strokeStyle = isHover ? m.color : m.dark;
      ctx.lineWidth = 2;
      ctx.strokeRect(bx + 1, DECK_Y + 7, 206, 34);
      // Glowing bay key badge + dual segmented energy charge bars
      ctx.fillStyle = m.color;
      ctx.fillRect(bx + 10, DECK_Y + 13, 22, 22);
      ctx.fillStyle = "#070614";
      ctx.font = '900 15px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(m.key, bx + 21, DECK_Y + 25);
      // Segmented plasma reactor pips
      for (let seg = 0; seg < 6; seg++) {
        ctx.fillStyle = seg < 4 || isHover ? m.color : m.dark;
        ctx.globalAlpha = seg < 4 || isHover ? 0.88 : 0.45;
        ctx.fillRect(bx + 42 + seg * 25, DECK_Y + 19, 18, 10);
      }
      ctx.globalAlpha = 1;

      // Physical Rotating Pixel-Art Plasma Cannon mounted above deck
      ctx.save();
      ctx.translate(t.x, t.y);

      // Barrel assembly (rotates toward target + recoils backward on fire)
      ctx.save();
      ctx.rotate(t.angle + Math.PI / 2);
      const rOff = t.recoil;

      // Twin plasma rails (pixel chunky look)
      ctx.fillStyle = "#161433";
      ctx.fillRect(-12, -32 + rOff, 24, 28);
      ctx.fillStyle = "#484d85";
      ctx.fillRect(-10, -34 + rOff, 6, 28);
      ctx.fillRect(4, -34 + rOff, 6, 28);
      // Barrel highlights
      ctx.fillStyle = "#95a3db";
      ctx.fillRect(-9, -34 + rOff, 2, 24);
      ctx.fillRect(5, -34 + rOff, 2, 24);
      // Center glowing plasma channel
      ctx.fillStyle = m.color;
      ctx.fillRect(-3, -32 + rOff, 6, 24);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-1, -30 + rOff, 2, 18);
      // Muzzle tips
      ctx.fillStyle = m.color;
      ctx.fillRect(-11, -36 + rOff, 8, 4);
      ctx.fillRect(3, -36 + rOff, 8, 4);

      // Muzzle blast flash!
      if (t.muzzle > 0.08) {
        const ms = 14 + t.muzzle * 18;
        ctx.fillStyle = m.color;
        ctx.globalAlpha = t.muzzle * 0.85;
        ctx.fillRect(-ms * 0.65, -38 - ms * 0.75 + rOff, ms * 1.3, ms * 0.75);
        ctx.fillRect(-ms * 0.25, -38 - ms * 1.15 + rOff, ms * 0.5, ms * 1.2);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = t.muzzle;
        ctx.fillRect(-5, -46 + rOff, 10, 10);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // Armored turret dome & bunker base
      ctx.fillStyle = "#0e0c26";
      ctx.fillRect(-34, 4, 68, 18);
      ctx.fillStyle = "#2b285c";
      ctx.fillRect(-32, 4, 64, 16);
      ctx.fillStyle = "#464285";
      ctx.fillRect(-26, 0, 52, 8);
      // Shoulder bevels
      ctx.fillStyle = "#777bc4";
      ctx.fillRect(-22, 0, 44, 2);

      // Glowing turret core eye
      ctx.fillStyle = m.dark;
      ctx.fillRect(-14, -10, 28, 16);
      ctx.fillStyle = "#201e4a";
      ctx.fillRect(-12, -8, 24, 12);
      ctx.fillStyle = m.color;
      ctx.fillRect(-8, -4, 16, 6);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-4, -3, 8, 3);

      // Base status LEDs
      ctx.fillStyle = isHover ? "#ffffff" : m.color;
      ctx.fillRect(-26, 10, 5, 4);
      ctx.fillRect(21, 10, 5, 4);

      ctx.restore();
    }
  }

  function drawInvader(inv, isLocked) {
    const px = 5; // chunky, iconic 5x5 pixel-art blocks
    const frames = SHIP_SPRITES[inv.spriteIdx];
    const frameIdx = Math.floor(elapsed * 4.5 + inv.phase) % frames.length;
    const grid = frames[frameIdx];
    const pal = SHIP_PALETTES[inv.palIdx];
    const cols = grid[0].length;
    const rows = grid.length;
    const shipW = cols * px;
    const shipH = rows * px;

    const bob = Math.sin(elapsed * 5.2 + inv.phase) * 2.5;
    const cx = Math.round(inv.x);
    const cy = Math.round(inv.y + bob);
    const shipTop = cy - 52;
    const shipLeft = cx - Math.floor(shipW / 2);

    ctx.save();

    // Subtle alien engine underglow aura
    const aura = ctx.createRadialGradient(cx, shipTop + shipH * 0.5, 4, cx, shipTop + shipH * 0.5, 46);
    aura.addColorStop(0, "rgba(125, 107, 255, 0.28)");
    aura.addColorStop(1, "rgba(125, 107, 255, 0)");
    ctx.fillStyle = aura;
    ctx.fillRect(cx - 48, shipTop - 16, 96, shipH + 34);

    // Animated twin pixel thruster flames above/behind hull
    const flameH = 8 + ((Math.floor(elapsed * 18 + inv.id) % 3) * 4);
    ctx.fillStyle = "#ffbe2e";
    ctx.fillRect(cx - 18, shipTop - flameH + 2, 7, flameH);
    ctx.fillRect(cx + 11, shipTop - flameH + 2, 7, flameH);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx - 16, shipTop - Math.floor(flameH * 0.55) + 2, 3, Math.floor(flameH * 0.55));
    ctx.fillRect(cx + 13, shipTop - Math.floor(flameH * 0.55) + 2, 3, Math.floor(flameH * 0.55));

    // Pixel dark outline backdrop for crisp contrast
    ctx.fillStyle = "rgba(4, 3, 14, 0.85)";
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== ".") {
          ctx.fillRect(shipLeft + c * px - 2, shipTop + r * px - 2, px + 4, px + 4);
        }
      }
    }

    // Main pixel-art alien sprite
    for (let r = 0; r < rows; r++) {
      const row = grid[r];
      for (let c = 0; c < cols; c++) {
        const ch = row[c];
        if (ch === ".") continue;
        ctx.fillStyle = inv.hitFlash > 0.2 ? "#ffffff" : pal[ch] || pal.H;
        ctx.fillRect(shipLeft + c * px, shipTop + r * px, px, px);
      }
    }

    // Danger proximity meter (turns urgent crimson-amber near city shield)
    const danger = Math.max(0, Math.min(1, (inv.y - 210) / (SHIELD_Y - 255)));

    // Holographic Big-O Expression Plaque suspended under alien hull
    const expr = pt ? inv.q.pt : inv.q.en;
    const tag = pt ? inv.q.tagPt : inv.q.tagEn;

    ctx.font = '900 26px "JetBrains Mono", ui-monospace, Menlo, monospace';
    const textW = ctx.measureText(expr).width;
    const boxW = Math.max(198, Math.ceil(textW) + 38);
    const boxH = 54;
    const bx = Math.round(cx - boxW / 2);
    const by = Math.round(cy - 8);

    // Connector energy struts from alien ship to plaque
    ctx.fillStyle = pal.E;
    ctx.fillRect(cx - 14, shipTop + shipH, 3, by - (shipTop + shipH) + 2);
    ctx.fillRect(cx + 11, shipTop + shipH, 3, by - (shipTop + shipH) + 2);

    // Outer pixel shadow
    ctx.fillStyle = "rgba(3, 2, 12, 0.88)";
    ctx.fillRect(bx - 3, by - 3, boxW + 6, boxH + 6);

    // Dark CRT plaque body
    ctx.fillStyle = inv.hitFlash > 0.2 ? "#ffffff" : "#0b0924";
    ctx.fillRect(bx, by, boxW, boxH);

    // Subtle top interior sheen
    if (inv.hitFlash <= 0.2) {
      ctx.fillStyle = "rgba(130, 165, 255, 0.08)";
      ctx.fillRect(bx + 2, by + 2, boxW - 4, 16);
    }

    // Crisp neon pixel border
    const borderCol =
      inv.shieldFlash > 0.1
        ? "#ff446b"
        : danger > 0.55 && Math.floor(elapsed * 10) % 2 === 0
        ? "#ff446b"
        : isLocked
        ? "#26e8ff"
        : "#6870b5";

    ctx.strokeStyle = borderCol;
    ctx.lineWidth = isLocked ? 2.5 : 2;
    ctx.strokeRect(bx + 1, by + 1, boxW - 2, boxH - 2);

    // Corner pixel brackets for locked-on target reticle!
    if (isLocked) {
      const pulse = Math.round(Math.sin(elapsed * 9) * 2);
      const pad = 7 + pulse;
      const cl = 10;
      ctx.fillStyle = danger > 0.55 ? "#ff446b" : "#26e8ff";
      // Top-left
      ctx.fillRect(bx - pad, by - pad, cl, 3);
      ctx.fillRect(bx - pad, by - pad, 3, cl);
      // Top-right
      ctx.fillRect(bx + boxW + pad - cl, by - pad, cl, 3);
      ctx.fillRect(bx + boxW + pad - 3, by - pad, 3, cl);
      // Bottom-left
      ctx.fillRect(bx - pad, by + boxH + pad - 3, cl, 3);
      ctx.fillRect(bx - pad, by + boxH + pad - cl, 3, cl);
      // Bottom-right
      ctx.fillRect(bx + boxW + pad - cl, by + boxH + pad - 3, cl, 3);
      ctx.fillRect(bx + boxW + pad - 3, by + boxH + pad - cl, 3, cl);
    }

    // Small pixel category tag pill on top border
    ctx.font = '800 10px "JetBrains Mono", ui-monospace, monospace';
    const tagW = Math.ceil(ctx.measureText(tag).width) + 12;
    ctx.fillStyle = "#0b0924";
    ctx.fillRect(cx - tagW / 2, by - 7, tagW, 13);
    ctx.fillStyle = danger > 0.55 ? "#ff708c" : "#7eefff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tag, cx, by);

    // Ultra-legible Big-O expression text
    ctx.font = '900 26px "JetBrains Mono", ui-monospace, Menlo, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Hard arcade pixel drop shadow
    ctx.fillStyle = "#040310";
    ctx.fillText(expr, cx + 2, by + 31);
    ctx.fillStyle = inv.hitFlash > 0.2 ? "#070614" : "#f7fbff";
    ctx.fillText(expr, cx, by + 29);

    // Deflector shield dome flash on wrong turret shot
    if (inv.shieldFlash > 0.05) {
      ctx.strokeStyle = `rgba(255, 72, 110, ${inv.shieldFlash})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12, boxW * 0.58, 48, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBolts() {
    for (const b of bolts) {
      ctx.save();
      // Glowing plasma trail
      for (let i = 0; i < b.trail.length; i++) {
        const ptT = b.trail[i];
        const ratio = (i + 1) / b.trail.length;
        ctx.fillStyle = b.color;
        ctx.globalAlpha = ratio * 0.65;
        const sz = 4 + ratio * 6;
        ctx.fillRect(ptT.x - sz / 2, ptT.y - sz / 2, sz, sz);
      }
      // Bright bolt core
      ctx.globalAlpha = 1;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x - 6, b.y - 6, 12, 12);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(b.x - 3, b.y - 3, 6, 6);
      ctx.restore();
    }
  }

  function drawEffects() {
    // Shockwave rings
    for (const sw of shockwaves) {
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = sw.width;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pixel explosion debris chunks
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Arcade floating score popups
    for (const pop of popups) {
      const a = Math.max(0, Math.min(1, pop.life / (pop.maxLife * 0.5)));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(22 * pop.scale)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#040310";
      ctx.fillText(pop.text, Math.round(pop.x) + 2, Math.round(pop.y) + 2);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
      ctx.restore();
    }

    // Attract-mode crisp prompt centered cleanly above the city skyline before first shot
    if (!hasInteracted && !gameOver) {
      const blink = 0.78 + 0.22 * Math.sin(elapsed * 4.5);
      ctx.save();
      ctx.globalAlpha = blink;
      ctx.font = '800 12px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const txt = T.lockHint;
      const w = Math.ceil(ctx.measureText(txt).width) + 24;
      const py = 304;
      ctx.fillStyle = "rgba(8, 7, 26, 0.88)";
      ctx.fillRect(CANVAS_W / 2 - w / 2, py - 11, w, 22);
      ctx.strokeStyle = "rgba(38, 232, 255, 0.48)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(CANVAS_W / 2 - w / 2, py - 11, w, 22);
      ctx.fillStyle = "#9af4ff";
      ctx.fillText(txt, CANVAS_W / 2, py);
      ctx.restore();
    }

    // Wave-up marquee banner
    if (waveBannerTimer > 0) {
      const alpha = Math.min(1, waveBannerTimer * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "rgba(9, 7, 26, 0.84)";
      ctx.fillRect(0, 152, CANVAS_W, 44);
      ctx.fillStyle = "#ffbe2e";
      ctx.fillRect(0, 152, CANVAS_W, 2);
      ctx.fillRect(0, 194, CANVAS_W, 2);
      ctx.font = '900 22px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffbe2e";
      ctx.fillText(waveBannerText, CANVAS_W / 2, 174);
      ctx.restore();
    }
  }

  function render() {
    ctx.save();
    if (shakeMag > 0.2) {
      const sx = (Math.random() - 0.5) * shakeMag * 2;
      const sy = (Math.random() - 0.5) * shakeMag * 2;
      ctx.translate(Math.round(sx), Math.round(sy));
    }

    drawBackground();
    drawCityShield();

    const locked = getLockedInvader();
    drawDefenseDeckAndTurrets(locked);

    // Draw non-locked invaders first, locked invader on top
    for (const inv of invaders) {
      if (!locked || inv.id !== locked.id) drawInvader(inv, false);
    }
    if (locked) drawInvader(locked, true);

    drawBolts();
    drawEffects();
    ctx.restore();
  }

  // ==================== INPUT HANDLERS ====================
  function laneFromClientX(clientX) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return -1;
    const rel = (clientX - rect.left) / rect.width;
    const idx = Math.floor(rel * 4);
    return Math.max(0, Math.min(3, idx));
  }

  function setHoverLane(idx) {
    if (hoverLane === idx) return;
    hoverLane = idx;
    fireButtons.forEach((b, i) => b.classList.toggle("is-aim", i === idx));
  }

  function onCanvasPointerMove(e) {
    setHoverLane(laneFromClientX(e.clientX));
  }

  function onCanvasPointerLeave() {
    setHoverLane(-1);
  }

  function onCanvasPointerDown(e) {
    if (gameOver) return;
    const idx = laneFromClientX(e.clientX);
    if (idx >= 0) {
      fireTurret(idx);
    }
  }

  function onKeyDown(e) {
    // Ignore when typing into inputs or modifiers held
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) {
      return;
    }

    // Only capture keys when the arcade cabinet is actually visible in the viewport
    const rect = root.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) return;

    if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
      e.preventDefault();
      if (gameOver) {
        resetGame();
      } else {
        fireTurret(Number(e.key) - 1);
      }
    } else if ((e.key === "Enter" || e.key === " ") && gameOver) {
      e.preventDefault();
      resetGame();
    } else if (e.key === "r" || e.key === "R") {
      resetGame();
    } else if (e.key === "m" || e.key === "M") {
      toggleMute();
    }
  }

  function toggleMute() {
    const isMuted = audio.toggleMute();
    elMuteBtn.innerHTML = speakerSVG(isMuted);
    elMuteBtn.classList.toggle("is-muted", isMuted);
  }

  function onResize() {
    syncDeckMount();
  }

  canvas.addEventListener("pointermove", onCanvasPointerMove);
  canvas.addEventListener("pointerleave", onCanvasPointerLeave);
  canvas.addEventListener("pointerdown", onCanvasPointerDown);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", onResize);

  const btnHandlers = fireButtons.map((btn, idx) => {
    const onEnter = () => setHoverLane(idx);
    const onLeave = () => setHoverLane(-1);
    const onClick = () => fireTurret(idx);
    btn.addEventListener("pointerenter", onEnter);
    btn.addEventListener("pointerleave", onLeave);
    btn.addEventListener("click", onClick);
    return { btn, onEnter, onLeave, onClick };
  });

  elMuteBtn.addEventListener("click", toggleMute);
  elResetBtn.addEventListener("click", resetGame);
  elCoinBtn.addEventListener("click", resetGame);

  // Start immediately alive!
  resetGame();

  // ==================== RAF LOOP ====================
  let rafId = 0;
  let lastTs = performance.now();
  let destroyed = false;

  function frame(ts) {
    if (destroyed) return;
    const rawDt = (ts - lastTs) / 1000;
    lastTs = ts;
    const dt = document.hidden ? 0 : Math.min(0.05, Math.max(0, rawDt));
    if (dt > 0) update(dt);
    render();
    rafId = window.requestAnimationFrame(frame);
  }
  rafId = window.requestAnimationFrame(frame);

  return function cleanup() {
    destroyed = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    for (const id of timers) window.clearTimeout(id);
    timers.clear();

    canvas.removeEventListener("pointermove", onCanvasPointerMove);
    canvas.removeEventListener("pointerleave", onCanvasPointerLeave);
    canvas.removeEventListener("pointerdown", onCanvasPointerDown);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("resize", onResize);

    for (const { btn, onEnter, onLeave, onClick } of btnHandlers) {
      btn.removeEventListener("pointerenter", onEnter);
      btn.removeEventListener("pointerleave", onLeave);
      btn.removeEventListener("click", onClick);
    }
    elMuteBtn.removeEventListener("click", toggleMute);
    elResetBtn.removeEventListener("click", resetGame);
    elCoinBtn.removeEventListener("click", resetGame);

    audio.destroy();
    container.innerHTML = "";
  };
}
