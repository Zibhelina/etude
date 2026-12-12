// Coordinates are brush centerlines in a 100 × 100 writing square. A turn or hook
// stays in the same path until the brush actually leaves the paper.
const levels = [
  {
    numeral: "I", title: ["Elements", "Elementos"], mode: ["Guided", "Com guia"],
    words: [
      word("一", "One", "Um", "ひとつ", "hitotsu", "イチ", "arcane", [
        [9,52, 25,52, 69,49, 91,49],
      ]),
      word("山", "Mountain", "Montanha", "やま", "yama", "サン", "jade", [
        [50,10, 51,15, 50,78],
        [17,35, 18,40, 18,81, 49,78, 82,77],
        [83,32, 84,37, 82,86],
      ]),
      word("川", "River", "Rio", "かわ", "kawa", "セン", "water", [
        [24,17, 25,23, 24,51, 22,66, 18,78, 11,88],
        [50,22, 51,27, 51,77],
        [78,12, 79,17, 79,90],
      ]),
      word("火", "Fire", "Fogo", "ひ", "hi", "カ", "fire", [
        [18,30, 25,39, 28,48],
        [82,24, 80,29, 72,37, 62,45],
        [50,9, 51,14, 50,35, 47,50, 42,62, 34,73, 23,82, 10,89],
        [50,38, 56,51, 65,65, 76,77, 90,86],
      ]),
      word("水", "Water", "Água", "みず", "mizu", "スイ", "water", [
        [49,9, 51,14, 51,84, 49,90, 38,82],
        [11,36, 16,37, 38,33, 33,47, 26,60, 17,71, 8,78],
        [83,22, 81,27, 71,37, 59,46],
        [51,31, 58,46, 67,60, 77,72, 92,82],
      ]),
      word("木", "Tree", "Árvore", "き", "ki", "モク", "jade", [
        [12,36, 19,37, 67,33, 87,33],
        [49,8, 51,13, 50,92],
        [47,36, 39,51, 29,64, 18,74, 8,80],
        [53,35, 61,48, 72,61, 83,71, 93,77],
      ]),
    ],
  },
  {
    numeral: "II", title: ["Sky & Earth", "Céu e Terra"], mode: ["Recall", "De memória"],
    words: [
      word("日", "Sun", "Sol", "ひ", "hi", "ニチ", "fire", [
        [23,15, 25,20, 26,89],
        [25,18, 72,15, 76,17, 74,88],
        [26,50, 73,48],
        [26,84, 74,82],
      ]),
      word("月", "Moon", "Lua", "つき", "tsuki", "ゲツ", "moon", [
        [30,13, 31,18, 31,42, 29,59, 25,72, 20,81, 12,90],
        [31,16, 73,12, 77,15, 77,84, 75,90, 64,82],
        [31,38, 76,36],
        [29,60, 76,58],
      ]),
      word("土", "Earth", "Terra", "つち", "tsuchi", "ド", "jade", [
        [21,41, 27,42, 78,38],
        [49,11, 51,16, 50,82],
        [9,84, 16,85, 65,81, 91,81],
      ]),
      word("天", "Heavens", "Céu", "あめ", "ame", "テン", "moon", [
        [22,19, 28,20, 78,16],
        [11,44, 17,45, 67,41, 88,41],
        [50,19, 49,41, 46,55, 41,66, 34,75, 23,83, 11,89],
        [51,43, 57,56, 65,68, 76,79, 90,87],
      ]),
      word("田", "Rice field", "Arrozal", "た", "ta", "デン", "jade", [
        [14,17, 16,22, 19,86],
        [16,20, 82,17, 85,20, 81,85],
        [50,19, 50,80],
        [18,51, 82,49],
        [19,82, 81,80],
      ]),
      word("大", "Big", "Grande", "おおきい", "ōkii", "ダイ", "arcane", [
        [12,41, 18,42, 65,38, 88,38],
        [49,9, 51,14, 49,40, 45,56, 39,67, 30,77, 20,84, 9,89],
        [52,40, 59,54, 68,67, 79,78, 92,86],
      ]),
    ],
  },
  {
    numeral: "III", title: ["Spirit & Blade", "Espírito e Lâmina"], mode: ["Master", "Mestre"],
    words: [
      word("人", "Person", "Pessoa", "ひと", "hito", "ジン", "arcane", [
        [48,11, 50,16, 48,32, 44,48, 38,61, 30,72, 20,81, 9,88],
        [48,31, 54,47, 61,60, 70,72, 80,81, 91,87],
      ]),
      word("口", "Mouth", "Boca", "くち", "kuchi", "コウ", "arcane", [
        [15,23, 18,27, 22,83],
        [18,26, 80,22, 84,25, 78,81],
        [22,78, 78,76],
      ]),
      word("力", "Power", "Força", "ちから", "chikara", "リョク", "fire", [
        [14,35, 19,36, 80,31, 84,34, 81,59, 77,76, 72,86, 68,89, 57,79],
        [48,9, 50,14, 46,37, 41,54, 34,68, 24,80, 11,90],
      ]),
      word("中", "Center", "Centro", "なか", "naka", "チュウ", "moon", [
        [13,27, 16,31, 19,66],
        [16,30, 82,26, 86,29, 81,63],
        [19,61, 81,58],
        [49,8, 51,13, 50,92],
      ]),
      word("王", "King", "Rei", "おう", "ō", "オウ", "arcane", [
        [18,20, 23,21, 81,17],
        [50,20, 50,82],
        [23,51, 29,52, 76,48],
        [9,84, 15,85, 68,81, 91,81],
      ]),
      word("心", "Heart", "Coração", "こころ", "kokoro", "シン", "fire", [
        [20,43, 19,52, 16,60, 10,68],
        [35,34, 36,40, 35,66, 36,75, 39,80, 47,83, 62,83, 73,81, 77,79, 74,64],
        [43,13, 52,20, 58,28],
        [73,35, 81,41, 88,49, 91,56],
      ]),
    ],
  },
];

function word(glyph, en, pt, kana, romaji, on, element, paths) {
  const ref = paths.map(path => {
    const pts = resample(path);
    return { pts, len: lengthOf(pts) };
  });
  return { glyph, name: [en, pt], kana, romaji, on, element, paths, ref };
}

function resample(flat) {
  const count = 20;
  const distances = [0];
  for (let i = 2; i < flat.length; i += 2) {
    distances.push(distances.at(-1) + Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]));
  }
  let j = 1;
  return Array.from({ length: count }, (_, i) => {
    const at = distances.at(-1) * i / (count - 1);
    while (j < distances.length - 1 && distances[j] < at) j++;
    const t = (at - distances[j - 1]) / (distances[j] - distances[j - 1] || 1);
    const k = j * 2;
    return [flat[k - 2] + t * (flat[k] - flat[k - 2]), flat[k - 1] + t * (flat[k + 1] - flat[k - 1])];
  });
}

function lengthOf(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

function error(a, b) {
  return a.reduce((sum, [x, y], i) => sum + Math.hypot(x - b[i][0], y - b[i][1]), 0) / a.length;
}

// Fit all strokes together without rotation or reflection. Near-flat axes
// borrow the uniform scale so a little hand tremor can't dominate the fit.
function fit(drawn, ref) {
  function moments(points) {
    const mean = [0, 0], variance = [0, 0];
    for (const [x, y] of points) { mean[0] += x / points.length; mean[1] += y / points.length; }
    for (const [x, y] of points) { variance[0] += (x - mean[0]) ** 2; variance[1] += (y - mean[1]) ** 2; }
    return { mean, variance, max: Math.max(...variance), sum: variance[0] + variance[1] };
  }
  const d = moments(drawn), r = moments(ref);
  const s = Math.sqrt(r.sum / Math.max(1e-9, d.sum));
  const scale = d.variance.map((v, i) => {
    if (v <= d.max * .06 || r.variance[i] <= r.max * .06) return s;
    return Math.max(s / 1.45, Math.min(s * 1.45, Math.sqrt(r.variance[i] / v)));
  });
  return p => p.map((v, i) => (v - d.mean[i]) * scale[i] + r.mean[i]);
}

function cosine(p, q, a, b) {
  const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1];
  const rx = q[b][0] - q[a][0], ry = q[b][1] - q[a][1];
  return (dx * rx + dy * ry) / (Math.hypot(dx, dy) * Math.hypot(rx, ry) || 1);
}

function bend(points) {
  const [x, y] = points[0], [ex, ey] = points.at(-1);
  const dx = ex - x, dy = ey - y;
  return Math.max(...points.map(([a, b]) => Math.abs((a - x) * dy - (b - y) * dx))) / (Math.hypot(dx, dy) || 1);
}

function check(ref, drawn) {
  const n = drawn.length;
  const fail = (bad, why) => ({ ok: false, done: false, bad, why });
  if (!n || n > ref.length || drawn.some(s => s.length < 4 || s.length % 2 || !s.every(Number.isFinite))) {
    return fail(n - 1, "shape");
  }
  const strokes = drawn.map(s => resample(s));
  const all = strokes.flat(), target = ref.slice(0, n).flatMap(r => r.pts);
  const map = fit(all, target);
  const last = strokes[0].length - 1;
  const errors = [];
  for (let i = 0; i < n; i++) {
    const { pts, len } = ref[i], path = strokes[i], p = path.map(map);
    const e = error(p, pts), tolerance = len < 22 ? 12.75 : 15;
    errors.push(e);
    const cos = cosine(p, pts, 0, last);
    if (cos < -.6 || (e > tolerance && error(p.slice().reverse(), pts) < Math.min(tolerance, e * .62))) {
      return fail(i, "direction");
    }
    // Check even the first short dot immediately. A tiny flick shouldn't cast 一.
    const size = lengthOf(path) / len;
    if (cos < .5 || e > tolerance || size < .38 || size > 2.05) return fail(i, "shape");
    // A downward line alone misses the left or right sweep of 人 and 火.
    const sweep = pts.at(-1)[0] - pts[0][0];
    if (Math.abs(sweep) > 25 && (p.at(-1)[0] - p[0][0]) / sweep < .26) return fail(i, "direction");
    // Require both legs of a folded stroke, allowing the small finishing hook to vary.
    const turn = bend(pts);
    if ((turn > 17 && bend(p) < turn * .38) || lengthOf(p) > len * 1.75 + 6) return fail(i, "shape");
    if (len > 70 && (cosine(p, pts, 0, 5) < .32 || cosine(p, pts, last - 5, last) < .18)) return fail(i, "shape");
    // The centered writing square distinguishes otherwise interchangeable parallels
    // (川, 王). Compare position as well as the independently fitted first shape.
    const distance = error(path, pts);
    for (let j = 0; j < ref.length; j++) {
      if (i === j) continue;
      const alt = ref[j].pts;
      if (error(path, alt) + 6 < distance * .8) return fail(i, "order");
      if (n === 1 && e > 3 && error(path.map(fit(path, alt)), alt) < e * .5 && error(path, alt) < distance) {
        return fail(i, "order");
      }
    }
  }
  // Once both axes are known, check the new stroke against the previous fit too.
  if (n >= 3) {
    const prev = target.slice(0, -strokes.at(-1).length);
    const span = axis => {
      const values = prev.map(p => p[axis]);
      return Math.max(...values) - Math.min(...values);
    };
    if (span(0) > 30 && span(1) > 30) {
      const prior = fit(all.slice(0, prev.length), prev);
      if (error(strokes.at(-1).map(prior), ref[n - 1].pts) > 20.25) return fail(n - 1, "shape");
    }
  }
  const done = n === ref.length;
  if (done && errors.reduce((sum, e) => sum + e, 0) / n > 10.5) return fail(errors.indexOf(Math.max(...errors)), "shape");
  return { ok: true, done, bad: -1, why: "" };
}

const styles = `
.game-board.gm-km {
  --metal:#ffda94; --aqua:#8cf5f1; --panel:#0c101d;
  --jp:"Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP","Noto Serif JP",serif;
  container-type:inline-size; width:100%; min-width:0; border-radius:18px; overflow:hidden;
  color:#fbf6eb; background:var(--panel); box-shadow:0 0 0 1px #85898c47,0 10px 32px -12px #0005;
  font:500 13px/1.4 Inter,system-ui,sans-serif; user-select:none; -webkit-user-select:none;
}
.gm-km *, .gm-km *::after,.gm-km *::before { box-sizing:border-box }
.gm-km [hidden] { display:none!important }
.gm-km .km-bar,.gm-km .km-row,.gm-km .km-levels,.gm-km .km-hearts,.gm-km .km-tray,.gm-km .km-combo,.gm-km .km-pips { display:flex; align-items:center }
.gm-km .km-bar { min-height:55px; gap:12px; padding:8px 16px; border-bottom:1px solid #ffffff21 }
.gm-km .km-name { font:600 17px/1.15 Georgia,serif; white-space:nowrap }
.gm-km .km-mode { color:#acb5cd; font-size:11px; margin-top:2px }
.gm-km .km-tools { margin-left:auto; gap:3px }
.gm-km button { display:inline-flex; justify-content:center; align-items:center; background:none; border:none; padding:0; color:inherit; font:inherit; cursor:pointer; height:36px; min-height:36px; min-width:36px; border-radius:50%; transition:background .2s,color .2s,transform .2s }
.gm-km button:hover:not(:disabled) { background:#ffffff17 }
.gm-km button:active:not(:disabled) { transform:scale(.94) }
.gm-km button:disabled { opacity:.43; cursor:default }
.gm-km button:focus-visible,.gm-km canvas:focus-visible { outline:2px solid var(--metal); outline-offset:-2px }
.gm-km button svg,.gm-km .km-combo svg { width:18px; height:18px }
.gm-km .km-levels button { font:500 14px Georgia,serif; color:#fffd }
.gm-km .km-levels button[aria-pressed=true] { background:#ffffff14; box-shadow:inset 0 0 0 1px #ffdc907a; color:var(--metal) }
.gm-km .km-levels button[data-clear=true] { text-decoration:underline; text-underline-offset:4px }
.gm-km .km-guide { gap:6px; padding:0 12px; margin:0 5px; font-size:12px; border-radius:24px; box-shadow:inset 0 0 0 1px #fff3 }
.gm-km .km-guide[aria-pressed=true] { background:#76fff216; color:var(--aqua); box-shadow:inset 0 0 0 1px #76fff24d }
.gm-km .km-hearts { gap:4px; margin-right:10px; color:#ff7484; filter:drop-shadow(0 1px 5px #ff495535) }
.gm-km .km-hearts svg { width:18px; height:18px; fill:currentColor }
.gm-km .km-hearts svg[data-lost=true] { color:#3d4157 }
.gm-km .km-stage { width:100%; height:clamp(490px,63cqw,530px); position:relative; isolation:isolate; overflow:hidden; background:#151a37 }
.gm-km .km-stage canvas { position:absolute; inset:0; display:block; width:100%; height:100%; outline:none; touch-action:none; cursor:crosshair; -webkit-tap-highlight-color:transparent }
.gm-km .km-plaque,.gm-km .km-hint,.gm-km .km-hit { position:absolute; left:50%; transform:translateX(-50%); pointer-events:none; width:max-content; max-width:98%; text-align:center }
.gm-km .km-plaque { top:13px; min-width:246px; padding:10px 32px 11px; color:var(--metal); filter:drop-shadow(0 4px 8px #0008) }
.gm-km .km-plaque::before,.gm-km .km-plaque::after {
  position:absolute; inset:0; content:""; z-index:-2; background:linear-gradient(110deg,#9d6944,#ffdd93,#a9723b,#ffe5a6,#a87646);
  clip-path:polygon(0 50%,10px 25%,10px 12%,21px 12%,28px 0,calc(100% - 28px) 0,calc(100% - 21px) 12%,calc(100% - 10px) 12%,calc(100% - 10px) 25%,100% 50%,calc(100% - 10px) 75%,calc(100% - 10px) 88%,calc(100% - 21px) 88%,calc(100% - 28px) 100%,28px 100%,21px 88%,10px 88%,10px 75%);
}
.gm-km .km-plaque::after { inset:1px 2px; z-index:-1; background:linear-gradient(105deg,#18152a,#0c1021 45%,#191d33) }
.gm-km .km-word { display:flex; gap:11px; align-items:center; justify-content:center; font:600 21px/1.1 Georgia,serif; letter-spacing:.08em; text-transform:uppercase; color:#fff4d8 }
.gm-km .km-word::before,.gm-km .km-word::after { content:""; width:6px; height:6px; rotate:45deg; background:var(--metal); box-shadow:0 0 9px #fcb34d99 }
.gm-km .km-reading { font:500 14px/1.35 Inter,system-ui,sans-serif; margin-top:2px }
.gm-km [lang=ja] { font-family:var(--jp) }
.gm-km .km-pips { margin:6px auto 0; justify-content:center; gap:6px }
.gm-km .km-pips::before,.gm-km .km-pips::after { content:""; width:34px; height:1px; background:linear-gradient(90deg,transparent,#ffdc938c) }
.gm-km .km-pips::after { transform:scaleX(-1) }
.gm-km .km-pips i { width:7px; height:7px; border-radius:50%; box-shadow:inset 0 0 0 1px #e2cc9c }
.gm-km .km-pips i.km-full { background:var(--metal); box-shadow:0 0 6px #feb842 }
.gm-km .km-hint { bottom:12px; padding:7px 16px; color:#fff6da; background:#080e21e8; box-shadow:0 0 0 1px #ffde973d,0 2px 12px #08082188; border-radius:20px; font-size:13px; line-height:1.35 }
.gm-km .km-hint[data-wrong=true] { background:#460f23f5; color:#ffe1e1; box-shadow:0 0 0 1px #ff6178 }
.gm-km .km-hit { top:25%; color:#fff6dd; text-shadow:0 1px 4px #100919,0 2px 10px #100919; font:600 26px/1.2 Georgia,serif }
.gm-km .km-foot { border:0; border-top:1px solid #ffffff21; font-size:12px; gap:10px; min-height:53px }
.gm-km .km-foot b { font:600 12px "JetBrains Mono",monospace; color:var(--metal) }
.gm-km .km-foot .km-hearts { display:none }
.gm-km .km-tray { gap:5px }
.gm-km .km-tray span { display:grid; place-items:center; height:32px; width:32px; color:#8991aa; background:#171d2c; border:1px solid #ffffff17; border-radius:7px; font:600 19px/1 var(--jp) }
.gm-km .km-tray span.km-full { color:var(--metal); background:#35291e; border-color:#f9c37780; box-shadow:0 0 8px #ffc24a18 }
.gm-km .km-combo { gap:5px; margin-left:auto; color:#ffdb9e }
.gm-km .km-review { position:absolute; inset:0; display:grid; place-items:center; padding:12px; background:#070a18ac }
.gm-km .km-card { width:min(440px,100%); padding:22px; text-align:center; background:linear-gradient(135deg,#1d2238fa,#0a0e21fa); border:1px solid #e8be7480; border-radius:16px; box-shadow:0 12px 36px #0009,inset 0 0 0 4px #111326 }
.gm-km .km-review-label { font:600 11px/1.2 Inter,system-ui,sans-serif; color:var(--metal); letter-spacing:.12em; text-transform:uppercase }
.gm-km .km-result { margin:8px 0 15px; font:600 26px Georgia,serif }
.gm-km .km-list { display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:18px; text-align:left }
.gm-km .km-list > div { display:flex; gap:10px; align-items:center; padding:10px; background:#ffffff08; border-radius:8px }
.gm-km .km-list > div:only-child { grid-column:1/-1; justify-content:center }
.gm-km .km-list strong { flex:none; font:600 32px/1 var(--jp); color:var(--metal) }
.gm-km .km-list small { display:block; margin-top:1px; font-size:12px; color:#c4cce4 }
.gm-km .km-next { height:40px; padding:0 20px; font-weight:650; border-radius:24px; color:var(--panel); background:var(--metal) }
.gm-km .km-next:hover:not(:disabled) { background:white }
@container (max-width:620px) {
  .gm-km .km-stage { height:450px }
  .gm-km .km-bar { gap:6px; padding:6px 10px; min-height:50px }
  .gm-km .km-name { white-space:normal; font-size:15px }
  .gm-km .km-mode,.gm-km .km-tools .km-hearts { display:none }
  .gm-km .km-foot .km-hearts { display:flex; margin:0; gap:2px }
  .gm-km .km-hearts svg { width:15px }
  .gm-km .km-tools { gap:0 }
  .gm-km .km-levels button { min-width:30px; height:32px; min-height:32px; font-size:13px }
  .gm-km .km-guide { margin:0; gap:4px; padding:0 9px }
  .gm-km .km-plaque { top:8px; min-width:212px; padding:7px 26px }
  .gm-km .km-word { font-size:18px }
  .gm-km .km-reading { font-size:13px }
  .gm-km .km-hint { bottom:11px; padding:7px 11px; font-size:12px }
  .gm-km .km-foot { font-size:11px; gap:7px }
  .gm-km .km-tray { gap:3px }
  .gm-km .km-tray span { width:clamp(23px,7cqw,31px); height:29px; font-size:17px; border-radius:5px }
  .gm-km .km-combo { gap:2px }
  .gm-km .km-combo span { display:none }
  .gm-km .km-card { padding:17px 12px }
  .gm-km .km-list > div { gap:6px; padding:9px 6px }
  .gm-km .km-list strong { font-size:26px }
  .gm-km .km-list small { font-size:11px }
}
@container (max-width:440px) {
  .gm-km .km-foot > div:first-child { text-align:center; line-height:1.2 }
  .gm-km .km-foot b { display:block; font-size:11px }
  .gm-km .km-name { font-size:14px }
  .gm-km .km-guide svg { display:none }
  .gm-km .km-bar { padding-inline:7px; gap:5px }
  .gm-km .km-review { padding:8px }
  .gm-km .km-list { font-size:12px }
}
@container (max-width:345px) {
  .gm-km .km-foot > div:first-child span { display:none }
  .gm-km .km-levels button { min-width:27px }
  .gm-km .km-name { font-size:13px }
  .gm-km .km-tools button { min-width:31px }
  .gm-km .km-list > div { flex-direction:column; text-align:center }
}
@media (prefers-reduced-motion:reduce) { .gm-km button { transition:none } }
`;

const elements = {
  arcane: ["#b088ff", "#ffdc8d"], fire: ["#ff681e", "#ffda60"], water: ["#12bbff", "#9bfff9"],
  jade: ["#26df9f", "#cdff9f"], moon: ["#9aafff", "#f1fcff"],
};
const sprites = [
  { image: "oni-run", width: 393, frames: [0, 1, 2, 3], fps: 7 },
  { image: "skeleton-run", width: 363, frames: [0, 1, 2, 3], fps: 6 },
  { image: "kasa-run", width: 375, frames: [0, 1, 2, 1], fps: 6 },
];
const icons = {
  guide: "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0",
  undo: "M2 12 8 4h14v16H8ZM11 9l6 6m0-6-6 6",
  sound: "M11 5 6 9H2v6h4l5 4zM15 9q3 3 0 6M18 6q6 6 0 12",
  mute: "M11 5 6 9H2v6h4l5 4zM22 9l-6 6m0-6 6 6",
  flame: "M12 2c1 6-6 7-6 14a6 6 0 0 0 12 0c0-3-1-5-3-8 0 3-2 4-2 4s2-5-1-10Z",
  heart: "M12 21 3.8 13C-2 7 6 0 12 6 18 0 26 7 20.2 13Z",
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;

function shrineAudio() {
  const notes = [587.33, 659.25, 783.99, 880, 987.77];
  let ctx, output, noise, brush, muted = false;

  function unlock() {
    if (muted) return;
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        output = ctx.createGain();
        output.connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
    } catch { ctx = null; }
  }

  function sound(hz, end, duration, volume, delay = 0, type = "sine") {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const gain = ctx.createGain(), hiss = type === "noise";
    const node = hiss ? ctx.createBufferSource() : ctx.createOscillator();
    const filter = hiss ? ctx.createBiquadFilter() : node;
    if (hiss) {
      node.buffer = noise;
      node.loop = true;
      filter.type = "bandpass";
      node.connect(filter);
    } else node.type = type;
    filter.frequency.setValueAtTime(hz, t);
    filter.frequency.exponentialRampToValueAtTime(end, t + duration);
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + (hiss ? .035 : .006));
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
    filter.connect(gain).connect(output);
    node.start(t);
    node.stop(t + duration + .03);
    return { gain: gain.gain, node };
  }

  function pluck(hz, delay = 0) {
    sound(hz * 1.006, hz, .78, .095, delay);
    sound(hz * 2, hz * 2.01, .32, .026, delay, "triangle");
    sound(hz * 3.02, hz * 3, .14, .014, delay);
  }
  function endBrush() {
    if (!brush) return;
    const t = ctx.currentTime;
    brush.gain.cancelScheduledValues(t);
    brush.gain.setTargetAtTime(0, t, .015);
    brush.node.stop(t + .07);
    brush = null;
  }
  return {
    unlock,
    beginBrush() {
      endBrush();
      brush = sound(3100, 550, 2, .07, 0, "noise");
    },
    endBrush,
    correct(i) { pluck(notes[i]); },
    wrong() {
      sound(290, 126, .13, .12, 0, "triangle");
      sound(1260, 570, .09, .12, 0, "noise");
    },
    launch(element) {
      sound(element === "water" ? 520 : 960, element === "fire" ? 2600 : 4800, .55, .14, 0, "noise");
      sound(240, 880, .41, .045);
    },
    impact() {
      sound(142, 42, .73, .25);
      sound(228, 90, .34, .075, .01, "triangle");
      sound(2300, 145, .36, .17, 0, "noise");
    },
    victory() { [notes[0], notes[2], notes[3], notes[4], notes[0] * 2].forEach((hz, i) => pluck(hz, i * .105)); },
    toggle() {
      muted = !muted;
      if (!muted) unlock();
      if (output) output.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, .012);
      if (!muted) pluck(notes[1]);
      return muted;
    },
    close() { endBrush(); ctx?.close().catch(() => {}); ctx = null; },
  };
}

const clamp = x => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const tau = Math.PI * 2;

function direction(word, i, pt) {
  const special = {
    山2: ["down, then right", "desça e vá à direita"],
    川1: ["down, curving left", "desça curvando à esquerda"],
    水1: ["down, hook left", "desça e vire à esquerda"],
    水2: ["right, then down-left", "direita e depois para baixo à esquerda"],
    月2: ["right, down, hook left", "direita, para baixo e gancho à esquerda"],
    力1: ["right, down, hook left", "direita, para baixo e gancho à esquerda"],
    心2: ["curve right, flick up", "curve à direita e suba"],
  };
  const bend = special[word.glyph + (i + 1)];
  if (bend) return bend[pt ? 1 : 0];
  if (i === 1 && "日田口中".includes(word.glyph)) return pt ? "direita e depois para baixo" : "right, then down";
  const s = word.paths[i], dx = s.at(-2) - s[0], dy = s.at(-1) - s[1];
  if (Math.abs(dy) < 10) return pt ? "da esquerda para a direita" : "left to right";
  if (Math.abs(dx) < 7) return pt ? "de cima para baixo" : "top to bottom";
  if (dx < 0) return pt ? "para baixo à esquerda" : "down and left";
  return pt ? "para baixo à direita" : "down and right";
}

export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  const lang = pt ? 1 : 0;
  const tr = (en, br) => pt ? br : en;
  const levelName = l => `${l.numeral} · ${l.title[lang]} (${l.mode[lang]})`;
  const heartsHTML = `<div class="km-hearts" role="img">${icon("heart").repeat(3)}</div>`;
  const guideLabel = tr("Guide", "Guia");
  const undoLabel = tr("Undo stroke (Backspace) · Clear (Esc)", "Desfazer traço (Backspace) · Limpar (Esc)");
  const soundLabel = tr("Mute", "Silenciar");
  const board = document.createElement("div");
  board.className = "game-board gm-km";
  board.setAttribute("data-gm-km", "");
  board.setAttribute("role", "group");
  board.setAttribute("aria-label", tr("Kanji Mage · Draw kanji to cast spells", "Mago dos kanji · Desenhe kanji para lançar feitiços"));
  board.lang = pt ? "pt-BR" : "en";
  board.innerHTML = `
    <style>${styles}</style>
    <div class="km-bar">
      <div><div class="km-name"></div><div class="km-mode"></div></div>
      <div class="km-levels" role="group" aria-label="${tr("Level", "Nível")}">
        ${levels.map((l, i) => `<button type="button" data-lv="${i}" aria-label="${levelName(l)}" title="${levelName(l)}">${l.numeral}</button>`).join("")}
      </div>
      <div class="km-row km-tools">
        ${heartsHTML}
        <button type="button" class="km-guide" data-action="guide">${icon("guide")}${guideLabel}</button>
        <button type="button" data-action="clear" hidden>${tr("Clear", "Limpar")}</button>
        <button type="button" data-action="undo" aria-label="${undoLabel}" title="${undoLabel}">${icon("undo")}</button>
        <button type="button" data-action="mute" aria-label="${soundLabel}" title="${soundLabel}" aria-pressed="false">${icon("sound")}</button>
      </div>
    </div>
    <div class="km-stage" data-el="stage">
      <canvas class="gm-km-canvas" data-el="main-canvas" tabindex="0"></canvas>
      <div class="km-plaque">
        <div class="km-word"></div><div class="km-reading"></div><div class="km-pips" role="img"></div>
      </div>
      <div class="km-hint" role="status"></div>
      <div class="km-hit" hidden></div>
      <div class="km-review" role="region" hidden>
        <div class="km-card">
          <div class="km-review-label"></div>
          <div class="km-result" role="status"></div>
          <div class="km-list"></div>
          <button type="button" class="km-next" data-action="next"></button>
        </div>
      </div>
    </div>
    <div class="km-bar km-foot">
      <div><span>${tr("Learned", "Aprendidos")}</span> <b class="km-count"></b></div>
      <div class="km-tray" lang="ja"></div>
      <div class="km-combo">${icon("flame")}<span>${tr("Combo", "Sequência")}</span><b></b></div>
      ${heartsHTML}
    </div>`;
  container.replaceChildren(board);

  const $ = selector => board.querySelector(selector);
  const stage = $(".km-stage"), canvas = $("canvas"), ctx = canvas.getContext("2d", { alpha: false });
  const hint = $(".km-hint"), hit = $(".km-hit"), pips = $(".km-pips"), tray = $(".km-tray");
  const guideButton = $(".km-guide"), undoButton = $("[data-action=undo]"), muteButton = $("[data-action=mute]");
  const review = $(".km-review"), nextButton = $(".km-next");
  const levelButtons = [...board.querySelectorAll("[data-lv]")];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const sound = shrineAudio(), listeners = new AbortController();
  const on = (target, event, fn) => target.addEventListener(event, fn, { signal: listeners.signal });
  const compact = matchMedia("(max-width: 979px)");
  const clearButton = $("[data-action=clear]");
  function syncTools() {
    clearButton.hidden = !compact.matches;
    undoButton.title = compact.matches ? tr("Undo stroke", "Desfazer traço") : undoLabel;
    undoButton.setAttribute("aria-label", undoButton.title);
  }
  syncTools();
  on(compact, "change", syncTools);
  const images = {}, requests = [];
  const assets = ["bg", "hand-left", "hand-right", ...sprites.map(s => s.image)];
  for (const name of assets) {
    const image = new Image();
    image.onload = () => {
      images[name] = image;
      if (Object.keys(images).length === assets.length) stage.dataset.ready = "1";
    };
    image.onerror = () => { stage.dataset.ready = "error"; };
    image.src = `${assetBase}kanji-assets/${name}.webp`;
    requests.push(image);
  }

  let W, H, cx, cy, radius, unit, dpr;
  let level, kills, combo, hearts, current, enemy, phase, guide, autoGuide;
  let t = 0, age, idle, approach, anim, started, flash, wrong, cast, stamp, pulse, guideTime;
  let pen = null, strokes = [], particles = [], hand = 0;
  let frame = 0, last = 0, visible = true, disposed = false;

  const ink = () => elements[current.element];
  const showing = () => guide || (autoGuide && idle >= 4) || !!wrong;
  const point = ([x, y]) => [cx + (x - 50) * unit, cy + (y - 50) * unit];
  const pretty = w => `${w.glyph} · ${w.name[lang]} · ${w.kana} / ${w.romaji}`;
  function animate(el, frames) {
    if (!motion.matches) el.animate(frames, { duration: 350, easing: "ease-out" });
  }

  function updateHUD() {
    const count = strokes.length, total = current.paths.length, guided = showing();
    stage.dataset.phase = phase;
    stage.dataset.kills = kills;
    stage.dataset.hearts = hearts;
    stage.dataset.word = current.glyph;
    stage.dataset.strokes = count;
    guideButton.setAttribute("aria-pressed", String(guide || (autoGuide && idle >= 4)));
    const finished = phase === "win" || phase === "over";
    guideButton.disabled = finished;
    clearButton.disabled = undoButton.disabled = phase !== "play" || (!pen && !count && !wrong);
    $(".km-count").textContent = `${kills}/${levels[level].words.length}`;
    $(".km-combo b").textContent = `×${combo}`;
    $(".km-combo").setAttribute("aria-label", tr(`Combo ${combo}`, `Sequência de ${combo}`));
    for (const row of board.querySelectorAll(".km-hearts")) {
      row.setAttribute("aria-label", tr(`${hearts} of 3 lives`, `${hearts} de 3 vidas`));
      [...row.children].forEach((heart, i) => { heart.dataset.lost = i >= hearts; });
    }
    pips.setAttribute("aria-label", tr(`${count} of ${total} strokes`, `${count} de ${total} traços`));
    [...pips.children].forEach((pip, i) => pip.classList.toggle("km-full", i < count));
    $(".km-plaque").hidden = hint.hidden = finished;
    if (finished) {
      hit.hidden = true;
      return;
    }
    const n = count + 1;
    hint.dataset.wrong = !!wrong || phase === "hurt";
    if (phase === "hurt") hint.textContent = tr("Hit! Try that kanji again.", "Você perdeu uma vida! Tente de novo.");
    else if (phase === "cast") hint.textContent = tr("Spell cast!", "Feitiço lançado!");
    else if (phase === "impact") hint.textContent = pretty(current);
    else if (wrong) {
      const tip = direction(current, count, pt);
      hint.textContent = wrong.reason === "order"
        ? tr(`Stroke ${n} goes here · ${tip}!`, `Agora o traço ${n} · ${tip}!`)
        : tr(`Stroke ${n} · ${tip}!`, `Traço ${n} · ${tip}!`);
    } else if (guided) {
      hint.textContent = tr(`Start at ${n} and trace the arrow.`, `Comece no ${n} e siga a seta.`);
    } else {
      hint.textContent = tr(`Stroke ${n} of ${total} · Tap Guide for help.`, `Traço ${n} de ${total} · Toque em Guia para ver.`);
    }
    canvas.setAttribute("aria-label", tr(`Draw the kanji for ${current.name[lang]}. `, `Desenhe o kanji de ${current.name[lang]}. `) + hint.textContent);
  }

  function spawn() {
    current = levels[level].words[kills];
    enemy = sprites[(kills + level) % sprites.length];
    phase = "play";
    age = idle = anim = approach = guideTime = pulse = flash = 0;
    cast = wrong = null;
    strokes = [];
    hit.hidden = true;
    $(".km-word").textContent = current.name[lang];
    $(".km-reading").innerHTML = `<span lang="ja">${current.kana}</span> / ${current.romaji} · <span lang="ja">${current.on}</span>`;
    pips.innerHTML = "<i></i>".repeat(current.paths.length);
    updateHUD();
  }

  function start(i) {
    cancelPen();
    level = i;
    combo = kills = stamp = 0;
    hearts = 3;
    started = false;
    guide = i === 0;
    autoGuide = i === 1;
    particles = [];
    review.hidden = true;
    canvas.tabIndex = 0;
    $(".km-name").textContent = levels[i].title[lang];
    $(".km-mode").textContent = levels[i].mode[lang];
    levelButtons.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    tray.innerHTML = levels[i].words.map(w => `<span aria-hidden="true">${i === 0 ? w.glyph : "·"}</span>`).join("");
    spawn();
    visibility();
  }

  function result(win) {
    phase = win ? "win" : "over";
    if (win) {
      sound.victory();
      levelButtons[level].dataset.clear = "true";
    }
    const final = level === levels.length - 1;
    const title = win ? tr("Level clear!", "Nível concluído!") : tr("Out of hearts", "Sem vidas");
    $(".km-review-label").textContent = levelName(levels[level]);
    $(".km-result").textContent = title;
    review.setAttribute("aria-label", title);
    const words = win ? levels[level].words : [current];
    $(".km-list").innerHTML = words.map(w => `<div>
      <strong lang="ja">${w.glyph}</strong>
      <div>${w.name[lang]}<small><span lang="ja">${w.kana}</span> / ${w.romaji}</small></div>
    </div>`).join("");
    nextButton.textContent = win ? final ? tr("Play again", "Jogar de novo") : tr("Next level →", "Próximo nível →") : tr("Try again", "Tentar de novo");
    review.hidden = false;
    canvas.tabIndex = -1;
    updateHUD();
    animate($(".km-card"), [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }]);
    if (board.contains(document.activeElement)) nextButton.focus({ preventScroll: true });
  }

  // The accepted ink snaps onto the writing square. Verify the next stroke
  // against exactly those visible positions, so a miss can't spoil a retry.
  function finishStroke(path) {
    const i = strokes.length;
    const raw = resample(path);
    if (lengthOf(raw) < 2) return updateHUD();
    const verdict = check(current.ref, [...current.paths.slice(0, i), path]);
    idle = guideTime = 0;
    if (!verdict.ok) {
      wrong = { raw, reason: verdict.why, time: t };
      flash = .32;
      sound.wrong();
    } else {
      wrong = null;
      strokes.push({ raw, time: t });
      pulse = 1;
      sound.correct(i);
      const [x, y] = point(current.ref[i].pts.at(-1));
      burst(x, y, 10, 70);
      if (verdict.done) {
        phase = "cast";
        cast = { time: 0, target: project(), launched: false };
      }
    }
    updateHUD();
  }

  function cancelPen() {
    if (!pen) return;
    const id = pen.id;
    pen = null;
    sound.endBrush();
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    updateHUD();
  }
  function undo(clear) {
    if (phase !== "play") return;
    if (!pen) strokes.pop();
    cancelPen();
    if (clear) strokes = [];
    wrong = null;
    idle = guideTime = flash = 0;
    updateHUD();
  }
  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return [50 + ((e.clientX - rect.left) * W / rect.width - cx) / unit,
            50 + ((e.clientY - rect.top) * H / rect.height - cy) / unit];
  }
  function sample(e) {
    const [x, y] = local(e);
    const s = pen.path;
    const distance = Math.hypot(s.at(-2) - x, s.at(-1) - y);
    if (distance <= .65) return;
    s.push(x, y);
    pen.travel += distance;
    if (pen.travel > 5 && !motion.matches) {
      burst(...point([x, y]), 2, 28);
      pen.travel = 0;
    }
  }
  on(canvas, "pointerdown", e => {
    if (phase !== "play" || pen || e.button !== 0 || !e.isPrimary) return;
    const path = local(e);
    if (Math.hypot(path[0] - 50, path[1] - 50) > radius / unit + 5) return;
    e.preventDefault();
    sound.unlock();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    started = true;
    pen = { id: e.pointerId, path, travel: 0 };
    sound.beginBrush();
    undoButton.disabled = false;
  });
  on(canvas, "pointermove", e => {
    if (e.pointerId !== pen?.id) return;
    const events = e.getCoalescedEvents?.();
    if (events?.length) events.forEach(sample);
    else sample(e);
  });
  on(canvas, "pointerup", e => {
    if (e.pointerId !== pen?.id) return;
    sample(e);
    const path = pen.path;
    cancelPen();
    if (path.length > 2) finishStroke(path);
  });
  for (const name of ["pointercancel", "lostpointercapture"]) {
    on(canvas, name, e => { if (e.pointerId === pen?.id) cancelPen(); });
  }
  on(board, "keydown", e => {
    if (phase !== "play" || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "Escape" || e.key === "Backspace") {
      e.preventDefault();
      undo(e.key === "Escape");
    }
  });
  on(clearButton, "click", () => {
    undo(true);
    canvas.focus({ preventScroll: true });
  });
  on(undoButton, "click", () => {
    undo(false);
    canvas.focus({ preventScroll: true });
  });
  on(guideButton, "click", () => {
    guide = guideButton.getAttribute("aria-pressed") !== "true";
    autoGuide = false;
    wrong = null;
    guideTime = 0;
    updateHUD();
  });
  on(muteButton, "click", () => {
    const muted = sound.toggle();
    muteButton.setAttribute("aria-pressed", String(muted));
    muteButton.title = muted ? tr("Unmute", "Ativar som") : soundLabel;
    muteButton.setAttribute("aria-label", muteButton.title);
    muteButton.innerHTML = icon(muted ? "mute" : "sound");
  });
  levelButtons.forEach((b, i) => on(b, "click", () => start(i)));
  on(nextButton, "click", () => {
    start(phase === "win" ? (level + 1) % levels.length : level);
    canvas.focus({ preventScroll: true });
  });

  // Enemy feet and apparent height share one perspective scale. The first
  // opponent runs in place until the player's brush touches the circle.
  function project() {
    const depth = 1 / (1 - .64 * approach);
    const h = Math.min(H * .407 - (W > 620 ? 100 : 82), W * .36) * depth;
    const x = cx + (kills % 2 ? -1 : 1) * (depth - 1) * Math.min(W * .14, 107);
    const y = H * .407 + (depth - 1) * H * .225;
    return { x, y, h, w: h * enemy.width / 480, frame: enemy.frames[Math.floor(anim) % 4] };
  }
  function burst(x, y, count, speed) {
    if (motion.matches) count = Math.ceil(count / 4);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * tau, v = (Math.random() * .9 + .1) * speed;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 35,
        gravity: current.element === "fire" ? -95 : current.element === "moon" ? 16 : 264,
        color: ink()[i % 2], size: Math.random() * 3 + 1,
        born: t, life: .25 + Math.random() * (count > 12 ? .62 : .28),
      });
    }
  }
  function impact() {
    phase = "impact";
    stamp = 0;
    kills++;
    combo++;
    const { x, y, h } = cast.target;
    burst(x, y - h * .56, 78, 305);
    sound.impact();
    const tile = tray.children[kills - 1];
    tile.className = "km-full";
    tile.removeAttribute("aria-hidden");
    tile.textContent = current.glyph;
    tile.title = pretty(current);
    hit.innerHTML = `<span lang="ja">${current.glyph}</span> · ${current.name[lang]}!`;
    hit.hidden = false;
    updateHUD();
    animate(tile, [{ transform: "scale(1.45)", background: "#fff1bf" }, { transform: "scale(1)" }]);
    animate($(".km-combo"), [{ transform: "scale(1.16)" }, { transform: "scale(1)" }]);
  }

  function update(dt) {
    t += dt;
    flash = Math.max(0, flash - dt);
    pulse = Math.max(0, pulse - dt * 2.8);
    hand = mix(hand, pen ? clamp(1 - pen.path.at(-1) / 125) : 0, 1 - Math.exp(-dt * 10));
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (t - p.born > p.life) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.vx *= Math.exp(-dt * 1.6);
    }
    if (phase === "cast") {
      cast.time += dt;
      if (cast.time > .43 && !cast.launched) {
        sound.launch(current.element);
        cast.launched = true;
      }
      if (cast.time > .9) impact();
    } else if (phase === "impact") {
      stamp += dt;
      hit.style.opacity = 1 - smooth((stamp - .62) / .28);
      hit.style.top = `${26 - (motion.matches ? 0 : stamp * 6)}%`;
      if (stamp > .93) {
        if (kills === levels[level].words.length) result(true);
        else spawn();
      }
    } else if (phase === "hurt") {
      stamp += dt;
      if (stamp > .8) {
        if (hearts === 0) result(false);
        else spawn();
      }
    } else if (phase === "play") {
      age += dt;
      guideTime += dt;
      const prev = idle;
      if (!pen) idle += dt;
      if (autoGuide && prev < 4 && idle >= 4) {
        guideTime = 0;
        updateHUD();
      }
      if (wrong && t - wrong.time > 2.4 && !pen) {
        wrong = null;
        updateHUD();
      }
      const speed = pen ? .08 : idle < 1.8 ? .28 : 1;
      anim += dt * enemy.fps * (motion.matches ? .4 : pen ? .28 : 1);
      if (started) approach = clamp(approach + dt * speed / (17 + current.paths.length * 2.7));
      if (approach >= 1 && !pen) {
        approach = 1;
        phase = "hurt";
        combo = stamp = 0;
        hearts--;
        flash = .65;
        wrong = null;
        sound.impact();
        updateHUD();
      }
    }
  }

  function glow(x, y, r, color, amount) {
    if (amount <= 0) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(.34, color + "88");
    g.addColorStop(1, color + "00");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha *= amount;
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  function ring(x, y, r, color, width = 1, start = 0, end = tau) {
    ctx.beginPath();
    ctx.arc(x, y, r, start, end);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function line(pts, width, color, blur = 0) {
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.shadowColor = color;
    ctx.shadowBlur = blur * dpr;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  function diamond(x, y, w, h, color) {
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.lineTo(x, y - h);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawShrine() {
    ctx.fillStyle = "#151a37";
    ctx.fillRect(-10, -10, W + 20, H + 20);
    const bg = images.bg;
    if (bg) {
      // Keep the vanishing point just above the writing circle on both aspects.
      const w = Math.max(W + 14, H * 1.06), h = w * 4 / 3;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bg, cx - w / 2, H * .367 - h * .556, w, h);
    }
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "#090b2044");
    shade.addColorStop(.36, "#090b2000");
    shade.addColorStop(1, "#050516a8");
    ctx.fillStyle = shade;
    ctx.fillRect(-8, -8, W + 16, H + 16);
    const tick = motion.matches ? 0 : t;
    for (let i = 0; i < 34; i++) {
      const x = (i * .618 % 1) * W + Math.cos(i + tick * .5) * 12;
      const y = (H * 100 + H * i * .37 - tick * (8 + i % 7)) % H;
      ctx.globalAlpha = .48 + .34 * Math.sin(i + tick * 2);
      const color = i % 3 ? "#ffe6a1" : "#8cefff";
      if (i % 4 === 0) {
        glow(x, y, 10, color, .35);
        diamond(x, y, 1.7, 3, color);
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawEnemy() {
    const image = images[enemy.image];
    if (!image || phase === "win" || phase === "over") return;
    const { x, y, w, h, frame } = cast?.target ?? project();
    const death = phase === "impact" ? clamp((stamp - .085) / .39) : 0;
    if (death === 1) return;
    const hurt = phase === "hurt" ? clamp(stamp / .61) : 0;
    const sway = motion.matches ? 0 : Math.sin(anim * Math.PI / 2);
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = (1 - death) * (1 - hurt);
    if (kills && !cast) ctx.globalAlpha *= smooth(age / .3);
    ctx.fillStyle = "#0807159e";
    ctx.beginPath();
    ctx.ellipse(0, -2, w * .41, h * .059, 0, 0, tau);
    ctx.fill();
    ctx.translate(w * sway * .019, -Math.abs(sway) * h * .018 - hurt * h * .48);
    ctx.scale(1 - hurt * .7, 1 - hurt * .7);
    const sx = frame * enemy.width;
    ctx.imageSmoothingEnabled = true;
    if (death > 0 && !motion.matches) {
      // Break the actual sprite frame into drifting, shrinking fragments.
      const cols = 6, rows = 8;
      const sw = enemy.width / cols, sh = 480 / rows, dw = w / cols, dh = h / rows;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = Math.sin(i * 73 + j * 57);
          ctx.save();
          ctx.translate((i - 2.5) * dw * (1 + death) + a * 16 * death, (j - 7.5) * dh - (1.4 + a) * h * death * .33);
          ctx.rotate(a * death * 4);
          ctx.scale(1 - death, 1 - death);
          ctx.drawImage(image, sx + i * sw, j * sh, sw, sh, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        }
      }
    } else {
      ctx.drawImage(image, sx, 0, enemy.width, 480, -w / 2, -h, w, h);
      if (phase === "impact") {
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(image, sx, 0, enemy.width, 480, -w / 2, -h, w, h);
      }
    }
    ctx.restore();
  }

  function drawHands() {
    const left = images["hand-left"], right = images["hand-right"];
    if (!left || !right) return;
    const [color, light] = ink();
    const casting = phase === "cast" ? Math.sin(Math.PI * cast.time / .9) : 0;
    const time = motion.matches ? 0 : t;
    const charge = strokes.length / current.paths.length;
    const bob = Math.sin(time * 2.2) * 3;
    const lift = motion.matches ? 0 : pulse * 12 + hand * 29 + casting * 28;
    const ls = Math.min(H * .76, W * .51) / 420;
    const rs = Math.min(H * .62, W * .43) / 420;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(-ls * 22, H + 15 + bob - casting * 9);
    ctx.rotate(Math.sin(time * 1.6) * .014);
    ctx.scale(ls, ls);
    ctx.drawImage(left, 0, -420);
    glow(129, -387, 76, light, .15 + .44 * charge + casting * .45);
    ctx.restore();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(W + 32 * rs, H + 20 + bob - lift * .32);
    ctx.rotate(Math.sin(time * 1.7) * .018 + lift * .0023);
    ctx.scale(rs, rs);
    ctx.drawImage(right, -353, -420);
    glow(-300, -361, 70 + 58 * charge, color, .33 + .44 * charge + pulse * .55);
    glow(-300, -361, 52, light, .25 + casting * .65 + hand * .34);
    ctx.restore();
  }

  function drawCircle() {
    const [color] = ink();
    const tick = motion.matches ? 0 : t;
    const progress = strokes.length / current.ref.length;
    const red = wrong && t - wrong.time < .45;
    const gold = red ? "#ff7383" : "#ffdc90";
    const aqua = red ? "#ff364e" : "#84f2ff";
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(radius / 128, radius / 128);
    const field = ctx.createRadialGradient(0, 0, 6, 0, 0, 128);
    field.addColorStop(0, "#0b1025ec");
    field.addColorStop(.6, "#0e1932dc");
    field.addColorStop(.87, "#152145e8");
    field.addColorStop(1, "#090d24e8");
    ctx.fillStyle = field;
    ctx.beginPath();
    ctx.arc(0, 0, 128, 0, tau);
    ctx.fill();
    ctx.shadowBlur = 11 * dpr;
    ctx.shadowColor = aqua;
    ring(0, 0, 126, aqua, 1.4);
    ctx.shadowBlur = 0;
    ring(0, 0, 121.5, "#b7e6ff70", .8);
    ring(0, 0, 108, gold + "aa");
    ring(0, 0, 104, aqua + "65", .7);
    if (progress > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 13 * dpr;
      ring(0, 0, 126, color, 3.5, -tau / 4, -tau / 4 + progress * tau);
      ctx.shadowBlur = 0;
    }
    ctx.save();
    ctx.rotate(tick * .074);
    for (let i = 0; i < 96; i++) {
      if (i % 12 === 0) {
        diamond(0, -115, 3.6, 6.3, gold);
        diamond(0, -115, 1.5, 3.4, "#263059");
      } else if (i % 3 === 0) {
        diamond(0, -115, 1.7, 3.3, aqua);
      } else {
        ctx.fillStyle = "#daedff95";
        ctx.fillRect(-.5, -117, 1, 3);
      }
      ctx.rotate(tau / 96);
    }
    ctx.restore();
    for (let i = 0; i < 8; i++) {
      ring(0, 0, 129, gold, 1.4, .088, tau / 8 - .088);
      diamond(0, -126, 5.8, i % 2 ? 7 : 10, gold);
      diamond(0, -126, 3.4, 6, "#191f39");
      diamond(0, -126, 1.8, 3.6, aqua);
      // Petal filigree around the perimeter of the practice grid.
      ctx.beginPath();
      ctx.moveTo(-39, -96);
      ctx.quadraticCurveTo(-14, -96, 0, -85);
      ctx.quadraticCurveTo(14, -96, 39, -96);
      ctx.strokeStyle = "#9cefff40";
      ctx.lineWidth = .85;
      ctx.stroke();
      ctx.rotate(tau / 8);
    }
    ctx.setLineDash([3, 5]);
    line([[-84, 0], [84, 0]], 1, "#d5efff30");
    line([[0, -84], [0, 84]], 1, "#d5efff30");
    ctx.setLineDash([]);
    glow(0, 0, 125, color, .07 + progress * .12 + pulse * .13);
    ctx.restore();
  }

  function drawGuide() {
    const i = strokes.length;
    const pts = current.ref[i].pts.map(point);
    const [x, y] = pts[0];
    const age = motion.matches ? 1.1 : guideTime;
    const u = smooth((age % 1.85) / 1.18);
    const tip = u * (pts.length - 1);
    const a = Math.min(pts.length - 2, Math.floor(tip));
    const comet = pts[a].map((v, j) => mix(v, pts[a + 1][j], tip - a));
    const angle = Math.atan2(pts.at(-1)[1] - pts.at(-2)[1], pts.at(-1)[0] - pts.at(-2)[0]);
    const pulse = (Math.sin(age * (wrong ? 13 : 4.5)) + 1) / 2;
    ctx.save();
    ctx.globalAlpha = pen ? .55 : 1;
    line(pts, 8, "#45dbea80", 9);
    line(pts, 2.6, "#baffff");
    if (u > 0) {
      const trail = [...pts.slice(0, a + 1), comet];
      line(trail, 5, "#ffbb56", 11);
      line(trail, 2.5, "#fff8c6");
      glow(...comet, 17, "#ffe49b", .8);
      diamond(...comet, 3.3, 6.6, "#fffbea");
    }
    ctx.save();
    ctx.translate(...pts.at(-1));
    ctx.rotate(angle);
    const size = wrong ? 1.2 + pulse * .25 : 1;
    ctx.scale(size, size);
    line([[-8, -7], [1, 0], [-8, 7]], 5, "#163344");
    line([[-8, -7], [1, 0], [-8, 7]], 3, "#a3ffff", 6);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, 10.5, 0, tau);
    ctx.fillStyle = "#ffdd90";
    ctx.fill();
    ring(x, y, 11, "#442934", 1.5);
    ring(x, y, 13 + pulse * 4, "#ffdc8baf", 1.2);
    ctx.fillStyle = "#1b1830";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 13px Inter,system-ui,sans-serif";
    ctx.fillText(String(i + 1), x, y + .5);
    ctx.restore();
  }

  function brush(pts, size, color, light) {
    // Lay down a pressure-shaped ribbon with a pointed release.
    const edge = [], back = [];
    for (let j = 0; j < pts.length; j++) {
      const prev = pts[Math.max(0, j - 1)], next = pts[Math.min(pts.length - 1, j + 1)];
      const angle = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
      const u = j / (pts.length - 1);
      const r = size * (.32 + .68 * Math.sin(Math.PI * (.15 + u * .85)) ** .7) * (1 - .75 * u ** 9);
      const dx = Math.sin(angle) * r, dy = Math.cos(angle) * r;
      edge.push([pts[j][0] - dx, pts[j][1] + dy]);
      back.push([pts[j][0] + dx, pts[j][1] - dy]);
    }
    ctx.beginPath();
    ctx.moveTo(...edge[0]);
    for (const p of edge) ctx.lineTo(...p);
    for (const p of back.reverse()) ctx.lineTo(...p);
    ctx.closePath();
    ctx.shadowBlur = 12 * dpr;
    ctx.shadowColor = color;
    ctx.fillStyle = light;
    ctx.fill();
    ctx.shadowBlur = 0;
    line(pts, 1.7, "#fffce3");
  }
  function drawInk() {
    const [color, light] = ink();
    const guided = showing();
    const preview = level === 1 && autoGuide ? 1 - smooth((age - 1.3) / .9) : 0;
    if (phase === "play" && (guided || preview > 0)) {
      ctx.save();
      ctx.globalAlpha = guided ? .29 : .46 * preview;
      for (const ref of current.ref.slice(strokes.length)) line(ref.pts.map(point), 7, "#d3f9ff");
      ctx.restore();
    }
    ctx.save();
    if (phase === "cast") ctx.globalAlpha = 1 - smooth((cast.time - .21) / .2);
    strokes.forEach(({ raw, time }, i) => {
      const u = smooth((t - time) / .21);
      const pts = current.ref[i].pts.map(([x, y], j) => point([mix(raw[j][0], x, u), mix(raw[j][1], y, u)]));
      brush(pts, 4.7 + 2 * (1 - u), color, light);
      if (u < 1) glow(...pts[Math.floor(u * (pts.length - 1))], 19, light, .95);
    });
    ctx.restore();
    if (phase !== "play") return;
    if (wrong) {
      ctx.save();
      ctx.globalAlpha = 1 - smooth((t - wrong.time) / .52);
      line(wrong.raw.map(point), 6, "#ff3156", 10);
      ctx.restore();
    }
    if (guided) drawGuide();
    if (pen) {
      const s = pen.path, pts = [];
      for (let i = 0; i < s.length; i += 2) pts.push(point([s[i], s[i + 1]]));
      line(pts, 7, "#4de0ff", 12);
      line(pts, 3, "#e8fffe");
      glow(...pts.at(-1), 18, "#b9ffff", .62);
    }
  }

  function drawSpell() {
    const [color, light] = ink();
    const { time, target } = cast;
    const tx = target.x, ty = target.y - target.h * .56;
    if (phase === "impact") {
      const u = clamp((stamp - .08) / .52);
      glow(tx, ty, 110 + 55 * u, light, (1 - u) * .95);
      ring(tx, ty, 16 + smooth(u) * 112, color, 4 * (1 - u) + .01);
      return;
    }
    const morph = smooth((time - .19) / .21);
    const u = clamp((time - .43) / .47) ** 1.65;
    const size = radius * mix(1.46, .4, u);
    const x = mix(cx, tx, u), y = mix(cy - 21 * morph, ty, u) - Math.sin(u * Math.PI) * 23;
    ctx.save();
    ctx.globalAlpha = morph;
    glow(x, y, size * .9, color, .77);
    if (u > 0) {
      for (let i = 0; i < 4; i++) {
        const d = Math.random() * size * .5;
        burst(x + (Math.random() - .5) * size * .58, y + d, 1, 70);
      }
    }
    // Distinct elemental textures around the seal, leaving its center readable.
    for (let i = 0; i < 12; i++) {
      const a = tau * i / 12 + time * 3;
      const r = size * (.5 + .06 * Math.sin(5 * a + time * 6));
      const dx = x + Math.cos(a) * r, dy = y + Math.sin(a) * r;
      if (current.element === "water") {
        ring(x, y, r, i % 2 ? color : light, size * .017, a, a + .74);
      } else if (current.element === "fire") {
        glow(dx, dy - size * .05, size * .19, color, .77);
        diamond(dx, dy, size * .033, size * .112, light);
      } else if (current.element === "jade") {
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(a + .52);
        diamond(0, 0, size * .026, size * .077, light);
        ctx.restore();
      } else {
        diamond(dx, dy, size * .018, size * .053, light);
        if (current.element === "moon") ring(x, y, size * .52, "#def4ffbf", 1.5, a, a + .39);
      }
    }
    ctx.shadowColor = color;
    ctx.shadowBlur = 18 * dpr;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${size}px "Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP","Noto Serif JP",serif`;
    ctx.fillStyle = "#fffbe3";
    ctx.fillText(current.glyph, x, y);
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    const shake = motion.matches ? 0 : phase === "impact" ? clamp((.29 - stamp) * 5) * 6 : flash * 10;
    if (shake > 0 && !pen) ctx.translate(Math.sin(t * 123) * shake, Math.cos(t * 93) * shake);
    drawShrine();
    drawEnemy();
    if (phase === "play" || phase === "cast" || phase === "hurt") {
      ctx.save();
      if (phase === "cast") ctx.globalAlpha = 1 - smooth((cast.time - .26) / .42);
      if (phase === "hurt") ctx.globalAlpha = .44;
      drawCircle();
      drawInk();
      ctx.restore();
    }
    drawHands();
    if (phase === "cast" || phase === "impact") drawSpell();
    ctx.globalCompositeOperation = "lighter";
    for (const p of particles) {
      ctx.globalAlpha = clamp(1 - (t - p.born) / p.life);
      diamond(p.x, p.y, p.size * .65, p.size * 1.4, p.color);
    }
    ctx.restore();
    const danger = clamp((approach - .78) / .22);
    if (flash > 0 || (danger && phase === "play")) {
      const g = ctx.createRadialGradient(cx, cy, radius * .5, cx, cy, Math.max(W, H) * .64);
      g.addColorStop(0, "#ff153000");
      g.addColorStop(1, "#ff1530");
      ctx.globalAlpha = clamp(flash * 2 + danger * .44);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }

  function resize() {
    W = stage.clientWidth;
    H = stage.clientHeight;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    cx = W / 2;
    cy = H * .649;
    radius = Math.min(H * .231, W * .41);
    unit = radius / 68;
    if (phase === "cast") cast.target = project();
    if (W && H) draw();
  }
  function loop(now) {
    frame = 0;
    if (disposed || document.hidden || !visible) return;
    const dt = last ? Math.min(.06, (now - last) / 1000) : 0;
    last = now;
    if (W && H) {
      update(dt);
      draw();
    }
    if (phase === "win" || phase === "over") last = 0;
    else frame = requestAnimationFrame(loop);
  }
  function visibility() {
    if (document.hidden || !visible) {
      cancelPen();
      cancelAnimationFrame(frame);
      last = frame = 0;
    } else if (!disposed && !frame) frame = requestAnimationFrame(loop);
  }

  start(0);
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    visibility();
  });
  viewport.observe(stage);
  on(document, "visibilitychange", visibility);
  on(window, "blur", cancelPen);
  return function cleanup() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    viewport.disconnect();
    listeners.abort();
    cancelPen();
    for (const image of requests) image.onload = image.onerror = null;
    for (const animation of board.getAnimations({ subtree: true })) animation.cancel();
    sound.close();
    board.remove();
  };
}

