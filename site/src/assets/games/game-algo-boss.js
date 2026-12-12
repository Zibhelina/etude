import katex from "../../runtime/vendor/katex.js";
import { board } from "./board.js";

const levels = [
  { numeral: "I", art: "reduce", color: "#6fe5ff", titleEn: "The Cycle Wraith", titlePt: "O Espectro dos Ciclos", first: [3, 47, 7] },
  { numeral: "II", art: "euclid", color: "#ce88ff", titleEn: "The Remainder Wyrm", titlePt: "O Dragão dos Restos", first: [84, 30] },
  { numeral: "III", art: "modexp", color: "#52f3ad", titleEn: "The Squaring Hydra", titlePt: "A Hidra dos Quadrados", first: [3, 13, 17] },
];

function math(expression) {
  try {
    return katex.renderToString(String(expression), { strict: "error" });
  } catch {
    const plain = String(expression).replaceAll("\\cdot", "·").replaceAll("\\equiv", "≡")
      .replaceAll("\\bmod", " mod ").replaceAll("\\gcd", "gcd").replaceAll("\\mathrm", "")
      .replace(/[{}]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<span>${plain}</span>`;
  }
}

const times = (a, b) => `${a}\\cdot ${b}`;
const power = (a, e) => `${a}^{${e}}`;
const residue = (v, n) => `${v}\\bmod ${n}`;
const division = (v, n) => `${v}=${times(Math.floor(v / n), n)}+${v % n}`;

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Generate short problems in batches so replay can deal without replacement.
function problems(level) {
  const pool = [];
  if (level === 0) {
    for (const [a, n] of [[3, 7], [2, 9], [5, 7], [2, 7], [4, 13], [2, 17], [3, 13], [2, 15]]) {
      let k = 1, v = a;
      while (v !== 1 && v !== n - 1) { v = v * a % n; k++; }
      for (let e = k * 5; e < k * 18; e++) if (e % k) pool.push([a, e, n]);
    }
  } else if (level === 1) {
    for (let a = 36; a <= 99; a++) for (let b = 12; b <= 40 && b < a; b++) {
      let x = a, y = b, steps = 0;
      while (y && x < 7 * y) { [x, y] = [y, x % y]; steps++; }
      if (!y && (steps === 3 || steps === 4)) pool.push([a, b]);
    }
  } else {
    for (const n of [11, 13, 17, 19]) for (let a = 2; a <= 6; a++) {
      const squares = [a];
      for (let i = 1; i <= 3; i++) squares.push(squares[i - 1] ** 2 % n);
      if (new Set(squares).size === 4) {
        for (const e of [9, 10, 11, 12, 13, 14]) pool.push([a, e, n]);
      }
    }
  }
  return pool;
}

function question(level, values, t) {
  const steps = [];
  function step(label, prompt, guide, answer, alternatives, explanation, row) {
    const choices = shuffle([answer, ...alternatives]);
    steps.push({ label, prompt, guide, answer, choices, explanation, row });
  }
  function numbers(label, prompt, guide, answer, n, explanation, row) {
    const offsets = shuffle([1, -1, 2, -2]);
    const others = [...new Set(offsets.map(d => (answer + d + n) % n))].filter(x => x !== answer);
    step(label, prompt, guide, answer, others.slice(0, 2), explanation, row);
  }
  const [a, e, n] = values;
  const p = (k) => power(a, k);
  const remainder = t("Find the remainder", "Encontre o resto");
  const answerLabel = t("Answer", "Resposta");

  if (level === 0) {
    let k = 0, v = 1;
    do {
      const product = v * a;
      k++;
      const work = k === 1 ? p(1) : times(v, a);
      v = product % n;
      const stop = v === 1 || v === n - 1;
      const guide = k === 1
        ? t(`“mod ${n}” means the remainder after dividing by ${n}.`, `“mod ${n}” é o resto da divisão por ${n}.`)
        : t(`Multiply the last remainder by ${a}. Stop at 1 or ${n - 1} (that’s −1).`,
            `Multiplique o último resto por ${a}. Pare em 1 ou ${n - 1} (ou seja, −1).`);
      const why = product < n
        ? t(`${product} is smaller than ${n}, so the remainder is ${v}.`, `${product} é menor que ${n}, então o resto é ${v}.`)
        : `${math(`${work}=${division(product, n)}`)}. ${t(`The remainder is ${v}.`, `O resto é ${v}.`)}`;
      const sign = stop && v !== 1 ? "\\equiv -1" : "";
      const relation = product === a ** k ? "=" : "\\equiv ";
      const row = k === 1 ? `${p(1)}=${a}`
        : `${p(k)}${relation}${work}=${product}${product === v ? "" : `\\equiv ${v}`}${sign}`;
      numbers(t("Power", "Potência"), `${remainder}  ${math(`${residue(work, n)}=?`)}`, guide, v, n, why, row);
    } while (v !== 1 && v !== n - 1);

    const q = Math.floor(e / k), r = e % k, unit = v === 1 ? 1 : -1;
    const split = (m, s) => `${times(m, k)}+${s}`;
    const block = power(unit === 1 ? "1" : "(-1)", q);
    const sign = unit ** q, leftover = a ** r % n;
    const result = (sign * leftover + n) % n;
    step(t("Split", "Divisão"),
      `${t("Split the exponent", "Decomponha o expoente")}  ${math(`${e}=?`)}`,
      `${math(`${p(k)}\\equiv ${unit}`)}. ${t(`Group the exponent in blocks of ${k}.`, `Agrupe o expoente em blocos de ${k}.`)}`,
      split(q, r), [split(q - 1, r), split(q, (r + 1) % k)],
      `${math(`${times(q, k)}=${q * k}`)}. ${t("Left over", "Sobra")}  ${math(`${e}-${q * k}=${r}`)}.`,
      `${e}=${split(q, r)}`);
    const parity = q % 2 ? t("odd", "ímpar") : t("even", "par");
    step(t("Substitute", "Troca"),
      `${t("Replace each block", "Substitua cada bloco")}  ${math(`${block}=?`)}`,
      math(`${p(e)}=(${p(k)})^{${q}}\\cdot ${p(r)}\\equiv ${block}\\cdot ${p(r)}`),
      sign, [-sign, 0],
      unit === 1 ? t("Any positive power of 1 equals 1.", "Toda potência de 1 com expoente positivo vale 1.")
        : t(`Pairs of negatives cancel. ${q} is ${parity}, so the sign is ${sign === 1 ? "+1" : "−1"}.`,
            `Os sinais negativos se anulam em pares. ${q} é ${parity}, então sobra ${sign === 1 ? "+1" : "−1"}.`),
      `${p(e)}=(${p(k)})^{${q}}\\cdot ${p(r)}\\equiv ${block}\\cdot ${p(r)}`);
    const signed = sign * leftover;
    numbers(answerLabel,
      `${t("Finish the product", "Conclua o produto")}  ${math(`${residue(times(`(${sign})`, leftover), n)}=?`)}`,
      `${math(`${p(r)}\\equiv ${leftover}`)}. ${t(`Give a remainder from 0 to ${n - 1}.`, `Use um resto de 0 a ${n - 1}.`)}`,
      result, n, signed < 0
        ? `${t("Add the modulus once.", "Some o módulo uma vez.")} ${math(`${signed}+${n}=${result}`)}.`
        : t(`Multiplying by 1 keeps ${leftover}, already less than ${n}.`, `Multiplicar por 1 mantém ${leftover}, que já é menor que ${n}.`),
      `${p(e)}\\equiv ${times(`(${sign})`, leftover)}=${signed}${signed < 0 ? `\\equiv ${result}` : ""}`);
    return { steps, target: residue(p(e), n), result, topic: t("Power reduction", "Redução de potências") };
  }

  if (level === 1) {
    const b = values[1], goal = `${t("\\gcd", "\\mathrm{mdc}")}(${a},${b})`;
    let x = a, y = b;
    while (y) {
      const q = Math.floor(x / y), r = x % y;
      numbers(t("Divide", "Divisão"),
        `${remainder}  ${math(`${x}=${times(q, y)}+\\,?`)}`,
        steps.length === 0
          ? t("Subtract the largest multiple that fits. Stop when the remainder is 0.", "Subtraia o maior múltiplo possível. Pare quando o resto for 0.")
          : t("Divide the previous divisor by the last remainder.", "Divida o divisor anterior pelo último resto."),
        r, Math.max(3, y), `${math(`${x}-${times(q, y)}=${r}`)}. ${t(`The remainder must be less than ${y}.`, `O resto deve ser menor que ${y}.`)}`,
        division(x, y));
      [x, y] = [y, r];
    }
    const g = x, yes = t("Yes", "Sim"), no = t("No", "Não");
    step(t("GCD", "MDC"), `${t("Greatest common divisor", "Máximo divisor comum")}  ${math(`${goal}=?`)}`,
      t("The last division was exact. Look one row above it.", "A última divisão foi exata. Olhe a linha anterior."),
      g, [0, g * 2],
      t(`The last nonzero remainder is ${g}. It divides both ${a} and ${b}.`, `O último resto não nulo é ${g}. Ele divide ${a} e ${b}.`),
      `${goal}=${g}`);
    step(t("Coprime?", "Coprimos?"),
      t(`Are ${a} and ${b} coprime?`, `${a} e ${b} são coprimos?`),
      t("Coprime numbers have only one positive common divisor.", "Números coprimos têm apenas um divisor positivo em comum."),
      g === 1 ? yes : no, [g === 1 ? no : yes],
      t(`They are coprime exactly when the GCD is 1. Here it’s ${g}.`, `São coprimos se e somente se o MDC for 1. Aqui ele vale ${g}.`),
      `${goal}=${g}${g === 1 ? "" : "\\ne 1"}\\ \\Rightarrow\\ \\text{${g === 1 ? yes : no}}`);
    return { steps, target: goal, result: g, topic: t("Successive divisions", "Divisões sucessivas") };
  }

  const bits = e.toString(2), selected = [8, 4, 2, 1].filter(i => e & i);
  const binary = (x) => `${x.toString(2)}_2`;
  const sum = selected.join("+");
  step(t("Binary", "Binário"), `${t("Write the exponent in binary", "Escreva o expoente em binário")}  ${math(`${e}=?`)}`,
    t("The four places are worth 8, 4, 2 and 1. Choose the ones that add up.", "As posições valem 8, 4, 2 e 1. Escolha as que formam a soma."),
    binary(e), [binary(e - 1), binary(e + 1)],
    `${math(`${e}=${sum}=${binary(e)}`)}. ${t("Mark each term with a 1.", "Marque cada parcela com 1.")}`,
    `${e}=${binary(e)}=${sum}`);
  const rows = {};
  let prev;
  for (const i of [1, 2, 4, 8]) {
    const work = i === 1 ? p(1) : power(prev, 2);
    const value = i === 1 ? a : prev ** 2;
    const v = value % n;
    rows[i] = v;
    const label = i & e ? t("Keep · 1", "Use · 1") : t("Skip · 0", "Pule · 0");
    const guide = i === 1
      ? t(`Start with the base. Keep the powers at the 1-bits (${selected.join(", ")}).`,
          `Comece pela base. Guarde as potências dos bits 1 (${selected.join(", ")}).`)
      : t(`Squaring doubles the exponent from ${i / 2} to ${i}. Reduce after each square.`,
          `Elevar ao quadrado dobra o expoente de ${i / 2} para ${i}. Reduza a cada passo.`);
    const square = i === 2 ? p(i) : `${p(i)}\\equiv ${work}`;
    numbers(label, `${i === 1 ? remainder : t("Square the last remainder", "Eleve o último resto ao quadrado")}  ${math(`${residue(work, n)}=?`)}`,
      guide, v, n, value < n
        ? t(`${value} is smaller than ${n}, so the remainder stays ${v}.`, `${value} é menor que ${n}, então o resto continua ${v}.`)
        : `${math(`${work}=${division(value, n)}`)}. ${t("Keep the remainder.", "Use o resto.")}`,
      i === 1 ? `${p(1)}=${a}` : `${square}=${value}${value === v ? "" : `\\equiv ${v}`}`);
    prev = v;
  }
  let exponent = selected[0], acc = rows[exponent];
  for (const i of selected.slice(1)) {
    const product = acc * rows[i], value = product % n;
    const work = times(acc, rows[i]);
    const next = exponent + i;
    numbers(next === e ? answerLabel : t("Product", "Produto"),
      `${t("Multiply", "Multiplique")}  ${math(`${residue(work, n)}=?`)}`,
      `${t("Use only the 1-bits.", "Use só os bits 1.")} ${math(`${e}=${sum}`)}. ${t("Combine", "Combine")} ${math(times(p(exponent), p(i)))}.`,
      value, n, `${math(`${work}=${division(product, n)}`)}. ${t(`Keep ${value}.`, `Use ${value}.`)}`,
      `${p(next)}=${times(p(exponent), p(i))}\\equiv ${work}\\equiv ${value}`);
    exponent = next;
    acc = value;
  }
  return { steps, target: residue(p(e), n), result: acc, topic: t("Repeated squaring", "Quadrados sucessivos") };
}

function sounds(base) {
  const notes = { cast: 520, hit: 260, crit: 880, hurt: 150, victory: 1046, defeat: 110, write: 720, combo: 660, start: 392 };
  let context, muted = false, epoch = 0;
  const clips = new Map(), voices = new Set(), requests = new AbortController();

  function unlock() {
    if (muted || requests.signal.aborted) return;
    try {
      if (!context) {
        context = new (window.AudioContext || window.webkitAudioContext)();
        for (const name of Object.keys(notes)) {
          const clip = fetch(`${base}${name}.mp3`, { signal: requests.signal })
            .then(response => response.arrayBuffer()).then(data => context.decodeAudioData(data)).catch(() => null);
          clips.set(name, clip);
        }
      }
      if (context.state === "suspended") context.resume().catch(() => {});
    } catch { /* Audio can be unavailable in embedded browsers. */ }
  }

  async function play(name, volume = 0.48, delay = 0) {
    if (!context || muted) return;
    const token = epoch;
    const clip = await clips.get(name);
    if (token !== epoch || muted || context.state === "closed") return;
    const source = clip ? context.createBufferSource() : context.createOscillator();
    const gain = context.createGain(), start = context.currentTime + delay;
    if (clip) {
      source.buffer = clip;
      gain.gain.value = volume;
    } else {
      source.type = "triangle";
      source.frequency.setValueAtTime(notes[name], start);
      source.frequency.exponentialRampToValueAtTime(notes[name] * (notes[name] < 300 ? 0.45 : 1.5), start + 0.15);
      gain.gain.setValueAtTime(volume * 0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    }
    source.connect(gain).connect(context.destination);
    voices.add(source);
    source.onended = () => { voices.delete(source); source.disconnect(); gain.disconnect(); };
    source.start(start);
    if (!clip) source.stop(start + 0.23);
  }

  function stop() {
    epoch++;
    for (const voice of voices) voice.stop();
    voices.clear();
  }
  return {
    play, unlock, stop,
    toggle() {
      muted = !muted;
      if (muted) stop();
      else { unlock(); play("start", 0.25); }
      return muted;
    },
    destroy() {
      stop();
      requests.abort();
      context?.close().catch(() => {});
    },
  };
}

const tau = 2 * Math.PI;
const clamp = (n) => Math.min(1, Math.max(0, n));
function glow(c, x, y, radius, color, opacity) {
  const g = c.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  c.save();
  c.globalAlpha *= opacity;
  c.fillStyle = g;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  c.restore();
}
function ring(c, x, y, r, color, width = 1) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function star(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * tau / 8, size = i % 2 ? 0.24 * r : r;
    c.lineTo(x + Math.cos(a) * size, y + Math.sin(a) * size);
  }
  c.fill();
}

// Work in local coordinates with the soles at y = 132. The quill, book and cape move independently.
const shapes = new Map();
function scholar(c, time, cast, hurt, win) {
  const ink = "#100e2c", deep = "#222151", silk = "#414085", light = "#7977db";
  const gold = "#e9a346", shine = "#ffdf82", ivory = "#fff9c3";
  const bob = Math.sin(time * 2.7), flutter = Math.sin(time * 3.4);
  const lift = 2 * bob - 4 * cast, arm = cast + 0.6 * win;
  function shape(color, path, edge, width = 1.6) {
    if (!shapes.has(path)) shapes.set(path, new Path2D(path));
    const part = shapes.get(path);
    c.fillStyle = color;
    c.fill(part);
    if (edge) { c.strokeStyle = edge; c.lineWidth = width; c.stroke(part); }
  }
  c.save();
  c.lineJoin = "round";
  c.translate(0, lift);
  c.rotate(-0.08 * cast + 0.12 * hurt);

  // Gilded astrolabe behind the hood.
  c.save();
  c.translate(3, 36 - 2 * bob);
  c.rotate(time * 0.21);
  glow(c, 0, 0, 69, "#ff9849", 0.4);
  ring(c, 0, 0, 37, "#f7b659ad");
  ring(c, 0, 0, 42, "#ffcf7ac9", 0.8);
  for (let i = 0; i < 24; i++) {
    c.rotate(tau / 24);
    if (i % 6 === 0) star(c, 0, 41, 6.2, shine);
    else if (i % 3 === 0) shape(shine, "M0 45L-2 41L0 37L2 41Z");
    else { c.fillStyle = gold; c.fillRect(-0.7, 38, 1.4, 2.5); }
  }
  c.restore();

  // Wind catches the back of the cloak.
  c.save();
  c.translate(8, 52);
  c.rotate(-0.04 * flutter - 0.2 * cast);
  shape(deep, "M0 0Q20 3 29 29T66 64L52 64L58 70Q26 73 0 56Z", ink, 3);
  shape(silk, "M9 5Q28 15 31 40L47 60Q24 55 12 30Z");
  shape(light, "M8 3Q21 4 30 30Q40 58 66 64L53 64Q34 58 27 32Z");
  shape(gold, "M24 56Q42 67 55 68L37 69Z");
  star(c, 34, 52, 4, shine);
  c.restore();

  // Boots stay planted as the robe rises.
  c.save();
  c.translate(0, -lift);
  shape(ink, "M-18 110L-4 110L-8 131L-30 131L-30 126L-21 122ZM5 111L19 109L24 130H3L1 124Z", "#0a0a1d", 2);
  shape(gold, "M-22 122L-8 121L-9 124L-23 125ZM8 122L21 120L22 123L9 125Z");
  c.restore();
  shape(deep, "M-19 55L15 48L29 85L41 119L19 124L1 120L-12 125L-37 119L-22 86Z", ink, 3);
  shape(silk, "M-8 68L14 60L18 89L31 117L12 115L-2 93L-4 117L-28 119L-16 88Z");
  shape(light, "M17 68L24 83L35 115L29 113L18 92ZM-22 90L-27 112L-32 116Z");
  shape(ink, "M-11 83L-1 85L9 118L-7 114L-19 119Z");
  shape(gold, "M-33 113L-10 118L1 113L19 118L38 114L39 117L19 121L1 116L-10 121L-34 116Z");
  shape(shine, "M-9 94L-5 103L-10 112L-14 104Z");
  star(c, 16, 105, 4, shine);

  // Pointed hood, gold piping, deep shadow and two reflected lights.
  shape(silk, "M-29 42L-27 25L-16 10L2 1L19 5L31 20L32 32L43 42L30 44L35 53L16 65H-16L-31 55Z", ink, 3);
  shape(light, "M-26 24L-16 10L2 1L19 5L29 20L13 10L4 12L13 17L-6 15Z");
  shape("#b7b5ff", "M-24 22L-15 10L2 1L17 5L3 6L-10 13Z");
  shape(deep, "M5 18L22 26L30 41L40 42L25 45L32 51L12 61L15 47Z");
  shape(ink, "M-31 46L-25 30L-12 19L1 24L12 43L5 55L-15 61L-29 54Z", gold, 2.6);
  shape(shine, "M-30 41L-26 28L-12 17L-2 22L-12 21L-23 31Z");
  shape("#07091e", "M-26 42L-20 29L-11 24L0 30L6 45L-7 53L-24 49Z");
  for (const x of [-22, -8]) {
    glow(c, x, 41, 10, "#ffaf36", 0.84);
    shape(ivory, `M${x} 37l2 2v5l-2 2-2-2v-5Z`);
  }
  shape("#64374e", "M-28 52L-10 57L12 49L24 46L22 59L4 70L-24 64Z", ink, 2.4);
  shape("#d06850", "M-26 52L-11 57L18 48L12 54L-10 61L-24 58Z");
  shape(gold, "M-19 62L-3 65L19 54L5 67L-2 69Z");
  shape("#71fff5", "M-3 60L2 65L-3 71L-8 65Z", shine);

  // Raised lantern quill and sleeve.
  c.save();
  c.translate(-45 - 8 * arm, 80 - 15 * arm);
  shape(deep, "M25 -18L30 5L11 15L2 7L4 -6Z", ink, 2.5);
  shape(light, "M23 -17L20 -9L5 -1L4 -5Z");
  shape(gold, "M6 -6L13 10L9 11L2 -5Z");
  c.rotate(-0.09 - 0.24 * cast + 0.025 * bob);
  shape("#844339", "M-2 -41L3 -41L2 49L0 55L-2 49Z", ink, 1.8);
  shape(shine, "M-2 -41L0 -41L0 50L-2 49Z");
  for (const y of [-30, -22, 16, 44]) { c.fillStyle = gold; c.fillRect(-3.6, y, 7, 2.6); }
  shape(gold, "M0 -30L-12 -46L-9 -59L-1 -69L9 -58L12 -45Z", ink, 2);
  shape("#ba593b", "M-1 -35L-9 -47L-6 -55L0 -62L8 -47Z");
  shape(shine, "M0 -63Q-9 -76 10 -88L8 -79L4 -74L8 -76L6 -69Z", "#77462c");
  shape(ivory, "M-1 -62L1 -77L10 -88L3 -76Z");
  glow(c, 0, -48, 34 + 20 * cast, "#ff932e", 0.88);
  glow(c, 0, -48, 19, "#ffef79", 0.93);
  star(c, 0, -48, 11 + 3 * flutter, ivory);
  shape("#cb8051", "M-4 -4L3 -5L6 0L4 6L-5 5L-7 0Z", ink);
  shape(shine, "M-6 -3L3 -5L4 -1L-5 1Z");
  c.restore();

  // Open, illuminated folio resting on the other arm.
  shape(silk, "M20 61L31 78L27 94L12 101L2 87Z", ink, 2.5);
  shape(light, "M21 63L29 78L26 89L26 77Z");
  c.save();
  c.translate(-6, 81 + 1.5 * flutter - 4 * cast);
  glow(c, -3, -7, 35, "#ffbe68", 0.44);
  shape("#8f4740", "M-25 -6L-5 -1L21 -7L16 12L-5 17L-22 10Z", ink, 2);
  shape("#f3bb6f", "M-24 -9L-11 -8L-5 -3L6 -8L22 -10L16 8L-5 14L-21 8Z", "#7b4533", 1);
  shape(ivory, "M-24 -9L-11 -8L-5 -3L-5 10L-21 5ZM-4 -3L7 -8L22 -10L16 5L-4 11Z");
  shape("#b77547", "M-18 -4L-9 -2V0L-18 -3ZM-17 0L-10 2V3L-17 1ZM0 -2L14 -6L13 -4L0 0ZM1 2L12 -1L11 1L1 4Z");
  star(c, 3, -13 - flutter * 3, 4, ivory);
  c.restore();
  c.restore();
}

function arena(canvas, base, t) {
  const c = canvas.getContext("2d");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const dust = Array.from({ length: 60 }, () => [Math.random(), Math.random(), Math.random()]);
  let level = 0, effect, frame = 0, visible = true, disposed = false;
  let width, height, scale;
  function load(name) {
    const img = new Image();
    img.onload = schedule;
    img.src = `${base}${name}.webp`;
    return img;
  }
  const background = load("bg"), heroSprite = load("scribe"), sprites = levels.map(boss => load(boss.art));
  const flash = document.createElement("canvas");
  const flashContext = flash.getContext("2d");

  function schedule() {
    if (!frame && visible && !disposed) frame = requestAnimationFrame(draw);
  }
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    scale = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    schedule();
  });
  resize.observe(canvas);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) schedule();
  });
  observer.observe(canvas);
  motion.addEventListener("change", schedule);

  function library(time) {
    const w = width, h = height;
    if (background.naturalWidth) {
      const bw = Math.max(w + 16, (h + 12) * 1200 / 675), bh = bw * 675 / 1200;
      const x = (w - bw) / 2 + Math.sin(time * 0.34) * 4, y = (h - bh) * 0.64 + Math.sin(time * 0.41) * 2;
      c.drawImage(background, x, y, bw, bh);
      const flicker = 0.41 + 0.08 * Math.sin(6 * time) + 0.05 * Math.cos(13 * time);
      for (const [u, v] of [[0.093, 0.47], [0.305, 0.415], [0.695, 0.415], [0.906, 0.47]]) {
        glow(c, x + u * bw, y + v * bh, 0.085 * bw, "#ff9233", flicker);
      }
    }
    const shade = c.createRadialGradient(w / 2, h * 0.58, 0, w / 2, h * 0.58, w * 0.6);
    shade.addColorStop(0, "#14092430");
    shade.addColorStop(0.7, "#11081d60");
    shade.addColorStop(1, "#070713c4");
    c.fillStyle = shade;
    c.fillRect(-8, -8, w + 16, h + 16);
    for (const [u, v, z] of dust) {
      const x = u * w + 12 * Math.sin(v * 73 + time);
      const y = ((v + time * (0.025 + z * 0.06)) % 1);
      const twinkle = Math.sin(time * 2.4 + u * 68);
      c.globalAlpha = Math.sin(y * Math.PI) * (0.68 + 0.32 * twinkle);
      if (z > 0.8) star(c, x, h * (1 - y), 2.5 + twinkle, "#ffebb3");
      else {
        c.fillStyle = z > 0.5 ? "#ffb544" : "#ffe193";
        c.fillRect(x, h * (1 - y), z + 1, z * 2 + 1);
      }
    }
    c.globalAlpha = 1;
  }

  function shadow(x, y, size, color) {
    c.save();
    c.translate(x, y);
    c.scale(1, 0.18);
    glow(c, 0, 0, size, "#030016", 1);
    ring(c, 0, 0, size * 0.84, color + "93", 1.9);
    c.restore();
  }

  function boss(img, x, y, w, h, color, hit, dead) {
    if (dead && hit > 0.84) return;
    c.save();
    c.translate(x, y);
    const decay = dead ? clamp((hit - 0.06) / 0.72) : 0;
    c.globalAlpha = 1 - decay;
    glow(c, 0, 0, h * 0.69, color, 0.5);
    if (img.naturalWidth) {
      c.imageSmoothingEnabled = false;
      if (decay > 0) {
        const sw = img.naturalWidth / 12, sh = img.naturalHeight / 12;
        for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
          const spin = Math.sin(i * 47 + j * 15), expansion = 1 + decay * (1.3 + spin);
          c.save();
          c.translate((i - 5.5) * w / 12 * expansion, (j - 5.5) * h / 12 * expansion - 44 * decay);
          c.rotate(decay * spin * 4);
          c.scale(1 - decay, 1 - decay);
          c.drawImage(img, i * sw, j * sh, sw, sh, -w / 24, -h / 24, w / 12, h / 12);
          c.restore();
        }
      } else {
        c.drawImage(img, -w / 2, -h / 2, w, h);
        if (hit >= 0 && hit < 0.25) {
          if (flash.width !== img.naturalWidth) {
            flash.width = img.naturalWidth;
            flash.height = img.naturalHeight;
          }
          flashContext.globalCompositeOperation = "copy";
          flashContext.drawImage(img, 0, 0);
          flashContext.globalCompositeOperation = "source-in";
          flashContext.fillStyle = hit < 0.09 ? "#fff" : "#ff454a";
          flashContext.fillRect(0, 0, flash.width, flash.height);
          c.globalAlpha = 1 - hit * 4;
          c.drawImage(flash, -w / 2, -h / 2, w, h);
        }
      }
      c.imageSmoothingEnabled = true;
    } else {
      ring(c, 0, 0, h * 0.28, color);
      star(c, 0, 0, h * 0.24, "#fff");
    }
    c.restore();
  }

  function bolt(u, x, y, endX, endY, good, color) {
    const point = v => [x + (endX - x) * v, y + (endY - y) * v - 31 * Math.sin(v * Math.PI)];
    c.save();
    c.lineCap = "round";
    for (const [stroke, thickness] of [[color + "50", 14], [color, 6], [good ? "#fffddd" : "#321146", 3]]) {
      c.strokeStyle = stroke;
      for (let i = 1; i <= 18; i++) {
        c.beginPath();
        c.lineWidth = thickness * (1 - i / 19);
        c.moveTo(...point(Math.max(0, u - (i - 1) * 0.021)));
        c.lineTo(...point(Math.max(0, u - i * 0.021)));
        c.stroke();
      }
    }
    const [px, py] = point(u);
    glow(c, px, py, 34, color, 0.94);
    star(c, px, py, 16, good ? "#fffde1" : "#ff71eb");
    star(c, px, py, 10, good ? "#fff" : "#2b0b4e");
    c.restore();
  }

  function burst(x, y, elapsed, color) {
    const { good, crit, final, particles } = effect;
    const duration = final ? 1.05 : 0.78;
    const u = clamp(elapsed / duration);
    if (u >= 1) return;
    c.save();
    if (!motion.matches) {
      glow(c, x, y, 86, good ? "#fff9c2" : "#ff2858", clamp(1 - elapsed * 4));
      c.globalAlpha = 1 - u;
      ring(c, x, y, 15 + 84 * Math.sqrt(u), color, 3 * (1 - u));
      for (const [angle, radius, size] of particles) {
        const distance = radius * (1 - (1 - u) ** 3);
        star(c, x + Math.cos(angle) * distance, y + Math.sin(angle) * distance + u * u * 40,
          size * (1 - u), size > 4 ? color : "#fff");
      }
    }
    const text = crit ? `${t("CRIT!", "CRÍTICO!")} ×${crit}` : "−1";
    c.globalAlpha = clamp((1 - u) * 4);
    c.translate(x, y - (motion.matches ? 0 : 48 * Math.sqrt(u)));
    c.textAlign = "center";
    c.font = `900 ${Math.min(crit ? 26 : 34, width / 15)}px Inter, sans-serif`;
    c.lineJoin = "round";
    c.lineWidth = 5;
    c.strokeStyle = "#1b102a";
    c.strokeText(text, 0, 0);
    c.fillStyle = !good ? "#ff8297" : crit ? "#ffdc71" : "#ffffff";
    c.fillText(text, 0, 0);
    c.restore();
  }

  function reward(x, y, size, color, time, progress) {
    c.save();
    c.translate(x, y + 3 * Math.sin(time * 2.2));
    c.scale(size, size);
    c.globalAlpha = progress;
    glow(c, 0, 0, 85, "#ffc04d", 0.58);
    c.save();
    c.rotate(time * 0.28);
    for (let i = 0; i < 12; i++) {
      c.rotate(tau / 12);
      star(c, 0, 58 + 8 * Math.cos(i * 6.7 + time), i % 3 ? 3 : 7, "#ffe6a0");
    }
    c.restore();
    c.scale(0.65 + 0.35 * progress, 0.65 + 0.35 * progress);
    ring(c, 0, 0, 39, "#ffe69c", 1.4);
    ring(c, 0, 0, 33, "#b77937", 4);
    c.fillStyle = "#271832";
    c.fill();
    ring(c, 0, 0, 33, "#ffdf8b", 1.8);
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.rotate(-0.08);
      for (let i = 0; i < 9; i++) {
        c.rotate(-0.21);
        c.beginPath();
        c.ellipse(0, 45, 7, 2.75, -0.52, 0, tau);
        c.fillStyle = i % 2 ? "#fff2b7" : "#ffca6a";
        c.fill();
      }
      c.restore();
    }
    glow(c, 0, 0, 31, color, 0.67);
    star(c, 0, 0, 28, "#ffb342");
    star(c, 0, 0, 22, "#fff3ac");
    star(c, 0, 0, 12, "#fff");
    c.restore();
  }

  function draw(now) {
    frame = 0;
    if (!width || !height || !visible || disposed) return;
    const still = motion.matches, time = still ? 0 : now / 1000;
    const w = width, h = height, compact = w < 535;
    const sprite = sprites[level], color = levels[level].color;
    const good = effect?.good, winning = good && effect.final;
    const elapsed = effect ? (now - effect.at) / 1000 : -2;
    const impact = elapsed - (effect?.duration || 0);
    const force = !still && impact >= 0 ? clamp(1 - impact * 3.5) ** 2 : 0;
    const cast = still ? 0 : clamp(elapsed * 9) * clamp(1 - (elapsed - 0.13) * 2.8);
    const bx = w * 0.245, hx = w * 0.77, ground = h - 21;
    const maxHeight = h - (compact ? 112 : 76);
    const ratio = (sprite.naturalWidth / sprite.naturalHeight) || 1;
    const bh = Math.min(maxHeight, w * 0.44 / ratio) * (1 + 0.012 * Math.sin(time * 3));
    const bw = bh * ratio, by = ground - bh / 2 - 4 + 4 * Math.sin(time * 2.2);
    const size = Math.min((maxHeight - 8) / 141, w / 332);
    const hy = ground - size * 64;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.fillStyle = "#120e25";
    c.fillRect(0, 0, w, h);
    c.translate(force * 6 * Math.sin(impact * 126), force * 4 * Math.cos(impact * 164));
    library(time);
    if (!winning || impact < 0.4) shadow(bx, ground, Math.max(bw * 0.45, 47), color);
    shadow(hx, ground, 57 * size, "#ffcd71");
    if (!still || !winning || impact < 0) {
      boss(sprite, bx + (good ? -24 * force : 18 * cast), by, bw, bh, color, good && !still ? impact : -1, winning);
    }
    if (winning && impact >= (still ? 0 : 0.53)) {
      reward(bx, by, Math.min(1.18, bh / 143), color, time, still ? 1 : clamp((impact - 0.53) * 2.5));
    }
    const hRatio = (heroSprite.naturalWidth / heroSprite.naturalHeight) || 0.92;
    const hh = Math.min(maxHeight * 0.96, w * 0.41 / hRatio) * (1 + 0.008 * Math.sin(time * 2.8));
    const hw = hh * hRatio;
    const heroX = hx + (good ? -22 * cast : 18 * force);
    const heroY = ground - hh / 2 + 2 - 2.5 * Math.sin(time * 2.4) - (winning && impact > 0 ? Math.sin(Math.min(impact * 5, Math.PI)) * 10 : 0);
    if (heroSprite.naturalWidth) {
      c.save();
      c.translate(heroX, heroY);
      if (good && cast > 0) c.rotate(-0.045 * cast);
      else if (!good && force > 0) c.rotate(0.06 * force);
      // Warm lantern glow right over the brass lantern on the left side of the sprite
      const lanternX = -hw * 0.355, lanternY = -hh * 0.315;
      glow(c, lanternX, lanternY, hw * (0.42 + 0.06 * Math.sin(time * 7.5) + 0.14 * cast), "#ffb84d", 0.52 + 0.28 * cast);
      c.imageSmoothingEnabled = false;
      c.drawImage(heroSprite, -hw / 2, -hh / 2, hw, hh);
      if (!good && force > 0.05) {
        if (flash.width !== heroSprite.naturalWidth || flash.height !== heroSprite.naturalHeight) {
          flash.width = heroSprite.naturalWidth;
          flash.height = heroSprite.naturalHeight;
        }
        flashContext.globalCompositeOperation = "copy";
        flashContext.drawImage(heroSprite, 0, 0);
        flashContext.globalCompositeOperation = "source-in";
        flashContext.fillStyle = force > 0.55 ? "#fff" : "#ff4566";
        flashContext.fillRect(0, 0, flash.width, flash.height);
        c.globalAlpha = Math.min(0.85, force);
        c.drawImage(flash, -hw / 2, -hh / 2, hw, hh);
      }
      c.imageSmoothingEnabled = true;
      c.restore();
    } else {
      c.save();
      c.translate(heroX, ground - 132 * size);
      c.scale(size, size);
      scholar(c, time, good ? cast : 0, good ? 0 : force, winning && impact > 0 ? clamp(impact * 3) : 0);
      c.restore();
    }

    if (effect && (!still || impact < 0)) {
      const boltColor = good ? "#ffbf48" : "#cf52ff";
      if (!still && elapsed > 0.1 && impact < 0) {
        const flight = clamp((elapsed - 0.1) / (effect.duration - 0.1));
        const castX = heroSprite.naturalWidth ? heroX - hw * 0.355 : hx - 22 - 70 * size;
        const castY = heroSprite.naturalWidth ? heroY - hh * 0.315 : ground - 111 * size;
        if (good) bolt(flight, castX, castY, bx, by, true, boltColor);
        else bolt(flight, bx + bw * 0.3, by - bh * 0.18, hx, hy, false, boltColor);
      }
      if (!good && force) {
        c.save();
        c.globalAlpha = force;
        glow(c, hx, hy, 86 * size, "#ffc4d9", 0.87);
        ring(c, hx, hy, 62 * size, "#ffcfdf", 3);
        ring(c, hx, hy, 68 * size, "#ff717f", 1.2);
        const red = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.58);
        red.addColorStop(0, "#dc002400");
        red.addColorStop(1, "#ff153dbf");
        c.fillStyle = red;
        c.fillRect(-8, -8, w + 16, h + 16);
        c.restore();
      }
      if (impact >= 0) burst(good ? bx : hx, good ? by : hy, impact, boltColor);
    }
    if (!still || (effect && impact < 0)) schedule();
  }

  return {
    reset(index) { level = index; effect = null; schedule(); },
    attack(good, crit, final) {
      const duration = motion.matches ? 0.08 : 0.37;
      const particles = Array.from({ length: final ? 66 : crit ? 39 : 25 }, () =>
        [Math.random() * tau, (35 + Math.random() * 85) * (final ? 1.5 : 1), 2 + 6 * Math.random()]);
      effect = { good, crit, final, particles, at: performance.now(), duration };
      schedule();
      return duration * 1000;
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      motion.removeEventListener("change", schedule);
      for (const img of [background, heroSprite, ...sprites]) img.onload = null;
    },
  };
}

const styles = `
.game-board.gm-ab {
  --panel:#181526; --metal:#f2cf8d; --mono:"JetBrains Mono",monospace;
  width:100%; border-radius:18px; border:1px solid #74617b66; container-type:inline-size;
  color:#fff8ef; background:var(--panel); font:500 13px/1.45 Inter,system-ui,sans-serif;
}
.gm-ab,.gm-ab * { box-sizing:border-box }
.gm-ab [hidden] { display:none!important }
/* Superscript positioning spans can otherwise intercept a tap on the row above. */
.gm-ab .katex { pointer-events:none }
.gm-ab button { touch-action:manipulation; -webkit-tap-highlight-color:transparent }
.gm-ab .game-stats { display:none }
.gm-ab header {
  min-height:52px; padding:7px 15px; flex-wrap:nowrap; gap:10px;
  display:grid; grid-template-columns:1fr auto 1fr; background:linear-gradient(120deg,#211d34,#181426);
}
.gm-ab header h3 { display:flex; align-items:center; gap:8px; white-space:nowrap; font-size:17px; font-weight:500 }
.gm-ab header h3 svg { width:23px; height:23px; color:var(--metal) }
.gm-ab .game-levels { gap:3px }
.gm-ab .game-levels button { min-width:33px; min-height:33px; color:#d6d1e4 }
.gm-ab .game-levels button[data-active=true] { background:#f6c9841c; box-shadow:inset 0 0 0 1px #ffda8c91 }
.gm-ab .game-tools { margin-left:auto; gap:5px; color:#e5dfee }
.gm-ab header [data-action=reset] { border-radius:20px; font-size:12px; gap:6px; padding:0 10px }
.gm-ab .game-field { height:clamp(236px,34.5cqw,262px); background:#171126 }
.gm-ab .game-field canvas { touch-action:pan-y }
.gm-ab .ab-hud {
  display:grid; grid-template-columns:1fr auto 1fr; gap:9px; align-items:start; padding:13px 19px 32px;
  position:absolute; inset:0 0 auto; pointer-events:none; text-shadow:0 1px 4px #000;
  background:linear-gradient(#08051aef,#090518ad 54%,transparent);
}
.gm-ab .ab-name { font:600 17px/1.25 Georgia,serif; letter-spacing:.005em; color:#fff5df }
.gm-ab .ab-vitals { display:flex; gap:9px; align-items:center; max-width:205px; margin-top:6px }
.gm-ab .ab-count { color:#fff; font:600 11px var(--mono); white-space:nowrap }
.gm-ab .ab-hp {
  position:relative; height:11px; flex:1; overflow:hidden; border-radius:5px; background:#391529;
  box-shadow:0 0 9px #ff375138,0 0 0 1px #1b0b17,0 0 0 2px #d6976e77;
}
.gm-ab .ab-hp::before,.gm-ab .ab-hp::after,.gm-ab .ab-hp i { content:""; display:block; position:absolute; inset:0 }
.gm-ab .ab-hp::before,.gm-ab .ab-hp i { transform-origin:left; transform:scaleX(var(--hp)) }
.gm-ab .ab-hp::before { background:#fff9ea; transition:transform .46s .18s ease-out }
.gm-ab .ab-hp i { background:linear-gradient(#ff958e,#ff4761 34%,#d91d43 85%,#ff546a); transition:transform .23s ease-out }
.gm-ab .ab-hp.full::before,.gm-ab .ab-hp.full i { transition:none }
.gm-ab .ab-hp::after { background:linear-gradient(90deg,transparent calc(100% - 2px),#310c20 calc(100% - 2px)) 1px 0/calc(100% / var(--steps)) 100% }
.gm-ab .ab-player { text-align:right }
.gm-ab .ab-lives { display:flex; justify-content:flex-end; align-items:center; gap:9px; margin-top:3px }
.gm-ab .ab-hearts { display:flex; gap:4px; filter:drop-shadow(0 0 5px #ff34516b) }
.gm-ab .ab-hearts svg { width:21px; height:19px; color:#ff405b; transition:opacity .2s }
.gm-ab .ab-hearts svg.spent { opacity:.32; color:#9d8093 }
.gm-ab .ab-combo { color:#ffd87a; font:800 11px var(--mono); display:flex; align-items:center; gap:3px; text-shadow:0 0 12px #ff7218 }
.gm-ab .ab-combo svg { color:#ffac46; width:15px; height:17px }
.gm-ab .ab-scroll {
  position:relative; margin:1px 6px; min-width:180px; padding:9px 19px; text-align:center;
  font:600 16px/1.4 Georgia,serif; color:#3c2430; text-shadow:0 1px #fff9;
  background:linear-gradient(90deg,#b78147,#f6dfac 8%,#fff2cd 50%,#f6dfac 92%,#b78147);
  border-block:1px solid #ffdc97; box-shadow:0 4px 12px #080513b8,inset 0 0 0 3px #e7be77,inset 0 0 0 4px #b38753;
}
.gm-ab .ab-scroll::before,.gm-ab .ab-scroll::after {
  content:""; position:absolute; width:10px; top:-4px; bottom:-4px; border-radius:4px;
  background:linear-gradient(90deg,#8c4c20,#ffda83 45%,#b67235 90%); border:1px solid #6d4225;
  box-shadow:inset 0 3px 0 #ffea97,inset 0 -3px 0 #d89a4e,0 1px 4px #230c1670;
}
.gm-ab .ab-scroll::before { left:-5px }
.gm-ab .ab-scroll::after { right:-5px }
.gm-ab .ab-scroll .katex { margin-left:4px; font-size:1.14em }
.gm-ab .ab-console {
  position:relative; border-top:1px solid #d6ad6d85; padding:12px 19px 11px;
  background:radial-gradient(90% 180% at 20% -40%,#372749,#20192f 65%,#181526);
  box-shadow:0 -9px 16px #0d09164d;
}
.gm-ab .ab-instruction,.gm-ab .ab-actions,.gm-ab .ab-options,.gm-ab .ab-end { display:flex; align-items:center; gap:10px }
.gm-ab .ab-instruction { gap:13px; min-height:26px; margin-bottom:9px }
.gm-ab .ab-step { flex:none; color:var(--metal); font:650 11px/1.5 var(--mono); letter-spacing:.06em; text-transform:uppercase; padding-right:13px; border-right:1px solid #ffffff3b }
.gm-ab .ab-prompt { font-size:15px; font-weight:550; line-height:1.5 }
.gm-ab .ab-prompt .katex { color:#fff0ce; margin-left:5px; display:inline-block }
.gm-ab .ab-options { flex:1; gap:8px }
.gm-ab .ab-actions button,.gm-ab .ab-end button {
  min-height:43px; min-width:0; gap:7px; border:1px solid #9887b060; background:#ffffff09; padding:0 17px;
  color:#efe7ff; border-radius:24px; font-weight:600; transition:background .16s,border-color .16s,transform .12s,box-shadow .16s;
}
.gm-ab .ab-actions svg,.gm-ab .ab-end svg { width:17px; height:17px }
.gm-ab .ab-options button {
  position:relative; flex:1; padding:0 4px; border-radius:10px; font-size:16px; color:#fff9f2;
  background:linear-gradient(#ffffff0d,#ffffff05),#2a233e; border-color:#8975ab82; box-shadow:0 2px 0 #100d1d;
}
.gm-ab .ab-options button .katex { font-size:1.18em }
.gm-ab .ab-options kbd {
  position:absolute; left:9px; font:550 10px var(--mono); background:#17132869; color:#cfc4dd; padding:1px 4px;
  border:1px solid #ffffff21; border-radius:4px;
}
.gm-ab .ab-options button[aria-pressed=true] { color:#ffe6ad; border-color:var(--metal); background:#4a3638; box-shadow:0 0 12px #ffa74726,inset 0 0 0 1px #f2cf8d50 }
.gm-ab .ab-options button.ab-wrong { border-color:#ff7288; color:#ffb0be; background:#57293c }
.gm-ab .ab-actions .ab-strike,.gm-ab .ab-end button {
  color:#372133; background:var(--metal); border-color:#ffe6b1; min-width:118px;
  box-shadow:0 2px 0 #9d6c45,0 0 18px #ffb94621; font-weight:720; font-size:14px;
}
.gm-ab .ab-actions .ab-strike:hover:not(:disabled),.gm-ab .ab-end button:hover:not(:disabled) { background:#ffe4a9 }
.gm-ab .ab-actions button:hover:not(:disabled) { border-color:#e9c98f }
.gm-ab .ab-actions button:active,.gm-ab .ab-end button:active { transform:translateY(2px); box-shadow:none }
.gm-ab .ab-guide { margin-top:9px; min-height:20px; color:#d0c6df; font-size:12.5px; line-height:1.55 }
.gm-ab .ab-guide .katex { font-size:1.1em }
.gm-ab [data-tone=hint] { color:#ffdb98 }
.gm-ab [data-tone=miss] { color:#ffadbc }
.gm-ab .ab-end { min-height:72px; justify-content:space-between; flex-wrap:wrap }
.gm-ab .ab-end strong { font:600 21px/1.4 Georgia,serif; color:var(--metal) }
.gm-ab .ab-end .ab-guide { margin:4px 0 0; font-size:14px }
.gm-ab .ab-paper {
  --margin:43px; --rule:26px; position:relative; isolation:isolate; overflow:hidden;
  background:linear-gradient(90deg,transparent var(--margin),#ca536264 var(--margin) calc(var(--margin) + 1px),transparent 0),
    linear-gradient(95deg,#eaddbe55,transparent 16%,#fffaf444 72%,#ecd8ac40),#f8f4e8;
  box-shadow:inset 0 3px 7px #895b2721; color:#292641; padding-bottom:6px;
}
.gm-ab .ab-paper-head { display:flex; align-items:center; min-height:39px; gap:7px; padding-right:18px; border-bottom:1px solid #7794b057 }
.gm-ab .ab-paper-head svg { color:#694c45; height:21px; width:var(--margin); flex:none; margin-right:4px }
.gm-ab .ab-paper-head b { font:600 16px Georgia,serif }
.gm-ab .ab-caption { color:#78655a; font-size:12px; font-style:italic }
.gm-ab .ab-topic { margin-left:auto; font:540 11px var(--mono); color:#776050 }
.gm-ab .ab-modulus { font-size:12px; margin-left:3px; color:#57434b }
.gm-ab .ab-rows {
  min-height:calc(var(--rule) * 4); font-size:14px;
  background:repeating-linear-gradient(transparent 0 calc(var(--rule) - 1px),#7898be50 calc(var(--rule) - 1px) var(--rule));
}
.gm-ab .ab-line { display:grid; grid-template-columns:var(--margin) 110px auto; align-items:center; min-height:var(--rule); padding-right:7px }
.gm-ab .ab-line > small { text-align:center; font:500 11px var(--mono); color:#896559 }
.gm-ab .ab-label { padding-left:12px; font:italic 14px Georgia,serif; color:#644965 }
.gm-ab .ab-line .katex { color:#273858; font-size:1.14em }
.gm-ab .ab-line:last-child .katex { color:#224e74 }
.gm-ab .ab-wait { opacity:.56 }
.gm-ab .ab-wait > :last-child::after { content:""; display:inline-block; height:14px; width:1.5px; margin-left:3px; vertical-align:-2px; background:#375599; animation:ab-pen 1.25s steps(2) infinite }
.gm-ab .ab-written { animation:ab-ink .58s ease-out }
.gm-ab .ab-seal { position:absolute; width:122px; height:122px; right:18px; bottom:-14px; color:#92704f; opacity:.13; z-index:-1 }
@keyframes ab-ink { from { clip-path:inset(0 90% 0 0); background:#ffcb5a85 } to { clip-path:inset(0); background:transparent } }
@keyframes ab-pen { 50% { opacity:.18 } }
@container (max-width:660px) {
  .gm-ab .ab-actions { gap:7px }
  .gm-ab .ab-options { gap:6px }
  .gm-ab .ab-options kbd,.gm-ab .ab-topic,.gm-ab header [data-action=reset] span { display:none }
  .gm-ab .ab-modulus { margin-left:auto; margin-right:8px }
  .gm-ab .ab-console { padding-inline:13px }
  .gm-ab .ab-actions > button { padding:0 13px; min-width:auto }
  .gm-ab .ab-actions .ab-strike { min-width:97px }
  .gm-ab .ab-hud { padding-inline:13px }
  .gm-ab .ab-name { font-size:15px }
  .gm-ab .ab-scroll { min-width:154px; padding:7px 12px; font-size:15px }
  .gm-ab .ab-seal { width:95px; height:95px }
  .gm-ab header [data-action=reset] { padding:0 }
  .gm-ab header { grid-template-columns:auto 1fr auto; gap:6px; padding-inline:9px }
  .gm-ab .game-levels { justify-content:center }
}
@container (max-width:534px) {
  .gm-ab .game-field { height:258px }
  .gm-ab .ab-hud { grid-template-columns:1fr auto; gap:7px; padding:10px 13px 5px; background:linear-gradient(#08051aef,#0905189e 46%,transparent) }
  .gm-ab .ab-scroll { grid-row:2; grid-column:1/-1; justify-self:center; padding:4px 15px; font-size:14px }
  .gm-ab .ab-vitals { margin-top:4px; max-width:170px }
  .gm-ab .ab-name { font-size:14px }
  .gm-ab .ab-combo { font-size:10px }
  .gm-ab .ab-hearts svg { width:17px; height:16px }
  .gm-ab header h3 { font-size:15px; white-space:normal; line-height:1.1 }
  .gm-ab header h3 svg { display:none }
  .gm-ab .game-levels,.gm-ab .game-tools { gap:1px }
  .gm-ab .game-tools button,.gm-ab .game-levels button { min-width:30px; min-height:35px }
  .gm-ab .ab-actions { display:grid; grid-template-columns:1fr 1.4fr; gap:9px }
  .gm-ab .ab-options { grid-column:1/-1 }
  .gm-ab .ab-options button { min-height:41px; font-size:15px }
  .gm-ab .ab-actions > button { min-height:40px }
  .gm-ab .ab-instruction { gap:9px }
  .gm-ab .ab-step { font-size:10px; padding-right:8px }
  .gm-ab .ab-prompt { font-size:14px }
  .gm-ab .ab-prompt .katex { font-size:1.12em; margin-left:0 }
  .gm-ab .ab-guide { font-size:12px; min-height:37px; margin-top:8px }
  .gm-ab .ab-paper { --margin:31px }
  .gm-ab .ab-paper-head { gap:5px; padding-right:4px }
  .gm-ab .ab-paper-head b { font-size:14px }
  .gm-ab .ab-caption { font-size:11px }
  .gm-ab .ab-line { grid-template-columns:var(--margin) 76px auto; font-size:clamp(13px,3.35cqw,14px) }
  .gm-ab .ab-label { padding-left:8px; font-size:12px }
  .gm-ab .ab-seal { width:80px; height:80px; right:0 }
}
@container (max-width:380px) {
  .gm-ab header h3 { font-size:14px; flex:initial }
  .gm-ab .ab-player .ab-name { font-size:13px }
  .gm-ab .ab-combo { font-size:9px }
}
@container (max-width:330px) {
  .gm-ab .ab-line { grid-template-columns:var(--margin) auto }
  .gm-ab .ab-line > :last-child { padding-left:8px }
  .gm-ab .ab-label { display:none }
  .gm-ab .ab-caption,.gm-ab .ab-player .ab-name { display:none }
  .gm-ab .ab-lives { flex-direction:column-reverse; gap:3px }
  .gm-ab .ab-options button { font-size:13px }
}
@container (min-width:331px) and (max-width:368px) {
  .gm-ab .ab-caption { font-size:10px }
  .gm-ab .ab-modulus { font-size:11px; margin-right:3px }
}
@media (hover:none) { .gm-ab .ab-options kbd { display:none } }
@media (prefers-reduced-motion:reduce) { .gm-ab *,.gm-ab .ab-hp::before { animation:none!important; transition:none!important } }
`;


const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const feather = icon("M3 21 16 8M6 18Q4 9 11 5T21 3Q21 8 18 12L14 13H17Q14 19 6 18Z");
const wand = icon("m3 18 11-11 3 3L6 21zM11 10l3 3M6 3v5M3.5 5.5h5M20 13v5m-2.5-2.5h5M19 2v4m-2-2h4");
const bulb = icon("M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 20h4m-3 2h2");
const heart = `<svg viewBox="0 0 20 18" aria-hidden="true"><path fill="currentColor" stroke="#ff9a93" stroke-width=".7" d="M1 3H3V1H8V3H12V1H17V3H19V9H17V11H15V13H13V15H11V17H9V15H7V13H5V11H3V9H1Z"/><path d="M4 6V4H7" stroke="#fff1de" stroke-width="1.8" fill="none"/></svg>`;
const flame = `<svg viewBox="0 0 18 22" aria-hidden="true"><path fill="currentColor" d="M9 0C3 4 9 9 4 12Q2 10 3 7C-5 20 8 24 14 19Q21 13 13 6Q14 10 12 10C14 6 9 3 9 0Z"/></svg>`;
const seal = `<svg class="ab-seal" viewBox="-60 -60 120 120" stroke="currentColor" fill="none" aria-hidden="true">
  <circle r="47"/><circle r="42"/><circle r="31"/>
  ${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${i * 45})"><path d="M0 -54L-6 -14L0 0L6 -14ZM0 -54V0"/><circle cx="17" cy="-41" r="1.7"/></g>`).join("")}
</svg>`;

export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  const t = (en, br) => pt ? br : en;
  const labels = {
    reset: t("New Problem", "Novo Problema"),
    mute: t("Mute", "Desativar som"),
    hint: t("A lantern scribe faces an algorithm boss in a moonlit library.", "Um escriba com uma lanterna enfrenta um chefe na biblioteca ao luar."),
  };
  const name = level => pt ? level.titlePt : level.titleEn;
  const root = board(container, "ab", levels, pt, labels, "", "");
  root.classList.add("gm-ab");
  root.lang = pt ? "pt-BR" : "en";
  root.tabIndex = -1;
  const $ = selector => root.querySelector(selector);
  const tabs = [...root.querySelectorAll("[data-lv]")];
  const action = key => $(`[data-action="${key}"]`);
  const style = document.createElement("style");
  style.textContent = styles;
  root.prepend(style);
  $("h3").innerHTML = `${icon("M12 1 14 9 22 12 14 15 12 23 10 15 2 12 10 9ZM4 7l3-3m10 0 3 3m0 10-3 3M7 20l-3-3")}${t("Algorithm Boss Arena", "Arena de Algoritmos")}`;
  action("reset").insertAdjacentHTML("beforeend", `<span>${labels.reset}</span>`);
  $(".game-win").remove();
  $(".game-alert").remove();
  $(".game-field").insertAdjacentHTML("beforeend", `
    <div class="ab-hud">
      <div>
        <div class="ab-name ab-boss"></div>
        <div class="ab-vitals">
          <div class="ab-hp" role="meter" aria-label="${t("Boss health", "Vida do chefe")}" aria-valuemin="0"><i></i></div>
          <span class="ab-count"></span>
        </div>
      </div>
      <div class="ab-scroll"></div>
      <div class="ab-player">
        <div class="ab-name">${t("Lantern Scribe", "Escriba da Luz")}</div>
        <div class="ab-lives">
          <span class="ab-combo" hidden></span>
          <span class="ab-hearts" role="img">${heart.repeat(3)}</span>
        </div>
      </div>
    </div>`);
  $("footer").outerHTML = `
    <div class="ab-console">
      <div class="ab-turn">
        <div class="ab-instruction" aria-live="polite" aria-atomic="true">
          <span class="ab-step"></span>
          <span class="ab-prompt"></span>
        </div>
        <div class="ab-actions">
          <div class="ab-options" role="group" aria-label="${t("Choose an answer", "Escolha uma resposta")}"></div>
          <button type="button" data-action="hint">${bulb}${t("Hint", "Dica")}</button>
          <button type="button" data-action="strike" class="ab-strike">${wand}${t("Strike", "Atacar")}</button>
        </div>
        <div class="ab-guide" role="status"></div>
      </div>
      <div class="ab-end" role="status" hidden></div>
    </div>
    <div class="ab-paper">
      ${seal}
      <div class="ab-paper-head">
        ${feather}<b>${t("Your exam paper", "Sua folha de prova")}</b>
        <span class="ab-caption">· ${t("fills in as you hit", "preenche a cada acerto")}</span>
        <span class="ab-topic"></span>
        <span class="ab-modulus"></span>
      </div>
      <div class="ab-rows" role="list"></div>
    </div>`;

  const base = `${assetBase.replace(/\/?$/, "/")}boss-assets/`;
  const scene = arena($("canvas"), base, t);
  const audio = sounds(base);
  const bags = levels.map(() => []);
  const seen = new Set();
  const options = $(".ab-options"), rows = $(".ab-rows");
  let level, values, problem, index, lives, streak, selected, assisted, busy, done, started, timer;
  const current = () => problem.steps[index];
  const total = () => problem.steps.length;

  function hud() {
    const remaining = total() - index;
    $(".ab-hp").classList.toggle("full", index === 0);
    $(".ab-hp").style.setProperty("--hp", remaining / total());
    $(".ab-hp").setAttribute("aria-valuenow", remaining);
    $(".ab-count").textContent = `${remaining} / ${total()}`;
    $(".ab-hearts").setAttribute("aria-label", t(`${lives} hearts left`, `${lives} vidas restantes`));
    $(".ab-hearts").querySelectorAll("svg").forEach((s, i) => s.classList.toggle("spent", i >= lives));
    $(".ab-combo").hidden = streak < 2;
    $(".ab-combo").innerHTML = `${flame}COMBO ×${streak}`;
  }

  function guide(content, tone = "") {
    const message = $(".ab-turn .ab-guide");
    message.innerHTML = content;
    message.dataset.tone = tone;
  }

  function line(written) {
    const step = current();
    const left = step.row.split(/=|\\equiv/)[0];
    const work = written ? step.row : `${left}${step.row.startsWith(left + "=") ? "=" : "\\equiv"}\\,?`;
    return `<div class="ab-line ${written ? "ab-written" : "ab-wait"}" role="listitem">
      <small>${String(index + 1).padStart(2, "0")}</small>
      <span class="ab-label">${step.label}</span><span>${math(work)}</span>
    </div>`;
  }

  function renderStep() {
    const step = current();
    selected = -1;
    assisted = false;
    $(".ab-step").textContent = `${t("Step", "Passo")} ${index + 1} / ${total()}`;
    $(".ab-prompt").innerHTML = step.prompt;
    options.innerHTML = step.choices.map((choice, i) => {
      const label = typeof choice === "string" && /^[A-Za-z]/.test(choice) ? choice : math(choice);
      return `<button type="button" data-choice="${i}" aria-pressed="false" aria-keyshortcuts="${i + 1}"><kbd aria-hidden="true">${i + 1}</kbd>${label}</button>`;
    }).join("");
    guide(step.guide);
    rows.insertAdjacentHTML("beforeend", line(false));
  }

  function start(next, retry = false) {
    clearTimeout(timer);
    audio.stop();
    if (!retry) {
      if (!seen.has(next)) values = levels[next].first;
      else {
        if (!bags[next].length) {
          const last = next === level ? values : levels[next].first;
          bags[next] = shuffle(problems(next).filter(v => String(v) !== String(last)));
        }
        values = bags[next].pop();
      }
    }
    seen.add(next);
    level = next;
    problem = question(level, values, t);
    index = streak = 0;
    lives = 3;
    busy = done = false;
    started = false;
    scene.reset(level);
    tabs.forEach((button, i) => {
      button.dataset.active = i === level;
      button.setAttribute("aria-pressed", i === level);
      button.title = name(levels[i]);
    });
    $(".ab-boss").textContent = name(levels[level]);
    $(".ab-hp").setAttribute("aria-valuemax", total());
    $(".ab-hp").style.setProperty("--steps", total());
    $(".ab-scroll").innerHTML = `${level === 0 ? t("Reduce", "Reduza") : t("Find", "Calcule")} ${math(problem.target)}`;
    $(".ab-topic").textContent = problem.topic;
    $(".ab-modulus").innerHTML = level === 1 ? "" : math(`\\mathrm{mod}\\,${values[2]}`);
    $(".ab-turn").hidden = false;
    $(".ab-end").hidden = true;
    rows.replaceChildren();
    hud();
    renderStep();
  }

  function finish(won) {
    done = true;
    if (won) tabs[level].dataset.solved = true;
    const title = won ? t("Boss defeated!", "Chefe derrotado!") : t("Out of hearts", "Sem vidas");
    const caption = won ? math(`${problem.target}=${problem.result}`) : current().explanation;
    const label = !won ? t("Try again", "Tentar de novo")
      : level === levels.length - 1 ? labels.reset : t("Next Boss →", "Próximo Boss →");
    $(".ab-end").innerHTML = `<div><strong>${title}</strong><div class="ab-guide">${caption}</div></div>
      <button type="button" data-action="continue">${label}</button>`;
    $(".ab-end").hidden = false;
    $(".ab-turn").hidden = true;
    audio.play(won ? "victory" : "defeat", 0.46, 0.28);
  }

  function choose(i) {
    if (busy || done || i < 0 || i >= current().choices.length) return;
    selected = i;
    [...options.children].forEach((button, j) => {
      button.classList.remove("ab-wrong");
      button.setAttribute("aria-pressed", i === j);
    });
    if (!assisted) guide(current().guide);
  }

  function strike() {
    if (busy || done) return;
    if (selected < 0) {
      guide(t("Pick an answer first, then strike.", "Escolha uma resposta antes de atacar."), "hint");
      return;
    }
    busy = true;
    const step = current();
    const good = step.choices[selected] === step.answer;
    const final = good && index + 1 === total();
    streak = good && !assisted ? streak + 1 : 0;
    const crit = streak >= 3 ? streak : 0;
    if (!good) {
      assisted = true;
      options.children[selected].classList.add("ab-wrong");
      guide(step.explanation, "miss");
    }
    audio.play("cast", good ? 0.4 : 0.25);
    const delay = scene.attack(good, crit, final);
    timer = setTimeout(() => {
      const focused = $(".ab-turn").contains(document.activeElement);
      audio.play(good ? crit ? "crit" : "hit" : "hurt");
      if (good) {
        if (streak === 2) audio.play("combo", 0.36, 0.06);
        audio.play("write", 0.35, 0.07);
        rows.lastElementChild.outerHTML = line(true);
        index++;
        if (final) finish(true);
        else renderStep();
      } else {
        lives--;
        selected = -1;
        for (const button of options.children) button.setAttribute("aria-pressed", "false");
        if (!lives) finish(false);
      }
      hud();
      busy = false;
      if (focused && matchMedia("(pointer:fine)").matches) {
        (done ? action("continue") : options.firstElementChild).focus({ preventScroll: true });
      }
    }, delay);
  }

  function engage() {
    audio.unlock();
    if (!started) { started = true; audio.play("start", 0.28); }
  }
  function click(event) {
    const button = event.target.closest("button");
    if (!button) { root.focus({ preventScroll: true }); return; }
    const key = button.dataset.action;
    if (key === "mute") {
      const muted = audio.toggle();
      button.title = muted ? t("Unmute", "Ativar som") : labels.mute;
      button.setAttribute("aria-label", button.title);
      $('[data-el="vol-on"]').style.display = muted ? "none" : "";
      $('[data-el="vol-off"]').style.display = muted ? "" : "none";
      return;
    }
    if (button.hasAttribute("data-lv")) {
      if (+button.dataset.lv === level) return;
      start(+button.dataset.lv);
    } else if (key === "reset") start(level);
    else if (key === "continue") {
      start(lives && level < levels.length - 1 ? level + 1 : level, lives === 0);
      if (matchMedia("(pointer:fine)").matches) options.firstElementChild.focus({ preventScroll: true });
    }
    engage();
    if (busy || done) return;
    if (button.hasAttribute("data-choice")) choose(+button.dataset.choice);
    if (key === "hint") {
      assisted = true;
      choose(current().choices.indexOf(current().answer));
      guide(current().explanation, "hint");
      if (matchMedia("(pointer:fine)").matches) action("strike").focus({ preventScroll: true });
    }
    if (key === "strike") strike();
  }
  function keydown(event) {
    if (event.altKey || event.metaKey || event.ctrlKey || done) return;
    const number = /^[123]$/.test(event.key);
    const submit = event.key === "Enter" && selected >= 0 &&
      (event.target === root || event.target === options.children[selected] || event.target === action("strike"));
    if (!number && !submit) return;
    event.preventDefault();
    if (event.repeat || busy) return;
    engage();
    if (number) {
      const i = Number(event.key) - 1;
      choose(i);
      options.children[i]?.focus({ preventScroll: true });
    } else strike();
  }

  root.addEventListener("click", click);
  root.addEventListener("keydown", keydown);
  start(0);
  return function cleanup() {
    clearTimeout(timer);
    root.removeEventListener("click", click);
    root.removeEventListener("keydown", keydown);
    scene.destroy();
    audio.destroy();
    root.remove();
  };
}
