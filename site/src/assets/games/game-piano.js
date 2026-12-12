// Score time is independent of wall time. The two hands share the same playhead.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const sharp = (m) => [1, 3, 6, 8, 10].includes(m % 12);
const letters = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const solfege = ["Dó", "Dó♯", "Ré", "Ré♯", "Mi", "Fá", "Fá♯", "Sol", "Sol♯", "Lá", "Lá♯", "Si"];
const gold = "#eec87d", blue = "#78a9d6";

function repertoire(pt) {
  function piece(title, bpm, division, beats, range, melody, accompaniment) {
    const unit = 60 / bpm / division;
    const right = [], left = [];
    let end = 0;
    // A single pitch lasts one subdivision. Pairs specify pitch and duration, zero is a rest.
    for (const step of melody) {
      const [m, length] = Array.isArray(step) ? step : [step, 1];
      if (m) right.push({ m, t: end * unit, d: length * unit });
      end += length;
    }
    for (const [start, length, ...chord] of accompaniment) {
      for (const m of chord) left.push({ m, t: start * unit, d: length * unit, left: true });
    }
    const weight = Array(12).fill(0);
    for (const n of [...right, ...left]) weight[n.m % 12] += n.d;
    const total = weight.reduce((a, b) => a + b);
    return { title, bpm, beat: division * unit, beats, range, right, left, duration: end * unit,
      palette: weight.map((d) => d >= total * .02) };
  }

  // 3/8, sixteenth-note subdivisions. The pickup precedes the first full bar by two notes.
  const pickup = [76, 75, 76, 75, 76, 71, 74, 72];
  const refrain = [...pickup, [69, 3], 60, 64, 69, [71, 3], 64, 68, 71, [72, 3], 64,
    ...pickup, [69, 3], 60, 64, 69, [71, 3], 62, 72, 71];
  const bridge = [[69, 3], 71, 72, 74, [76, 3], 67, 77, 76, [74, 3], 65, 76, 74,
    [72, 3], 64, 74, 72, [71, 3], 64, 76, [0, 2], 76, 76, [0, 2], 75, 76, [0, 2], 75];
  const arp = [];
  const am = [45, 52, 57], e = [40, 52, 56];
  function roll(t, notes) {
    notes.forEach((m, i) => arp.push([t + i, i === 2 ? 3.6 : 1.7, m]));
  }
  for (const t of [0, 84]) {
    [am, e, am, null, am, e, am].forEach((notes, i) => { if (notes) roll(t + 8 + i * 6, notes); });
  }
  roll(50, [48, 55, 60]);
  roll(56, [43, 55, 59]);
  roll(62, am);
  roll(68, [40, 52, 64]);
  arp.push([73, 1, 64], [74, 1, 76], [77, 1, 75], [78, 1, 76], [81, 1, 75], [82, 1, 76]);
  arp.sort((a, b) => a[0] - b[0]);

  const theme = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64];
  const chords = [];
  const C = [48, 52, 55], G = [43, 50, 59], F = [41, 48, 57], G7 = [43, 53, 59];
  [C, G7, C, G, F, C, C, G, C, G7, C, G, F, C, G7, C].forEach(([bass, ...chord], i) => {
    chords.push([i * 2, 1.88, bass], [i * 2 + 1, .91, ...chord]);
  });

  // Gmaj7 and Dmaj7. The bass sustains under the two-beat chord.
  const waltz = [];
  for (let i = 0; i < 10; i++) {
    waltz.push([3 * i, 2.94, i % 2 ? 38 : 43], [3 * i + 1, 1.96, ...(i % 2 ? [57, 61, 66] : [59, 62, 66])]);
  }
  const air = [0, 78, 81, 79, 78, 73, 71, 73, 74, [69, 3]];
  return [
    piece("Für Elise", 136, 2, 3, [52, 79], [...refrain, ...bridge, ...refrain, [69, 4]], arp),
    piece(pt ? "Ode à Alegria" : "Ode to Joy", 84, 1, 4, [43, 69],
      [...theme, [64, 1.5], [62, .5], [62, 2], ...theme, [62, 1.5], [60, .5], [60, 2]], chords),
    piece(pt ? "Gymnopédie n.º 1" : "Gymnopédie No. 1", 62, 1, 3, [55, 83],
      [...air, [66, 6], ...air], waltz),
  ];
}

const roots = [78, 72, 66, 60, 54, 48, 84];

function instrument(assetBase, signal) {
  let ctx, bus, master, wave;
  const samples = new Map(), voices = new Set();
  const Audio = window.AudioContext || window.webkitAudioContext;

  async function load(root, layer) {
    try {
      const res = await fetch(`${assetBase}piano-samples/p${root}${layer}.mp3`, { signal });
      if (!res.ok || signal.aborted) return;
      const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
      if (signal.aborted) return;
      // Skip encoder padding, leaving a small lead-in for the hammer transient.
      const data = buffer.getChannelData(0);
      const onset = data.findIndex((x) => Math.abs(x) > .0015);
      if (onset < 0) return;
      const pair = samples.get(root) || {};
      pair[layer] = { buffer, offset: Math.max(0, onset / buffer.sampleRate - .002) };
      samples.set(root, pair);
    } catch { /* Each unavailable layer can fall back independently. */ }
  }

  function unlock() {
    if (!Audio || signal.aborted) return;
    if (!ctx) {
      try { ctx = new Audio({ latencyHint: "interactive" }); } catch { return; }
      bus = ctx.createGain();
      master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 3;
      comp.attack.value = .004;
      comp.release.value = .22;
      bus.connect(comp);
      comp.connect(master).connect(ctx.destination);
      const harmonics = [0, 1, .51, .31, .18, .1, .065, .03, .02, .012];
      wave = ctx.createPeriodicWave(new Float32Array(harmonics.length), Float32Array.from(harmonics));

      // Defer room construction and I/O so a first keystroke can sound immediately.
      queueMicrotask(() => {
        if (signal.aborted) return;
        const ir = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 1.55), ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = ir.getChannelData(ch);
          let low = 0;
          for (let i = Math.ceil(ctx.sampleRate * .014); i < d.length; i++) {
            low += .34 * (Math.random() * 2 - 1 - low);
            d[i] = low * Math.exp(-3.5 * i / ctx.sampleRate);
          }
        }
        const room = ctx.createConvolver(), send = ctx.createGain();
        room.buffer = ir;
        send.gain.value = .22;
        bus.connect(send).connect(room).connect(comp);
        for (const root of roots) for (const layer of ["s", "l"]) load(root, layer);
      });
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }

  function play(m, velocity, duration, left = false, damp = false) {
    if (!ctx || signal.aborted) return;
    const now = ctx.currentTime;
    const freq = 440 * 2 ** ((m - 69) / 12);
    const root = clamp(Math.round(m / 6) * 6, 48, 84);
    const pair = samples.get(root);
    const filter = ctx.createBiquadFilter(), damper = ctx.createGain();
    filter.Q.value = .45;
    filter.frequency.value = damp ? Math.max(420, freq * 1.45) : left ? 2750 : 1800 + 14500 * velocity ** 2;
    filter.connect(damper).connect(bus);
    const sources = [];
    function add(source, target, level, offset) {
      const gain = ctx.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(target);
      if (offset == null) source.start(now);
      else source.start(now, offset);
      sources.push(source);
    }

    if (pair) {
      const mix = pair.s && pair.l ? clamp((velocity - .36) / .4, 0, 1) * Math.PI / 2 : pair.l ? Math.PI / 2 : 0;
      for (const [layer, weight, ref] of [[pair.s, Math.cos(mix), .36], [pair.l, Math.sin(mix), .76]]) {
        if (!layer || weight < .001) continue;
        const src = ctx.createBufferSource();
        src.buffer = layer.buffer;
        src.playbackRate.value = 2 ** ((m - root) / 12);
        add(src, filter, weight * Math.min(1.5, (velocity / ref) ** .8), layer.offset);
      }
    } else {
      const envelope = ctx.createGain(), peak = .34 * velocity;
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(peak, now + .004);
      envelope.gain.setTargetAtTime(.45 * peak, now + .005, .073);
      envelope.gain.setTargetAtTime(0, now + .19, clamp(1.35 - (m - 40) * .019, .45, 1.4));
      envelope.connect(filter);
      filter.frequency.setTargetAtTime(Math.min(filter.frequency.value, freq * 3), now + .01, .083);
      for (const [cents, level] of [[0, 1], [3.8, .45], [-4.1, .3]]) {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(wave);
        osc.frequency.value = freq;
        osc.detune.value = cents;
        add(osc, envelope, level);
      }
    }

    damper.gain.value = damp ? .34 : left ? .61 : .88;
    const tau = damp ? .04 : m < 55 ? .16 : m < 72 ? .105 : .083;
    let end = Infinity, pending = sources.length;
    function release(at = ctx.currentTime) {
      const t = Math.max(now + .075, at);
      if (t >= end || !pending) return;
      end = t;
      damper.gain.cancelScheduledValues(t);
      damper.gain.setTargetAtTime(0, t, tau);
      for (const s of sources) s.stop(t + 7 * tau);
    }
    function silence() {
      damper.disconnect();
      for (const s of sources) s.stop();
    }
    for (const s of sources) s.onended = () => {
      if (--pending === 0) {
        damper.disconnect();
        voices.delete(silence);
      }
    };
    voices.add(silence);
    release(now + duration);
    return release;
  }

  function stop() {
    for (const silence of voices) silence();
    voices.clear();
  }
  function mute(on) {
    if (!ctx) return;
    master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, .006);
    if (on) stop();
  }
  function close() {
    stop();
    samples.clear();
    if (ctx) ctx.close().catch(() => {});
  }
  return { unlock, play, mute, stop, close, get ready() { return ctx?.state === "running"; } };
}

const styles = `
.game-board.gm-ph {
  --metal:#eec87d; --ivory:#f4efe6; --line:rgba(255,255,255,.07); --muted:#a2a3aa;
  --mono:"JetBrains Mono",ui-monospace,monospace;
  position:relative; isolation:isolate; box-sizing:border-box; width:100%; min-width:0; overflow:hidden; container-type:inline-size;
  background:#0c0d10; color:var(--ivory); font:500 13px/1.4 Inter,system-ui,sans-serif;
  border:1px solid rgba(255,255,255,.085); border-radius:15px; box-shadow:0 18px 44px -18px #0009,0 4px 12px -6px #0006;
  user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent; font-variant-numeric:tabular-nums;
}
.gm-ph *, .gm-ph *::after,.gm-ph *::before {box-sizing:border-box}
.gm-ph [hidden] {display:none!important}
.gm-ph button {
  display:inline-flex; justify-content:center; align-items:center; flex-shrink:0; min-height:0; min-width:0;
  padding:0; border:0; outline-offset:2px; cursor:pointer; color:inherit; font:inherit; line-height:1;
  background:transparent; border-radius:6px; transition:background-color .15s,color .15s,transform .09s; touch-action:manipulation;
}
@media (hover:hover) {
  .gm-ph :is(.ph-tools,.ph-actions) button:hover {background-color:#ffffff1a; color:white}
  .gm-ph :is(.ph-modes,.ph-levels) button:hover {color:white}
}
.gm-ph :is(.ph-tools,.ph-levels,.ph-actions) button:active {transform:scale(.95)}
.game-board.gm-ph :focus-visible,.game-board.gm-ph:focus-visible {outline:2px solid var(--metal)}
.game-board.gm-ph:focus-visible {outline:1px solid #eec87db3; outline-offset:-1px}
.gm-ph svg {display:block; width:17px; height:17px; flex-shrink:0}
.gm-ph .ph-top,.gm-ph .ph-levels,.gm-ph .ph-tools,.gm-ph .ph-modes,.gm-ph .ph-hud,.gm-ph .ph-foot,.gm-ph .ph-info {
  display:flex; align-items:center; white-space:nowrap;
}
.gm-ph .ph-top {
  position:relative; height:52px; padding:0 12px 0 18px; gap:15px;
  background:linear-gradient(105deg,#ffffff04,transparent 55%),#111317; border-bottom:1px solid var(--line);
}
.game-board.gm-ph h3 {
  font:400 clamp(20px,3.25cqw,24px)/1.2 Georgia,"Times New Roman",serif; letter-spacing:-.025em;
  color:var(--ivory); margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0;
}
.gm-ph .ph-levels {color:var(--muted)}
.gm-ph .ph-levels button {position:relative; width:31px; height:32px; font:400 14px Georgia,serif; border-radius:50%}
.gm-ph .ph-levels button[aria-pressed=true] {color:var(--metal)}
.gm-ph .ph-levels button[aria-pressed=true]::before {
  content:""; position:absolute; width:27px; height:27px; border:1px solid #eec87d66; border-radius:50%;
}
.gm-ph .ph-levels [data-solved=true]::after {content:""; position:absolute; width:10px; height:1px; background:var(--metal); top:calc(50% + 9px)}
.gm-ph .ph-modes {margin-left:auto; color:var(--muted); font-size:12.5px}
.gm-ph .ph-modes button {
  height:40px; padding:0 clamp(9px,1.6cqw,16px); text-decoration:underline 1.5px transparent;
  text-underline-offset:7px; text-decoration-skip-ink:none; transition:color .15s,text-decoration-color .15s;
}
.gm-ph .ph-modes button:last-child {min-width:66px; padding-inline:9px}
.gm-ph .ph-modes button[aria-pressed=true] {color:var(--ivory); text-decoration-color:var(--metal)}
.gm-ph .ph-tools {color:#b5b6bc; position:relative; padding-left:12px}
.gm-ph .ph-tools::before {content:""; position:absolute; left:0; height:17px; width:1px; background:#ffffff1a}
.gm-ph .ph-tools button {width:32px; height:34px}
.gm-ph .ph-meter {position:absolute; inset:auto 0 -1px; height:2px; background:#ffffff06; pointer-events:none}
.gm-ph .ph-meter i {display:block; height:100%; background:var(--metal); transition:width .18s ease-out}
.gm-ph .ph-stage {
  position:relative; height:294px;
  background:radial-gradient(ellipse at 50% 55%,transparent 42%,#0003),linear-gradient(#090a0e,#0e1016);
}
.gm-ph .ph-stage canvas {display:block; width:100%; height:100%; touch-action:pan-y; mask-image:linear-gradient(#0003,#000 35px)}
.gm-ph .ph-hud {
  position:absolute; inset:0 0 auto; padding:12px 18px 40px; gap:16px; pointer-events:none;
  background:radial-gradient(ellipse 90px 64px at 22px 0,#090a0ed9 28%,transparent),
    radial-gradient(ellipse 152px 64px at right top,#090a0ec9 32%,transparent);
  font:500 11.5px/1.3 var(--mono); color:#d3d2cfe6; text-shadow:0 1px 3px #000,0 0 8px #090a0e;
}
.gm-ph .ph-hud > * {pointer-events:auto}
.gm-ph .ph-count {margin-right:auto}
.gm-ph .ph-count span {color:var(--muted)}
.gm-ph .ph-combo {color:var(--metal)}
.gm-ph .ph-midi {color:#a0c4e2}
.gm-ph .ph-toast {
  position:absolute; z-index:1; top:12px; left:50%; transform:translateX(-50%); font-size:12px;
  width:max-content; max-width:94%; padding:7px 14px; color:var(--ivory); text-align:center; background:#141519f5;
  border:1px solid var(--line); border-radius:8px; pointer-events:none;
}
.gm-ph .ph-keys {
  position:relative; height:134px; isolation:isolate; touch-action:none; background:#08080a;
  border-top:6px solid #09090b;
}
.gm-ph .ph-keys::after {
  content:""; position:absolute; inset:-6px 0 auto; height:24px; z-index:4; pointer-events:none;
  background:linear-gradient(#201f21,#09090b 3px,#9b3543 3px,#58101b 6px,#09070985 6px,#110c1026 12px,transparent);
}
.gm-ph .ph-key {
  position:absolute; top:0; height:calc(100% - 5px); border-radius:0 0 4px 4px;
  flex-direction:column; justify-content:flex-end; gap:4px; padding-bottom:10px; border-right:1px solid #232124;
  box-shadow:inset 0 -1px #fff, inset 0 -2px 1px #c8c5be,0 4px #908d86;
  color:#514f4b; font-size:12px; background:linear-gradient(90deg,#392f281a,transparent 10%,transparent 92%,#584c3b19),
    linear-gradient(#c6c1b8,#eeeae2 16%,#fbfaf5 70%,#f2efe8 95%,#fff 99%);
  transform-origin:top; transition:transform .09s,box-shadow .09s; touch-action:none;
}
.gm-ph .ph-black {
  height:56%; z-index:2; padding-bottom:9px; border:1px solid #060607; border-top:0; border-radius:0 0 3px 3px;
  background:linear-gradient(90deg,#060608,#37373b 9%,#151517 16%,#0b0b0e 79%,#303034 91%,#09090b 98%);
  box-shadow:0 4px 0 #060608,1px 6px 6px #130e0b73,inset 0 -3px #17171a,inset 0 -4px #434347;
}
.gm-ph .ph-key::before {
  content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none; opacity:0;
  background:linear-gradient(90deg,#a064262b,transparent 12%,#ffffff24 72%,#985d2021),linear-gradient(#c58f3f,#efc374 48%,#ffe2a6);
  box-shadow:inset 0 0 0 1px #dcaf61,inset 0 -3px 2px #fff8,0 0 13px #eec87d54; transition:opacity .13s;
}
.gm-ph .ph-key:is(.ph-prompt,.ph-down)::before {opacity:1}
.gm-ph .ph-key.ph-down::before {background:linear-gradient(#ba8238,#f3ca7e 54%,#fff0cc)}
.gm-ph .ph-key.ph-bass::before {background:linear-gradient(#4678a4,#a5cbed); box-shadow:inset 0 -3px #6795be,0 0 12px #78a9d66b}
.gm-ph .ph-key.ph-soft::before {background:#b8babc; box-shadow:inset 0 -3px #86888d; opacity:.8}
.gm-ph .ph-key.ph-down {transform:translateY(3px); box-shadow:0 1px #57534c; transition:transform .035s}
.gm-ph .ph-key > * {position:relative; pointer-events:none}
.gm-ph .ph-key b {font-weight:530; line-height:14px}
.gm-ph .ph-key[data-c] b {font-weight:680; color:#292827}
.gm-ph .ph-key span {font:500 10.5px/1.2 var(--mono); color:#817e76}
.gm-ph .ph-black span {color:#9a999c}
.gm-ph .ph-key:is(.ph-prompt,.ph-down) :is(span,b) {color:#312310; font-weight:720}
.gm-ph .ph-key:is(.ph-prompt,.ph-down) span {font-size:12px}
.gm-ph .ph-foot {height:40px; padding:0 18px; font-size:12px; color:var(--muted); border-top:1px solid var(--line)}
.gm-ph .ph-help {color:var(--ivory)}
.gm-ph .ph-help b {font:500 11.5px var(--mono); color:var(--metal)}
.gm-ph .ph-auto::before,.gm-ph .ph-credit::before {content:"·"; color:#797a81; margin:0 9px}
.gm-ph .ph-info {margin-left:auto; font:500 11.5px var(--mono)}
.gm-ph .ph-credit {color:inherit; text-decoration:none}
.gm-ph .ph-credit:hover {color:white}
.gm-ph .ph-end {
  position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;
  gap:10px; background:radial-gradient(ellipse at 50% 80%,#262321,#0c0d10); text-align:center;
}
.gm-ph .ph-end strong {font:400 28px/1.12 Georgia,serif; color:var(--ivory)}
.gm-ph .ph-stars {display:flex; gap:7px; color:var(--metal); filter:drop-shadow(0 0 10px #ebae4a47)}
.gm-ph .ph-stars svg {width:26px; height:26px}
.gm-ph .ph-stars svg:nth-child(2) {transform:translateY(-4px) scale(1.2)}
.gm-ph .ph-score {color:#d4d3d2}
.gm-ph .ph-actions {display:flex; gap:9px; margin-top:6px}
.gm-ph .ph-actions button {height:36px; padding:0 15px; font-size:12px; background-color:#ffffff12}
.gm-ph .ph-actions .ph-primary {color:#302313; font-weight:600; background:var(--metal)}
.gm-ph .ph-actions .ph-primary:hover {color:#211804; background:#ffdb98}
@container (max-width:710px) {
  .gm-ph .ph-top {padding:0 8px 0 14px; gap:8px}
  .gm-ph .ph-tools {padding-left:6px}
  .gm-ph .ph-levels button {width:29px}
  .gm-ph .ph-hud,.gm-ph .ph-foot {padding-inline:14px}
  .gm-ph .ph-foot,.gm-ph .ph-info {font-size:11px}
}
@container (max-width:620px) {
  .gm-ph .ph-top {
    display:grid; height:84px; grid-template-columns:auto 1fr auto; grid-template-rows:43px 40px;
    gap:0 8px; padding:0 8px 0 14px;
  }
  .game-board.gm-ph h3 {font-size:clamp(17px,5.2cqw,22px)}
  .gm-ph .ph-levels button {width:32px; height:36px}
  .gm-ph .ph-tools {padding:0}
  .gm-ph .ph-tools::before {display:none}
  .gm-ph .ph-tools button {width:35px; height:38px}
  .gm-ph .ph-modes {grid-row:2; grid-column:1/-1; width:100%; margin:0}
  .gm-ph .ph-modes button {flex:1; padding:0}
  .gm-ph .ph-hud {padding:10px 12px 40px; gap:12px; font-size:11px}
  .gm-ph .ph-stage {height:clamp(212px,56cqw,262px)}
  .gm-ph .ph-keys {height:116px}
  .gm-ph .ph-key {padding-bottom:8px; gap:3px; font-size:11px}
  .gm-ph .ph-black {height:54%}
  .gm-ph .ph-key span {font-size:10px}
  .gm-ph .ph-foot {padding:0 12px}
  .gm-ph .ph-auto::before,.gm-ph .ph-credit::before {margin:0 6px}
  .gm-ph .ph-toast {top:34px}
  .gm-ph .ph-end {gap:7px; font-size:12px}
  .gm-ph .ph-end strong {font-size:22px}
  .gm-ph .ph-actions {gap:6px; margin-top:2px}
  .gm-ph .ph-actions button {font-size:11.5px; padding:0 11px}
}
@container (max-width:470px) {
  .gm-ph .ph-auto {display:none}
  .gm-ph .ph-info,.gm-ph .ph-help b {font-size:10.5px}
  .gm-ph .ph-top {gap:0 9px; padding-inline:12px 6px}
  .gm-ph .ph-levels button,.gm-ph .ph-tools button {width:29px}
}
@container (max-width:350px) {
  .gm-ph .ph-top {gap:0 5px}
  .game-board.gm-ph h3 {font-size:clamp(14px,5cqw,17px)}
  .gm-ph .ph-levels button,.gm-ph .ph-tools button {width:26px}
  .gm-ph .ph-levels button[aria-pressed=true]::before {width:24px; height:24px}
  .gm-ph .ph-foot {padding-inline:8px}
  .gm-ph .ph-credit::before {margin:0 4px}
  .gm-ph .ph-key {font-size:10px}
}
@media (prefers-reduced-motion:reduce) {.gm-ph *,.gm-ph *::before {transition:none!important}}
`;

const paths = {
  reset: "M3 11a9 9 0 1 1 2.4 7M3 4v7h7",
  sound: "M11 5 6 9H2v6h4l5 4zM15 9q3 3 0 6M18 6q6 6 0 12",
  muted: "M11 5 6 9H2v6h4l5 4zM16 9l6 6m-6 0 6-6",
  midi: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M6 12v.6M8 8v.6M12 6v.6M16 8v.6M18 12v.6M10 21v-3h4v3",
  star: "m12 2 3 6.2 7 .9-5.1 5 .9 7-5.8-3.2-6 3.2 1-7-5-5 7-1z",
};
const icon = (name, fill = false) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;

function shell(container, pieces, t) {
  const tool = (name, label, svg) =>
    `<button type="button" data-action="${name}" aria-label="${label}" title="${label}">${icon(svg)}</button>`;
  const modes = [t("Learn", "Aprender"), t("Rhythm", "No ritmo"), t("Listen", "Ouvir")];
  const descriptions = [t("Wait for each note", "Esperar cada nota"), t("Play in time", "Toque no ritmo"), t("Listen to both hands", "Ouça as duas mãos")];
  container.innerHTML = `<div class="game-board gm-ph" data-gm-ph tabindex="0" role="group" aria-label="Piano Hero">
    <style>${styles}</style>
    <div class="ph-top">
      <h3></h3>
      <div class="ph-levels" role="group" aria-label="${t("Level", "Nível")}">
        ${pieces.map(({ title }, i) => `<button type="button" data-lv="${i}" title="${title}" aria-label="${title}">${"I".repeat(i + 1)}</button>`).join("")}
      </div>
      <div class="ph-modes" role="group" aria-label="${t("Mode", "Modo")}">
        ${modes.map((label, i) => `<button type="button" data-mode="${i}" title="${descriptions[i]}">${label}</button>`).join("")}
      </div>
      <div class="ph-tools">
        ${tool("midi", t("Connect MIDI keyboard", "Conectar teclado MIDI"), "midi")}
        ${tool("reset", t("Restart piece", "Recomeçar a peça"), "reset")}
        ${tool("mute", t("Mute", "Silenciar"), "sound")}
      </div>
      <div class="ph-meter"><i></i></div>
    </div>
    <div class="ph-stage">
      <canvas aria-hidden="true"></canvas>
      <div class="ph-hud">
        <span class="ph-count" role="progressbar" aria-label="${t("Progress", "Progresso")}"></span>
        <span class="ph-midi" title="${t("MIDI connected", "MIDI conectado")}" hidden>MIDI</span>
        <span class="ph-accuracy" title="${t("Accuracy", "Precisão")}"></span>
        <span class="ph-combo"></span>
      </div>
      <div class="ph-toast" role="status" hidden></div>
      <div class="ph-end" role="status" hidden>
        <div class="ph-stars"></div>
        <strong></strong>
        <div class="ph-score"></div>
        <div class="ph-actions">
          <button type="button" data-action="practice"></button>
          <button type="button" data-action="next" class="ph-primary">${t("Next piece", "Próxima peça")} →</button>
        </div>
      </div>
    </div>
    <div class="ph-keys" role="group" aria-label="${t("Piano keys", "Teclas do piano")}"></div>
    <div class="ph-foot">
      <span class="ph-help" aria-live="polite"></span>
      <span class="ph-auto">${t("Auto left hand", "Mão esq. automática")}</span>
      <div class="ph-info">
        <span class="ph-bpm"></span>
        <a class="ph-credit" href="https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html#SalamanderGrandPiano" target="_blank" rel="noopener noreferrer" title="Salamander Grand Piano V3 · CC BY 3.0">Salamander Grand</a>
      </div>
    </div>
  </div>`;
  return container.firstElementChild;
}

// Map the melody to adjacent rows. Lower keys use the remaining letters and digits.
function layout(lo, hi, base) {
  const lanes = new Map();
  const lower = ",.ZXCVBNM/", upper = "ASDFGHJKL;'";
  const whiteCount = (from, to) => {
    let count = 0;
    for (let m = from; m < to; m++) if (!sharp(m)) count++;
    return count;
  };
  const count = whiteCount(lo, hi + 1), split = whiteCount(lo, base);
  let pos = 0, lowSharp = 0, highSharp = 0;
  for (let m = lo; m <= hi; m++) {
    const black = sharp(m);
    const cap = m < base
      ? black ? "1234567"[lowSharp++] : lower[pos]
      : black ? (base === 65 ? "WERTYIOP" : "WETYUOP")[highSharp++] : upper[pos - split];
    lanes.set(m, { m, black, cap, x: (pos + (black ? 0 : .5)) / count, w: (black ? .61 : 1) / count });
    if (!black) pos++;
  }
  return lanes;
}

export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  const t = (en, br) => pt ? br : en;
  const name = (m, octave = true) => (pt ? solfege : letters)[m % 12] + (octave ? Math.floor(m / 12) - 1 : "");
  const pieces = repertoire(pt);
  const root = shell(container, pieces, t);
  const $ = (selector) => root.querySelector(selector);
  const action = (key) => $(`[data-action="${key}"]`);
  const levels = [...root.querySelectorAll("[data-lv]")], modes = [...root.querySelectorAll("[data-mode]")];
  const canvas = $("canvas"), ctx = canvas.getContext("2d"), keys = $(".ph-keys");
  const banner = $(".ph-end"), toast = $(".ph-toast"), help = $(".ph-help"), bpm = $(".ph-bpm");
  const count = $(".ph-count"), precision = $(".ph-accuracy"), combo = $(".ph-combo");
  const lifetime = new AbortController(), { signal } = lifetime;
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal });
  const piano = instrument(assetBase, signal);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(max-width: 979px) and (hover: none), (max-width: 640px)");
  const solved = new Set(), held = new Map(), keymap = new Map();
  const flashes = new Map(), effects = [];
  const LEARN = 0, RHYTHM = 1, LISTEN = 2;
  let piece, level, mode, run, lanes, lo, hi, muted = false, visible = true;
  let width = 0, height = 0, frame, last, toastEnd = 0;
  const next = () => piece.right[run.index];
  const accuracy = () => Math.round(100 * run.hits / Math.max(1, run.index - run.start + run.errors));
  const multiplier = () => Math.min(4, 1 + Math.floor(run.combo / 5));
  const display = (m) => {
    while (m < lo) m += 12;
    while (m > hi) m -= 12;
    return m;
  };

  function keyboard() {
    // Include every melody pitch, bounded by natural keys on both sides.
    const compactRanges = touch.matches ? [[60, 77], [55, 67], [65, 81]] : [[57, 77], [48, 67], [57, 81]];
    [lo, hi] = width && width <= 500 ? compactRanges[level] : piece.range;
    lanes = layout(...piece.range, [65, 60, 67][level]);
    keymap.clear();
    keys.replaceChildren();
    const left = lanes.get(lo).x - lanes.get(lo).w / 2;
    const span = lanes.get(hi).x + lanes.get(hi).w / 2 - left;
    for (const k of lanes.values()) {
      if (k.m < lo || k.m > hi) {
        lanes.delete(k.m);
        continue;
      }
      k.x = (k.x - left) / span;
      k.w /= span;
      const el = document.createElement("button");
      el.type = "button";
      el.tabIndex = -1;
      el.className = "ph-key" + (k.black ? " ph-black" : "");
      el.style.left = `${(k.x - k.w / 2) * 100}%`;
      el.style.width = `${k.w * 100}%`;
      if (k.m % 12 === 0) el.dataset.c = "";
      el.dataset.note = k.m;
      el.setAttribute("aria-label", touch.matches ? name(k.m) : `${name(k.m)} · ${k.cap}`);
      el.innerHTML = touch.matches ? (k.black ? "" : `<b>${name(k.m)}</b>`) : `<span>${k.cap}</span>${k.black ? "" : `<b>${name(k.m, k.m % 12 === 0)}</b>`}`;
      keys.append(el);
      k.el = el;
      keymap.set(k.cap.toLowerCase(), k.m);
    }
  }

  function status() {
    const demo = mode === LISTEN;
    const n = next();
    count.innerHTML = `${run.index}<span>/${piece.right.length}</span>`;
    count.setAttribute("aria-valuenow", run.index);
    count.setAttribute("aria-valuemax", piece.right.length);
    $(".ph-meter i").style.width = 100 * run.index / piece.right.length + "%";
    precision.hidden = demo || !(run.index - run.start + run.errors);
    precision.textContent = accuracy() + "%";
    combo.hidden = demo || multiplier() === 1;
    combo.textContent = "×" + multiplier();
    combo.title = "Combo " + run.combo;
    if (run.done) help.textContent = piece.title;
    else if (!n) help.textContent = t("Last chord", "Acorde final");
    else {
      const hint = demo ? t("Join in on", "Entre em") : mode === LEARN ? t(touch.matches ? "Tap" : "Press", "Toque em") : t("On the line", "Na linha");
      if (touch.matches) help.textContent = `${hint} ${name(n.m)}`;
      else help.innerHTML = `${hint} ${name(n.m)} <b>(${lanes.get(n.m).cap})</b>`;
    }
  }

  function controls() {
    $("h3").textContent = piece.title;
    levels.forEach((button, i) => {
      button.setAttribute("aria-pressed", i === level);
      button.dataset.solved = solved.has(i);
    });
    modes.forEach((button, i) => button.setAttribute("aria-pressed", i === mode));
    help.setAttribute("aria-live", mode === LEARN ? "polite" : "off");
    const playing = mode === LISTEN && !run.done && !run.paused;
    modes[LISTEN].textContent = playing ? t("Pause", "Pausar") : t("Listen", "Ouvir");
    modes[LISTEN].title = playing ? t("Pause playback", "Pausar reprodução") : t("Listen to both hands", "Ouça as duas mãos");
    status();
  }

  function reset(index, choice) {
    releaseAll();
    piano.stop();
    flashes.clear();
    effects.length = 0;
    banner.hidden = toast.hidden = true;
    level = index;
    mode = choice;
    if (piece !== pieces[index]) {
      piece = pieces[index];
      keyboard();
    }
    const lead = mode === RHYTHM ? 1.65 : mode === LISTEN ? .12 : reduced.matches ? 0 : .47;
    const start = mode === LEARN ? piece.right[0].t : 0;
    run = { time: start - lead, index: 0, start: 0, left: 0, hits: 0, errors: 0, combo: 0, best: 0,
      speed: 1, goal: 1, misses: 0, points: 0, paused: false, done: false };
    last = performance.now();
    controls();
    updateKeys(last);
    tempo();
  }

  function finish() {
    run.done = true;
    const score = accuracy(), demo = mode === LISTEN;
    const stars = score >= 95 ? 3 : score >= 80 ? 2 : 1;
    if (!demo && !run.start && (mode === LEARN || score >= 80)) solved.add(level);
    $(".ph-stars").innerHTML = demo ? "" : [1, 2, 3].map((i) => icon("star", i <= stars)).join("");
    $(".ph-end strong").textContent = demo ? piece.title : t("Piece complete", "Peça concluída");
    $(".ph-score").textContent = demo ? t("Ready to play?", "Vamos tocar?") :
      `${t("Accuracy", "Precisão")} ${score}% · ${t("Best combo", "Melhor combo")} ${run.best} · ${run.points} pts`;
    action("practice").textContent = mode === LEARN ? t("Try Rhythm mode", "Tentar no ritmo") :
      demo ? t("Learn this piece", "Aprender a peça") : t("Play again", "Tocar de novo");
    banner.hidden = false;
    toast.hidden = true;
    controls();
  }

  function tempo() {
    const label = Math.round(piece.bpm * run.speed) + " BPM";
    if (bpm.textContent !== label) bpm.textContent = label;
  }

  function flash(m, kind, now, duration = .15, word = "") {
    const key = display(m);
    flashes.set(key, { kind, until: now + 1000 * duration });
    if (kind !== "soft") {
      const dots = [];
      if (!reduced.matches && kind !== "miss") {
        for (let i = 0; i < (kind === "bass" ? 5 : 14); i++) {
          dots.push({ vx: (Math.random() - .5) * 96, vy: 42 + Math.random() * 123, r: .6 + Math.random() * 1.5 });
        }
      }
      effects.push({ key, kind, now, word, dots });
    }
  }

  function updateKeys(now) {
    const target = !run.done && mode !== LISTEN ? next() : null;
    for (const k of lanes.values()) {
      const f = flashes.get(k.m);
      const down = f && (f.until > now || (k.pressed && f.kind !== "miss"));
      const prompt = target?.m === k.m && (mode === LEARN || Math.abs(target.t - run.time) < .26);
      const state = [prompt ? "ph-prompt" : "", down && f.kind !== "miss" ? "ph-down ph-" + f.kind : ""].join(" ");
      if (state !== k.state) {
        k.state = state;
        k.el.className = "ph-key " + (k.black ? "ph-black " : "") + state;
        k.el.setAttribute("aria-pressed", !!down && f.kind !== "miss");
        if (!k.black) k.el.lastElementChild.textContent = name(k.m, touch.matches || prompt || k.m % 12 === 0);
      }
    }
  }

  function automatic(n, now) {
    const duration = n.d / run.speed;
    const velocity = n.left ? (n.m < 52 ? .43 : .355) : level === 2 ? .55 : n.d > .55 ? .68 : .63;
    if (!muted) piano.play(n.m, velocity, duration * .94, n.left);
    flash(n.m, n.left ? "bass" : "treble", now, Math.max(.115, duration * .83));
  }

  // Freeze a bass attack on the same subdivision as the note the player is finding.
  function backing(now, wait) {
    const edge = run.time + (wait ? -.00001 : .00001);
    while (piece.left[run.left]?.t <= edge) {
      const n = piece.left[run.left++];
      if (run.time - n.t < .48 || n.t === 0) automatic(n, now);
    }
  }

  function miss(n, now) {
    run.index++;
    run.combo = 0;
    if (++run.misses >= 3 && run.goal > .75) {
      run.goal = .75;
      toast.textContent = t("Slowing down to help you lock in", "Mais devagar para você pegar o ritmo");
      toast.hidden = false;
      toastEnd = now + 2400;
    }
    flash(n.m, "miss", now, .1, t("MISS", "PASSOU"));
    status();
  }

  function advance(now) {
    const dt = clamp((now - last) / 1000, 0, .15);
    last = now;
    if (now >= toastEnd && !toast.hidden) toast.hidden = true;
    if (run.done || run.paused || !visible) return;
    if (run.speed !== run.goal) {
      run.speed += (run.goal - run.speed) * (1 - Math.exp(-dt * 3.2));
      if (Math.abs(run.speed - run.goal) < .001) run.speed = run.goal;
      tempo();
    }
    const n = next();
    if (mode === LEARN && n) {
      const gap = Math.max(0, n.t - run.time);
      const step = dt * clamp(Math.sqrt(gap / .075), .22, 1);
      run.time = Math.min(n.t, run.time + step);
      if (run.index) backing(now, true);
    } else {
      run.time += dt * run.speed;
      backing(now, false);
      if (mode === LISTEN) {
        while (next()?.t <= run.time) {
          automatic(next(), now);
          run.index++;
          status();
        }
      } else if (mode === RHYTHM) {
        while (next() && run.time > next().t + .17 * run.speed) miss(next(), now);
      }
      if (!next() && run.time >= piece.duration) finish();
    }
  }

  function press(id, m, velocity = .68) {
    const now = performance.now();
    advance(now);
    if (run.done) return;
    if (mode === LISTEN && next()) {
      mode = LEARN;
      run.paused = false;
      run.start = run.index;
      run.time = Math.min(run.time, next().t);
      controls();
    }
    // At faster tempos adjacent judgment windows overlap. Accept the nearer
    // matching strike even if its predecessor hasn't timed out yet.
    const following = piece.right[run.index + 1];
    if (mode === RHYTHM && following?.m === m && Math.abs(following.t - run.time) <= .17 * run.speed &&
        (next().m !== m || Math.abs(following.t - run.time) < Math.abs(next().t - run.time))) miss(next(), now);
    const n = next();
    if (!n) return;
    const error = Math.abs(n.t - run.time) / run.speed;
    const hit = m === n.m && (mode === LEARN || error <= .17);
    if (held.has(id)) lift(id);
    const key = lanes.get(m);
    key.pressed = (key.pressed || 0) + 1;
    const inKey = piece.palette[m % 12];
    const voice = muted ? null : piano.play(m, hit ? velocity : inKey ? .33 : .17,
      hit ? 6 : inKey ? .26 : .14, false, !hit && !inKey);
    held.set(id, { key, voice });
    if (hit) {
      if (mode === LEARN) {
        run.time = n.t;
        backing(now, false);
      }
      run.hits++;
      run.index++;
      run.misses = 0;
      run.best = Math.max(run.best, ++run.combo);
      if (run.combo >= 3) run.goal = Math.min(1, run.goal + .05);
      const perfect = error < .078;
      const points = (perfect || mode === LEARN ? 100 : 60) * multiplier();
      run.points += points;
      const word = mode !== RHYTHM ? "" : (perfect ? t("PERFECT", "PERFEITO") : t("GOOD", "BOA")) + " +" + points;
      flash(m, "treble", now, .14, word);
    } else {
      run.errors++;
      run.combo = 0;
      flash(m, "soft", now, .19);
    }
    status();
    updateKeys(now);
  }

  function lift(id) {
    const h = held.get(id);
    if (!h) return;
    h.voice?.();
    h.key.pressed--;
    held.delete(id);
  }

  function releaseAll() {
    for (const id of held.keys()) lift(id);
  }

  function focus() {
    root.focus({ preventScroll: true });
  }
  function userGesture() {
    if (!muted) piano.unlock();
  }
  on(root, "click", (e) => {
    if (e.target.closest("button") && !root.contains(document.activeElement)) focus();
  });
  root.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    userGesture();
    if (!e.target.closest("button,a")) focus();
  }, { capture: true, signal });
  levels.forEach((button, i) => on(button, "click", () => {
    userGesture();
    reset(i, mode);
  }));
  modes.forEach((button, i) => on(button, "click", () => {
    userGesture();
    if (i === LISTEN && mode === i && !run.done) {
      run.paused = !run.paused;
      if (run.paused) {
        piano.stop();
        flashes.clear();
      }
      last = performance.now();
      controls();
      if (run.paused) help.textContent = t("Paused", "Em pausa");
    } else reset(level, i);
  }));
  on(action("reset"), "click", () => {
    userGesture();
    reset(level, mode);
  });
  on(action("mute"), "click", () => {
    muted = !muted;
    userGesture();
    piano.mute(muted);
    const b = action("mute");
    b.title = muted ? t("Unmute", "Ativar som") : t("Mute", "Silenciar");
    b.setAttribute("aria-label", b.title);
    b.innerHTML = icon(muted ? "muted" : "sound");
  });
  on(action("practice"), "click", () => {
    userGesture();
    reset(level, mode === LISTEN ? LEARN : RHYTHM);
    focus();
  });
  on(action("next"), "click", () => {
    userGesture();
    reset((level + 1) % pieces.length, mode);
    focus();
  });

  // Pointer capture keeps each touch independent even when it slides off the board.
  on(keys, "pointerdown", (e) => {
    const key = e.target.closest("[data-note]");
    if (!key || e.button !== 0) return;
    e.preventDefault();
    focus();
    keys.setPointerCapture(e.pointerId);
    press(e.pointerId, +key.dataset.note);
  });
  on(keys, "pointermove", (e) => {
    if (!keys.hasPointerCapture(e.pointerId)) return;
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-note]");
    const m = key && keys.contains(key) ? +key.dataset.note : null;
    if (m === held.get(e.pointerId)?.key.m) return;
    lift(e.pointerId);
    if (m != null) press(e.pointerId, m);
  });
  for (const event of ["pointercancel", "pointerup", "lostpointercapture"]) {
    on(keys, event, (e) => lift(e.pointerId));
  }
  on(keys, "click", (e) => {
    // Keyboard or assistive activation of a native key button.
    if (e.detail || !e.target.closest("[data-note]")) return;
    userGesture();
    press("click", +e.target.closest("[data-note]").dataset.note);
    lift("click");
  });
  on(root, "keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented ||
        e.target.closest("input,textarea,select,[contenteditable]")) return;
    const key = e.key.toLowerCase();
    const m = keymap.get(key);
    if (m == null || run.done) return;
    e.preventDefault();
    if (e.repeat) return;
    userGesture();
    press("key:" + (e.code || key), m);
  });
  on(root, "keyup", (e) => lift("key:" + (e.code || e.key.toLowerCase())));
  on(root, "focusout", (e) => { if (!root.contains(e.relatedTarget)) releaseAll(); });
  on(window, "blur", releaseAll);

  // Only open an already-authorized MIDI connection automatically. A site visit
  // should never trigger a browser permission prompt.
  const midiButton = action("midi");
  let access;
  const inputs = new Set();
  function midiMessage(e) {
    if (!visible || signal.aborted) return;
    const [status, note, velocity] = e.data;
    const id = `midi:${e.target.id}:${status & 15}:${note}`;
    if ((status & 240) === 144 && velocity) {
      if (!muted && !piano.ready) {
        toast.hidden = false;
        toast.textContent = t("Tap the piano to enable sound", "Toque no piano para ativar o som");
        toastEnd = performance.now() + 3000;
      }
      const n = next();
      const key = n && (n.m - note) % 12 === 0 ? n.m : display(note);
      press(id, key, .19 + velocity / 157);
    } else if ((status & 240) === 128 || (status & 240) === 144) lift(id);
  }
  function wireMidi() {
    const plugged = [...access.inputs.values()].filter((p) => p.state === "connected");
    for (const port of inputs) {
      if (plugged.includes(port)) continue;
      port.removeEventListener("midimessage", midiMessage);
      for (const id of held.keys()) if (String(id).startsWith("midi:" + port.id + ":")) lift(id);
      inputs.delete(port);
    }
    for (const port of plugged) {
      if (inputs.has(port)) continue;
      inputs.add(port);
      port.addEventListener("midimessage", midiMessage);
    }
    midiButton.hidden = inputs.size > 0;
    $(".ph-midi").hidden = !inputs.size;
    midiButton.title = t("No MIDI keyboard connected", "Nenhum teclado MIDI conectado");
    midiButton.setAttribute("aria-label", midiButton.title);
  }
  async function midi(manual) {
    try {
      if (!manual) {
        const perm = await navigator.permissions.query({ name: "midi", sysex: false });
        if (signal.aborted || perm.state !== "granted") return;
      }
      if (!access) {
        const connection = await navigator.requestMIDIAccess({ sysex: false });
        if (signal.aborted || access) return;
        access = connection;
        on(access, "statechange", wireMidi);
      }
      wireMidi();
    } catch {
      if (manual && !signal.aborted) {
        toast.hidden = false;
        toast.textContent = t("MIDI unavailable", "MIDI indisponível");
        toastEnd = performance.now() + 2300;
      }
    }
  }
  midiButton.hidden = !navigator.requestMIDIAccess;
  if (!midiButton.hidden) {
    midi(false);
    on(midiButton, "click", () => {
      userGesture();
      midi(true);
      focus();
    });
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const compact = lo !== piece.range[0];
    width = r.width;
    height = r.height;
    if (!width || !height) return;
    if (compact !== (width <= 500)) {
      releaseAll();
      flashes.clear();
      effects.length = 0;
      keyboard();
      updateKeys(performance.now());
    }
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    draw(performance.now());
  }

  const dust = Array.from({ length: 68 }, () => ({
    x: Math.random(), y: Math.random(), size: .4 + Math.random() * .9, phase: Math.random() * 6.28,
  }));
  function circle(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function pill(x, y, w, h, r, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function glow(x, y, w, h, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  function light(k, color, h, intensity) {
    const w = k.w * width, x = width * k.x - w / 2;
    const beam = ctx.createLinearGradient(0, height - h, 0, height);
    beam.addColorStop(0, color + "00");
    beam.addColorStop(.68, color + "3b");
    beam.addColorStop(1, color + "ad");
    ctx.save();
    ctx.globalAlpha = intensity;
    ctx.fillStyle = beam;
    ctx.fillRect(x, height - h, w, h);
    ctx.restore();
  }

  function grid(now, scale) {
    for (const k of lanes.values()) {
      if (k.black) continue;
      const x = width * (k.x - k.w / 2);
      ctx.fillStyle = k.m % 12 ? "#ffffff0a" : "#ffffff19";
      ctx.fillRect(Math.round(x), 0, 1, height);
      if (k.m % 12 === 0) {
        ctx.fillStyle = "#ffffff04";
        ctx.fillRect(x, 0, k.w * width, height);
      }
    }
    const beat = piece.beat, pickup = level === 0 ? 1 : 0;
    for (let i = Math.ceil(run.time / beat); (i * beat - run.time) * scale <= height; i++) {
      const y = Math.round(height - (i * beat - run.time) * scale);
      const bar = (i - pickup) % piece.beats === 0;
      ctx.fillStyle = bar ? "#ffffff12" : "#ffffff08";
      ctx.fillRect(0, y, width, 1);
      if (bar) {
        for (const x of [9, width - 9]) {
          ctx.save();
          ctx.translate(x, y + .5);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = "#f3dbb55c";
          ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
          ctx.restore();
        }
      }
    }
    for (const p of dust) {
      const phase = now / 1900 + p.phase;
      ctx.globalAlpha = .16 + Math.sin(phase) * .12;
      circle(width * p.x, height * p.y + 5 * Math.cos(phase), p.size, p.x > .5 ? gold : blue);
    }
    ctx.globalAlpha = 1;
  }

  // The spiral circles the G line. Staff offsets count diatonic steps from B4.
  const clef = new Path2D("M-1 19C-16 15-14 1-4-8C7-18 9-25 5-33C-3-26-1-12 2 0L6 25Q8 36-3 35Q-10 34-8 28");
  const spiral = new Path2D("M-2 14C-9 10-7 1 0 0C12-2 15 14 5 18Q-5 23-11 14Q-16 5-7-5L2-14Q-10-1-10 7Q-10 21 3 18C13 15 10 3 2 4Q-6 5-2 14");
  function staff(n, opacity, cx, unit) {
    if (opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = opacity * .82;
    ctx.translate(cx, height * .59);
    ctx.scale(unit, unit);
    glow(0, 2, 110, 108, "#1b1916bd");
    const lines = ctx.createLinearGradient(-90, 0, 90, 0);
    lines.addColorStop(0, "#e0d4ae00");
    lines.addColorStop(.25, "#e0d4ae85");
    lines.addColorStop(.75, "#e0d4ae85");
    lines.addColorStop(1, "#e0d4ae00");
    ctx.fillStyle = lines;
    for (let i = -2; i <= 2; i++) ctx.fillRect(-90, i * 10 - .5, 180, 1);
    ctx.save();
    ctx.translate(-26, 0);
    ctx.scale(1.07, 1.06);
    ctx.strokeStyle = ctx.fillStyle = "#e8cca0";
    ctx.lineWidth = 1.7;
    ctx.stroke(clef);
    ctx.fill(spiral);
    circle(-6.3, 29, 3.4, "#e8cca0");
    ctx.restore();
    const step = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][n.m % 12] + 7 * (Math.floor(n.m / 12) - 5) - 6;
    const y = -5 * step, x = 25;
    ctx.fillStyle = "#edd299";
    for (let i = 6; i <= Math.abs(step); i += 2) ctx.fillRect(x - 11, -Math.sign(step) * i * 5 - .7, 22, 1.4);
    ctx.fillRect(x + (step < 0 ? 4.6 : -6.1), y - (step < 0 ? 31 : 0), 1.5, 31);
    ctx.beginPath();
    ctx.ellipse(x, y, 6.8, 4.5, -.4, 0, Math.PI * 2);
    ctx.fill();
    if (sharp(n.m)) {
      ctx.font = "23px serif";
      ctx.fillText("♯", x - 15, y + 1);
    }
    ctx.fillStyle = "#c7c4bd";
    ctx.font = "540 11px Inter,system-ui,sans-serif";
    ctx.letterSpacing = "1.7px";
    ctx.fillText(t("NEXT NOTE", "PRÓXIMA NOTA"), 0, -60);
    ctx.letterSpacing = "0px";
    ctx.fillStyle = "#f8dcaa";
    ctx.font = "26px Georgia,serif";
    ctx.fillText(name(n.m), 0, 63);
    ctx.restore();
  }

  const noteWidth = (k) => Math.min(52, Math.max(14, k.w * width * (k.black ? .97 : .79)));
  const noteHeight = (n, scale) => Math.min(height * .67, Math.max(13, n.d * scale - 4));
  function falling(n, k, y, scale, isNext, pulse) {
    const x = k.x * width;
    const w = noteWidth(k), h = noteHeight(n, scale);
    const top = y - h, r = Math.min(7, w / 3, h / 3);
    const base = n.left ? blue : gold;
    ctx.save();
    ctx.globalAlpha = n.left ? .87 : 1;
    const body = ctx.createLinearGradient(0, top, 0, y);
    body.addColorStop(0, n.left ? "#aed2ef" : "#ffebbf");
    body.addColorStop(.32, base);
    body.addColorStop(1, n.left ? "#507fae" : isNext ? "#f6c571" : "#dba652");
    ctx.shadowBlur = isNext ? 14 + 7 * pulse : 7;
    ctx.shadowColor = isNext ? gold + "ad" : base + "38";
    pill(x - w / 2, top, w, h, r, body);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = n.left ? "#b7d9f3ac" : "#ffecb8b5";
    ctx.lineWidth = .9;
    ctx.stroke();
    pill(x - w / 2 + 3, top + 1.4, w - 6, 1.5, 1, "#fffcf580");
    if (!n.left && (mode === LEARN || isNext)) {
      const label = name(n.m, isNext && w > 24 && !pt);
      ctx.font = `700 ${Math.min(12, h * .66, w * .54)}px Inter,system-ui,sans-serif`;
      ctx.fillStyle = "#452e11";
      ctx.fillText(label, x, y - Math.min(h / 2, 17) + .8, w - 3);
    }
    ctx.restore();
  }

  function rail(target, pulse) {
    const strip = ctx.createLinearGradient(0, height - 20, 0, height);
    strip.addColorStop(0, "#bc293900");
    strip.addColorStop(1, "#dd40492e");
    ctx.fillStyle = strip;
    ctx.fillRect(0, height - 20, width, 20);
    ctx.fillStyle = gold + "a8";
    ctx.fillRect(0, height - 1, width, 1);
    if (!target || Math.abs(target.t - run.time) > .18) return;
    const k = lanes.get(target.m), x = k.x * width;
    const w = k.w * width;
    glow(x, height, w * 1.8, 23, gold + "9e");
    glow(x, height, w * 1.2, 6, "#fff1bfdd");
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#fff1c9";
    ctx.globalAlpha = .95 - .55 * pulse;
    ctx.beginPath();
    ctx.ellipse(x, height - 2, w * (.56 + pulse * .18), 5 + 6 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function feedback(now) {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i], age = Math.max(0, (now - e.now) / 1000);
      if (age >= .68) {
        effects.splice(i, 1);
        continue;
      }
      const k = lanes.get(e.key), x = k.x * width;
      const color = e.kind === "miss" ? "#ffc3b6" : e.kind === "bass" ? blue : gold;
      if (e.dots.length) {
        light(k, color, height * (.38 + age), .9 * (1 - age / .68) ** 2);
        ctx.globalAlpha = Math.max(0, 1 - age * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(x, height - 3, 7 + age * 89, 2 + age * 42, 0, 0, Math.PI * 2);
        ctx.stroke();
        for (const d of e.dots) {
          circle(x + age * d.vx, height - age * d.vy + 92 * age * age, d.r, color);
        }
      }
      if (e.word) {
        ctx.globalAlpha = Math.min(1, (.68 - age) * 4);
        ctx.font = "780 13px Inter,system-ui,sans-serif";
        const w = ctx.measureText(e.word).width + 17;
        const beside = x + (x > width / 2 ? -1 : 1) * (w / 2 + 24);
        const x0 = clamp(beside, w / 2 + 2, width - w / 2 - 2);
        const y = height - 33 - (reduced.matches ? 0 : age * 118);
        pill(x0 - w / 2, y - 11, w, 22, 8, "#0c0d10f0");
        ctx.fillStyle = color;
        ctx.fillText(e.word, x0, y + .5);
      }
      ctx.globalAlpha = 1;
    }
  }

  function draw(now) {
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const pulse = reduced.matches ? .5 : (Math.sin(now / 300) + 1) / 2;
    const scale = height / (level === 0 ? 2.69 : level === 1 ? 4.5 : 6.1);
    grid(reduced.matches ? 0 : now, scale);
    const target = mode === LISTEN ? null : next();
    const ypos = (n) => height - (n.t - run.time) * scale;
    rail(target, pulse);
    if (target) {
      const k = lanes.get(target.m);
      const y = ypos(target);
      light(k, gold, height * .9, .42 + pulse * .14);
      glow(k.x * width, y, k.w * width * 1.6, 66, gold + "2b");
      if (mode === LEARN) {
        let opacity = 1;
        const center = width * [.36, .68, .54][level];
        const unit = Math.min(width / 500, height / 260, 1.04);
        // Fade the staff as either hand approaches the clef, note or captions.
        for (const [notes, from] of [[piece.left, run.left], [piece.right, run.index]]) {
          for (let i = from; i < notes.length && ypos(notes[i]) >= 0; i++) {
            const n = notes[i], lane = lanes.get(display(n.m));
            const half = noteHeight(n, scale) / 2;
            const dx = Math.abs(lane.x * width - center) - noteWidth(lane) / 2;
            const dy = Math.abs(ypos(n) - half - height * .59) - half;
            const gap = Math.max(dx / unit - 32, dy / unit - 66);
            opacity = Math.min(opacity, clamp(gap / 17, 0, 1));
          }
        }
        staff(target, opacity, center, unit);
        const after = piece.right[run.index + 1];
        if (after && after.m !== target.m && ypos(after) > 0) {
          const x = k.x * width, end = lanes.get(after.m).x * width;
          ctx.save();
          ctx.strokeStyle = "#ffd59488";
          ctx.setLineDash([2, 4]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.quadraticCurveTo((x + end) / 2, ypos(after) - 20, end, ypos(after) - 5);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    for (const [notes, start] of [[piece.left, run.left], [piece.right, run.index]]) {
      for (let i = start; i < notes.length; i++) {
        const n = notes[i], y = ypos(n);
        if (y < 0) break;
        falling(n, lanes.get(display(n.m)), y, scale, n === target, pulse);
      }
    }
    feedback(now);
  }

  let painted = 0;
  function loop(now) {
    if (!visible || signal.aborted) return;
    advance(now);
    updateKeys(now);
    const idle = run.done || run.paused || (mode === LEARN && next()?.t === run.time);
    if (!idle || effects.length || now - painted >= 1000 / 24) {
      draw(now);
      painted = now;
    }
    frame = requestAnimationFrame(loop);
  }

  let intersecting = true;
  function visibility() {
    const show = intersecting && !document.hidden;
    if (visible === show) return;
    visible = show;
    if (show) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    } else {
      cancelAnimationFrame(frame);
      releaseAll();
      piano.stop();
      flashes.clear();
      effects.length = 0;
    }
  }

  on(touch, "change", () => {
    releaseAll();
    flashes.clear();
    effects.length = 0;
    keyboard();
    updateKeys(performance.now());
    status();
  });
  reset(0, LEARN);
  resize();
  const size = new ResizeObserver(resize);
  size.observe(canvas);
  const observer = new IntersectionObserver(([entry]) => {
    if (signal.aborted) return;
    intersecting = entry.isIntersecting;
    visibility();
  });
  observer.observe(root);
  on(document, "visibilitychange", visibility);
  frame = requestAnimationFrame(loop);

  return function cleanup() {
    if (signal.aborted) return;
    lifetime.abort();
    cancelAnimationFrame(frame);
    size.disconnect();
    observer.disconnect();
    for (const input of inputs) input.removeEventListener("midimessage", midiMessage);
    inputs.clear();
    releaseAll();
    piano.close();
    root.remove();
  };
}
