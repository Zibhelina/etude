import { Scene, VMobject, Line, Polygon, GlowDot, TrueDot, readEtudeManimPalette, watchEtudeTheme } from "./engine.js";

// Use CSS pixels as scene units, with the origin at the center and y pointing up.
const p = (x, y) => [x, y, 0];
const origin = p(0, 0);
const path = (color, width, opacity = 1) =>
  new VMobject()
    .setFillOpacity(0)
    .setColor(color)
    .setStrokeWidth(width * 100)
    .setStrokeOpacity(opacity);
const line = (color, width, opacity = 1) => new Line({ color, strokeWidth: width * 100 }).setStrokeOpacity(opacity);

// One compound GPU stroke for a whole grid or set of dashes.
function segments(stroke, pairs) {
  const points = [];
  for (const [[x, y], [u, v]] of pairs) {
    points.push(p(x, y), p((2 * x + u) / 3, (2 * y + v) / 3), p((x + 2 * u) / 3, (y + 2 * v) / 3), p(u, v));
  }
  stroke.setBaseSubpathLengths(pairs.map(() => 4));
  stroke.setPoints3D(points);
}

function dashes([x, y], [u, v], step = 9) {
  const n = Math.ceil(Math.hypot(u - x, v - y) / step);
  const at = (t) => p(x + ((u - x) * t) / n, y + ((v - y) * t) / n);
  return Array.from({ length: n }, (_, k) => [at(k), at(k + 0.54)]);
}

function label(host, html, x, y) {
  const el = document.createElement("span");
  el.innerHTML = html;
  host.append(el);
  place(el, x, y);
  return el;
}
function place(el, x, y) {
  el.style.left = `calc(50% + ${x}px)`;
  el.style.top = `calc(50% - ${y}px)`;
}

function arrow(scene, color, width) {
  const shaft = line(color, width);
  const head = new Polygon({ vertices: [origin, p(1, 0), p(0, 1)], color, fillOpacity: 1, strokeWidth: 0 });
  const halo = new GlowDot({ radius: 22, color, opacity: 0.56 });
  scene.add(halo, shaft, head);
  return (from, to, visible = true) => {
    const dx = to[0] - from[0],
      dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    halo.visible = visible;
    shaft.visible = head.visible = visible && length > 1;
    if (!visible) return;
    halo.moveTo(to);
    if (length <= 1) return;
    const scale = Math.min(13 / length, 0.65);
    const x = dx * scale,
      y = dy * scale;
    const base = p(to[0] - x, to[1] - y);
    shaft.setPointsAsCorners([from, p(to[0] - 0.75 * x, to[1] - 0.75 * y)]);
    head.setVertices([to, p(base[0] - 0.48 * y, base[1] + 0.48 * x), p(base[0] + 0.48 * y, base[1] - 0.48 * x)]);
  };
}

function plane(scene, host, model, pal, w, h) {
  const unit = h / 3.07;
  const { blue, gold, muted } = pal;
  const reference = path(muted, 1, 0.14);
  const moving = [path(blue, 1.1), path(blue, 1.1)];
  const axes = path(muted, 1.25, 0.84);
  const extent = Math.hypot(w, h);
  const ticks = [];
  const grid = [],
    axis = [];
  for (const vertical of [false, true]) {
    const point = (x, y) => (vertical ? p(y, x) : p(x, y));
    const edge = (vertical ? h : w) - 9;
    axis.push([point(-edge, 0), point(edge, 0)], ...[-1, 1].map((s) => [point(edge - 6, s * 4), point(edge, 0)]));
    for (let k = -Math.floor(edge / unit); k <= edge / unit; k++) {
      if (!k) continue;
      const z = k * unit;
      grid.push([point(z, -extent), point(z, extent)]);
      axis.push([point(z, -2), point(z, 2)]);
      if (Math.abs(k) > (vertical ? 2 : 3)) continue;
      const [x, y] = point(z, -15);
      ticks.push({ x, y, el: label(host, String(k).replace("-", "−"), x, y) });
    }
  }
  segments(reference, grid);
  segments(axes, axis);
  const area = new Polygon({
    vertices: [origin, p(unit, 0), p(unit, unit), p(0, unit)],
    color: blue,
    fillOpacity: 0.26,
    strokeWidth: 135,
  });
  const rim = path(blue, 6, 0.09);
  scene.add(reference, ...moving, axes, rim, area);
  const arrows = [blue, gold].map((color) => arrow(scene, color, 3.4));
  const labels = model.hats.map((hat, i) => {
    const el = label(host, hat, 0, 0);
    el.className = "basis-label";
    el.style.color = i ? gold : blue;
    return el;
  });
  const dots = [blue, gold].map((color) => new TrueDot({ color, radius: 6, strokeColor: pal.bg, strokeRatio: 0.2 }));
  scene.add(...dots);
  let tips;
  function draw(intro) {
    const [[a, b], [c, d]] = model.vectors;
    const u = p(a * unit, b * unit),
      v = p((c + intro * 0.58) * unit, d * unit);
    const det = u[0] * v[1] - u[1] * v[0];
    // Project each family onto its normal. Fade crowded lines near a singular matrix.
    [u, v].forEach(([x, y], i) => {
      const lines = [],
        stroke = moving[i];
      const len = Math.hypot(x, y);
      stroke.visible = len > 0;
      if (!len) return;
      const dx = x / len,
        dy = y / len,
        spacing = Math.abs(det) / len;
      stroke.setStrokeOpacity(0.28 * Math.min(1, Math.max(0, (spacing - 4) / 9)));
      const count = spacing < 4 ? 0 : Math.floor((w * Math.abs(dy) + h * Math.abs(dx)) / spacing);
      const end = (k, t) => p(t * dx - k * spacing * dy, t * dy + k * spacing * dx);
      for (let k = -count; k <= count; k++) lines.push([end(k, -extent), end(k, extent)]);
      segments(stroke, lines);
    });
    const vertices = [origin, u, p(u[0] + v[0], u[1] + v[1]), v];
    const tone = det < 0 ? gold : blue;
    area.visible = rim.visible = Math.abs(det) > 1;
    if (area.visible) {
      area.setColor(tone).setVertices(vertices);
      rim.setColor(tone).setPointsAsCorners([...vertices, origin]);
    }
    tips = [u, v];
    const overlap = Math.hypot(u[0] - v[0], u[1] - v[1]) < 12;
    tips.forEach((pt, i) => {
      const x = pt[0],
        y = pt[1];
      arrows[i](origin, pt);
      dots[i].moveTo(p(x + (overlap ? (i ? 7 : -7) : 0), y));
      const side = (overlap ? i === 0 : x < 0) ? -1 : 1;
      place(labels[i], x + 13 * side, y + (y < 0 ? -16 : 17));
    });
    for (const tick of ticks) {
      tick.el.hidden = tips.some(([x, y]) => Math.hypot(tick.x - x, tick.y - y) < 23);
    }
  }
  return {
    draw,
    start(x, y) {
      const [a, b] = tips.map((t) => Math.hypot(t[0] - x, t[1] - y));
      // If both columns coincide, expose both handles and favor the other
      // column at the shared point so a rotation can be completed by drag.
      if (tips[0][0] === tips[1][0] && tips[0][1] === tips[1][1] && a < 23) {
        model.select(Math.abs(x - tips[0][0]) < 3 ? 1 - model.selected : Number(x > tips[0][0]));
      } else if (Math.min(a, b) <= 23) model.select(a < b ? 0 : 1);
      return true;
    },
    move(x, y) {
      model.set(x / unit, y / unit, false);
    },
    end: model.snap,
  };
}

function bench(scene, host, model, pal, w, h) {
  const { blue, gold, muted, text, isDark } = pal;
  const { f, limit, slider } = model;
  const objectColor = isDark ? "#abe1dc" : blue;
  const scale = w / limit,
    height = h * 0.245,
    aperture = h * 0.87;
  const axis = path(muted, 1, 0.56);
  const guides = [...dashes(p(-w, 0), p(w, 0)), ...dashes(p(0, -h), p(0, h))];
  scene.add(axis);
  for (const k of [-2, -1, 1, 2]) {
    const x = k * f * scale,
      y = Math.sign(k) * h * 0.36;
    const center = p(x, 0);
    guides.push(...dashes(center, p(x, y * 0.68), 6));
    scene.add(
      new GlowDot({ center, color: blue, radius: 12, opacity: 0.8 }),
      new TrueDot({ center, color: text, radius: 2.8 })
    );
    label(host, (Math.abs(k) === 2 ? "2" : "") + "<i>F</i>", x, y);
  }
  segments(axis, guides);
  const glass = path(blue, 1.5).setFillOpacity(0.58);
  const bend = aperture * 0.2;
  glass.setPoints3D([
    p(0, aperture),
    p(-bend, aperture * 0.37),
    p(-bend, -aperture * 0.37),
    p(0, -aperture),
    p(bend, -aperture * 0.37),
    p(bend, aperture * 0.37),
    p(0, aperture),
  ]);
  glass.setFillGradient({
    type: "linear",
    stops: [
      { offset: 0, color: blue },
      { offset: 0.29, color: isDark ? "#355154" : "#d1e3df" },
      { offset: 0.55, color: pal.bg },
      { offset: 1, color: blue },
    ],
  });
  scene.add(glass);
  const rays = [blue, isDark ? "#81aff7" : "#326ac0", gold].map((color) => {
    const glow = path(color, 5, 0.1),
      beam = path(color, 1.8),
      extension = path(color, 1.45, 0.78);
    scene.add(glow, beam, extension);
    return { glow, beam, extension };
  });
  const image = arrow(scene, gold, 3.5);
  const object = arrow(scene, objectColor, 3.5);
  const handle = new TrueDot({ radius: 6.5, color: pal.bg, strokeColor: objectColor, strokeRatio: 0.4 });
  scene.add(handle);
  function draw() {
    const { d, di, m } = model;
    const x = -d * scale,
      xi = di * scale,
      yi = height * m;
    // The third principal ray hits the lens at image height. Near F it misses
    // the glass, so use the same refraction law on the outermost visible ray.
    const hits = [height, 0, Math.max(-aperture * 0.96, Math.min(aperture * 0.96, yi))];
    rays.forEach(({ glow, beam, extension }, i) => {
      const y = hits[i];
      const slope = (y - height) / -x - y / (f * scale);
      const points = [p(x, height), p(0, y), p(w, y + w * slope)];
      beam.setPointsAsCorners(points);
      glow.setPointsAsCorners(points);
      extension.visible = di < 0;
      if (di < 0) {
        const end = Math.max(xi, -w);
        segments(extension, dashes(p(0, y), p(end, y + end * slope)));
      }
    });
    image(p(xi, 0), p(xi, yi), Math.abs(xi) <= w && Math.abs(yi) < h);
    object(p(x, 0), p(x, height));
    handle.moveTo(p(x, 0));
  }
  return {
    draw,
    start: (x) => x < 0,
    move(x) {
      slider.value = -x / scale;
      model.draw();
    },
  };
}

export function mount(host, model) {
  const scene = new Scene(host, {
    autoResize: false,
    autoRender: false,
    frustumCulling: false,
    frameHeight: host.clientHeight,
    backgroundColor: readEtudeManimPalette(host).bg,
  });
  const canvas = scene.renderer.getCanvas();
  let plot, frame, pointer, introStart;
  let intro = model.vectors && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  function paint(now) {
    frame = null;
    introStart ??= now;
    const t = intro ? Math.max(0, 1 - (now - introStart) / 680) : 0;
    plot.draw(t * t * (3 - 2 * t));
    scene.render();
    if (t) frame = requestAnimationFrame(paint);
  }
  function update() {
    intro = false;
    frame ??= requestAnimationFrame(paint);
  }
  function reset() {
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!width || !height) return;
    scene.clear();
    host.replaceChildren(canvas);
    const pal = readEtudeManimPalette(host);
    scene.backgroundColor = pal.bg;
    scene.camera.frameHeight = height;
    if (width !== scene.renderer.width || height !== scene.renderer.height) scene.resize(width, height);
    plot = (model.vectors ? plane : bench)(scene, host, model, pal, width / 2, height / 2);
    cancelAnimationFrame(frame);
    paint(performance.now());
  }
  const resize = new ResizeObserver(() => {
    if (host.clientWidth !== scene.renderer.width || host.clientHeight !== scene.renderer.height) reset();
  });
  const unwatch = watchEtudeTheme(reset, host);
  function destroy() {
    cancelAnimationFrame(frame);
    resize.disconnect();
    unwatch();
    canvas.onpointerdown = canvas.onpointermove = canvas.onlostpointercapture = null;
    canvas.removeEventListener("webglcontextrestored", update);
    const renderer = scene.renderer.getThreeRenderer();
    scene.dispose();
    // The engine normally requests restoration on loss. This canvas is retired.
    canvas.addEventListener("webglcontextlost", (e) => e.stopImmediatePropagation(), { capture: true, once: true });
    renderer.forceContextLoss();
  }
  try {
    reset();
    resize.observe(host);
  } catch (error) {
    destroy();
    throw error;
  }

  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) / r.width) * scene.renderer.width - scene.renderer.width / 2,
      scene.renderer.height / 2 - ((e.clientY - r.top) / r.height) * scene.renderer.height,
    ];
  }
  const locked = () => host.parentElement.querySelector(":disabled");
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || pointer != null || locked()) return;
    const xy = point(e);
    if (!plot.start(...xy)) return;
    canvas.setPointerCapture((pointer = e.pointerId));
    plot.move(...xy);
  };
  canvas.onpointermove = (e) => {
    if (pointer === e.pointerId && !locked()) plot.move(...point(e));
  };
  canvas.onlostpointercapture = (e) => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    if (!locked()) plot.end?.();
  };
  canvas.addEventListener("webglcontextrestored", update);
  return { update, destroy };
}
