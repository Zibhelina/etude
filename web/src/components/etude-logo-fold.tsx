"use client";

import * as React from "react";
import { pageScheme, THEME_EVENT } from "@/lib/theme";
import { useReduceMotion } from "@/lib/reduce-motion";

type Mode = "intro" | "loop";
type Theme = "dark" | "light";
export type EtudeFoldState = {
  t: number;
  beat: string;
  phase: "fold" | "hold" | "unfold" | "rest";
  playing: boolean;
  reducedMotion: boolean;
  mode: Mode;
  speed: number;
  theme: Theme;
};
export type EtudeFoldOptions = {
  mode?: Mode;
  size?: number;
  theme?: Theme;
  speed?: number;
  autoplay?: boolean;
  respectReducedMotion?: boolean;
  onFrame?: (state: EtudeFoldState) => void;
};
type Point = [number, number, number];
type Attrs = Record<string, string | number>;

// Engine. Geometry lives in the same 64-unit coordinate space as web/public/logo.svg.
const PI = Math.PI;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function ease(x: number, start: number, end: number) {
  const u = clamp((x - start) / (end - start));
  return u * u * (3 - 2 * u);
}
const pt = (x: number, y: number, z = 0): Point => [x, y, z];
const sub = (a: Point, b: Point) => pt(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const add = (a: Point, b: Point) => pt(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
const mul = (a: Point, s: number) => pt(a[0] * s, a[1] * s, a[2] * s);
const mix = (a: Point, b: Point, t: number) => add(a, mul(sub(b, a), t));
const dot = (a: Point, b: Point) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a: Point, b: Point) => pt(
  a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]
);
const unit = (a: Point) => mul(a, 1 / (Math.hypot(...a) || 1));
const center = pt(32, 32);
const eye = pt(32, 32, 146);
const sun = unit(pt(-.46, -.64, 1));

// Rodrigues rotation. A child hinge can itself move with its parent panel.
function hinge(a: Point, b: Point, angle: number) {
  const axis = unit(sub(b, a));
  const c = Math.cos(angle), s = Math.sin(angle);
  return (p: Point) => {
    const v = sub(p, a);
    return add(a, add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c))));
  };
}
function project(p: Point) {
  return mix(center, p, eye[2] / (eye[2] - p[2]));
}
function normal([a, b, c]: Point[]) {
  return unit(cross(sub(b, a), sub(c, a)));
}
function facing(p: Point[]) {
  return dot(normal(p), sub(eye, p[0])) >= 0;
}
function points(vertices: Point[]) {
  return vertices.map(v => {
    const p = project(v);
    return Math.round(1e4 * p[0]) / 1e4 + "," + Math.round(1e4 * p[1]) / 1e4;
  }).join(" ");
}

const NS = "http://www.w3.org/2000/svg";
let serial = 0;
function attr(el: Element, attrs: Attrs) {
  for (const key in attrs) el.setAttribute(key, String(attrs[key]));
}
function element<K extends keyof SVGElementTagNameMap>(parent: SVGElement, tag: K, attrs: Attrs = {}) {
  const el = document.createElementNS(NS, tag);
  attr(el, attrs);
  parent.appendChild(el);
  return el;
}

function makeScene(svg: SVGSVGElement) {
  const prefix = "etude-" + Math.random().toString(36).slice(2, 9) + "-" + ++serial + "-";
  const ink = (name: string) => "url(#" + prefix + name + ")";
  const defs = element(svg, "defs");
  function ramp(name: string, coords: number[], stops: [number, string, number?][], fixed = false) {
    const [x1, y1, x2, y2] = coords;
    const g = element(defs, "linearGradient", { id: prefix + name, x1, y1, x2, y2 });
    if (fixed) attr(g, { gradientUnits: "userSpaceOnUse" });
    for (const [offset, color, opacity] of stops) {
      const stop = element(g, "stop", { offset: offset + "%", "stop-color": color });
      if (opacity !== undefined) attr(stop, { "stop-opacity": opacity });
    }
    return g;
  }
  ramp("jade", [.2,1,.85,.05], [[0,"#3D836E"],[55,"#539E88"],[100,"#6BB9A1"]]);
  ramp("chest", [0,.5,1,.5], [[0,"#4A937D"],[100,"#3A7A67"]]);
  ramp("blue", [.1,.85,.95,.1], [[0,"#669BA4"],[55,"#79ADB5"],[100,"#94C9D2"]]);
  ramp("ivory", [.15,0,.85,1], [[0,"#EFE6D7"],[100,"#D9CCBA"]]);
  ramp("tail", [.1,.8,.9,.1], [[0,"#CBBCA7"],[45,"#E1D6C5"],[100,"#EFE6D7"]]);

  // Both halves of the sheet share a light field, even across an open crease.
  ramp("paper", [12,10,53,53], [[0,"#FFF9EF"],[48,"#EFE6D7"],[100,"#D6C6AF"]], true);
  ramp("reverse", [15,51,45,13], [[0,"#326F60"],[50,"#56A68F"],[100,"#84C9BA"]], true);
  ramp("silk", [18,15,47,50], [[0,"#FFFAEF"],[43,"#EFE6D7"],[100,"#CEBDA5"]], true);

  // A contact gradient is drawn on its receiving face. No blurs or SVG filters.
  function shadow(group: SVGGElement, name: string) {
    const g = ramp(name, [0,0,1,1], [[0,"#122B2A"],[28,"#172D29",.42],[100,"#192E2A",0]], true);
    const shade = element(group, "polygon", { fill: ink(name) });
    return (face: Point[], a: Point, b: Point, width: number, opacity: number) => {
      if (opacity < .001) { shade.setAttribute("display", "none"); return; }
      const [x1,y1] = project(a), [x,y] = project(b);
      const f = width / (Math.hypot(x - x1, y - y1) || 1);
      attr(g, { x1, y1, x2: x1 - (y - y1)*f, y2: y1 + (x - x1)*f });
      attr(shade, { display: "inline", points: points(face), opacity });
    };
  }
  function line(group: SVGGElement, color: string, width: number) {
    const el = element(group, "polyline", { stroke: color, "stroke-width": width, "stroke-linecap": "round" });
    return (a: Point, b: Point, opacity: number) => {
      attr(el, { points: points([a,b]), opacity: clamp(opacity) });
    };
  }
  function panel(group: SVGGElement, fill: string, stroke = 0) {
    const face = element(group, "polygon", { fill });
    if (stroke) attr(face, { stroke: "#8B7D6A", "stroke-width": .65, "stroke-linejoin": "round" });
    const light = element(group, "polygon");
    return (p: Point[], amount: number, pigment = fill, rim = stroke) => {
      const coords = points(p);
      attr(face, { points: coords, fill: pigment });
      if (stroke) attr(face, { "stroke-opacity": rim });
      if (amount === 0) { light.setAttribute("display", "none"); return; }
      const n = normal(p);
      const diffuse = Math.max(0, dot(n, sun) * (dot(n, sub(eye, p[0])) < 0 ? -1 : 1));
      const delta = (diffuse - sun[2]) * amount;
      attr(light, {
        display: "inline", points: coords, fill: delta > 0 ? "#FFF9EB" : "#0D2529",
        opacity: clamp(Math.abs(delta) * (delta > 0 ? .86 : .64))
      });
    };
  }

  const sheet = element(svg, "g");
  const fixed = panel(sheet, ink("paper"), .24);
  const valley = shadow(sheet, "valley");
  const moving = panel(sheet, ink("paper"), .24);
  const ridge = line(sheet, "#FFFBED", .28);
  const paperCut = line(sheet, "#B6A68F", .41);
  const foldCatch = line(sheet, "#FFFDFA", .29);
  const lip = line(sheet, "#FFFBEF", .22);

  function diagonal(t: number, light: boolean) {
    const fold = ease(t,.012,.185);
    const turn = hinge(center, pt(32,32,1), (ease(t,.016,.19)-1) * PI/4);
    const lift = hinge(center, pt(33,32), -.115 * Math.sin(PI * fold));
    const orient = (p: Point) => add(turn(lift(p)), pt(0,12 * ease(t,.064,.185)));
    const l = pt(5,32), r = pt(59,32);
    const a = orient(l), b = orient(r), top = orient(pt(32,5));
    const tip = orient(hinge(l,r,PI*fold)(pt(32,59)));
    const flap = [a,b,tip];
    const whole = [a,top,b,tip];
    const border = light ? .53 : .23;
    const crease = Math.sin(PI * fold);
    // Before the diagonal lifts, one unbroken backing prevents an AA hairline.
    fixed(facing(flap) ? whole : [a,top,b], 1, ink("paper"), border*(1-fold));
    valley([a,top,b], b,a, 1.1 + crease*6, .39 * crease);
    moving(flap, 1, ink(facing(flap) ? "paper" : "reverse"), border * ease(fold,0,.2) * (1-fold));
    paperCut(b,tip,(1-fold)*.66);
    foldCatch(a,top,.8*(1-fold));
    ridge(a,b,.68 * crease);
    lip(a,tip,.6 * crease);
  }

  const kite = element(svg, "g");
  const left = panel(kite, ink("reverse"));
  const diamond = panel(kite, ink("reverse"));
  const seamL = line(kite, ink("reverse"),.42);
  const seam = shadow(kite, "spine");
  const right = panel(kite, ink("reverse"), .2);
  const seamR = line(kite,ink("reverse"),.42);
  const spine = line(kite, "#FFFAEE", .32);
  const ridgeL = line(kite, "#CDF2DF", .29);
  const ridgeR = line(kite, "#FFF9F1", .26);

  function corners(t: number, light: boolean) {
    const l = ease(t,.19,.353), r = ease(t,.216,.38);
    const zoom = ease(t,.224,.38);
    const d = 13.5 + 6.5*zoom;
    const mid = pt(32,30.5 + 1.5*zoom);
    const q = add(mid,pt(0,-d)), c = add(mid,pt(0,d));
    const a = add(mid,pt(-d,0)), b = add(mid,pt(d,0));
    const p = hinge(c,a,PI*l)(add(c,pt(-2*d,0)));
    const u = hinge(c,b,PI*r)(add(c,pt(2*d,0)));
    const outer = [c,b,u];
    const under = facing(outer);
    left([a,c,p],1);
    diamond([a,q,b,c],0);
    seamL(mix(a,c,.02),mix(a,c,.98),1-ease(l,0,.22));
    seamR(mix(b,c,.02),mix(b,c,.98),1-ease(r,0,.22));
    seam([a,q,b,c],c,q,-4,.27*ease(r,.72,1));
    right(outer,1,ink(under ? "reverse" : "silk"),under ? 0 : (light ? .46 : .25) * (1 - ease(r,.9,1)));
    spine(c,u, .65 * ease(r,.43,.8));
    ridgeL(a,c,.69*Math.sin(PI*l));
    ridgeR(b,c,.6*Math.sin(PI*r));
  }

  const bird = element(svg, "g");
  // Folded corners tuck behind the body. Visible layers follow the paint
  // order of the master, with crease lighting between successive sheets.
  const lock = element(bird, "g");
  const tuckGroup = element(lock, "g");
  const pleatGroup = element(lock, "g");
  const tuck = panel(tuckGroup, ink("reverse"));
  const pleat = panel(pleatGroup, ink("silk"), .24);
  const rim = line(pleatGroup, "#FFFAED", .32);
  const far = panel(bird, ink("jade"));
  const wingShadow = shadow(bird, "wing-shadow");
  const tailGroup = element(bird, "g");
  const train = panel(tailGroup, ink("tail"), .32);
  const tailShadow = shadow(bird, "tail-shadow");
  const wingGroup = element(bird, "g");
  const near = panel(wingGroup, ink("blue"));
  const bodyShadow = shadow(bird, "body-shadow");
  const joint = panel(bird, "#2E6454");
  const breast = panel(bird, ink("chest"));
  const breastShadow = shadow(bird, "chest-shadow");
  const collar = element(bird, "g");
  const throat = panel(collar, ink("ivory"), .34);
  const beakGroup = element(collar, "g");
  const bill = panel(beakGroup, "#EBE1D1", .38);
  const belly = panel(bird, ink("ivory"), .32);
  const crease = line(bird, "#A69682", .45);
  const glint = line(bird, "#B8E0E7", .42);
  const root = line(bird, "#2F5961", .42);
  const edge = line(bird, "#FFFDF3", .32);
  const uncreased = element(bird, "g");
  const jadeVeil = element(uncreased,"polygon",{fill:ink("reverse")});
  const paperVeil = element(uncreased,"polygon",{fill:ink("silk")});
  const spineShade = shadow(uncreased,"spine-finish");
  const centerLine = line(uncreased,"#FFFAEE",.32);
  const farEdge = line(bird, "#D6F9E6", .26);

  function crane(t: number, light: boolean) {
    const squash = ease(t,.38,.555);
    const wings = ease(t,.525,.79);
    const head = ease(t,.72,.904);
    const press = ease(t,.885,.955);
    const settle = ease(t,.95,1);
    const fx = 1 - ease(t,.84,.99);
    const border = (light ? .46 : .25);
    const down = ease(t,.385,.505);
    const roll = ease(t,.392,.515);

    // The squash changes the exposed length of the creases. F and A are
    // shared by the closing left corner and the reverse-folded neck.
    const A = mix(pt(21,23),pt(23.36,37.70),squash);
    const B = mix(center,pt(25.80,39.33),squash);
    const C = mix(pt(32,52),pt(18.38,53.26),squash);
    const D = mix(pt(52,32),pt(41.73,53.26),squash);
    const F = mix(pt(21,41),pt(16.30,44.21),squash);
    const E = mix(mix(B,D,.85),pt(39.46,50.91),squash);

    // Frame the compact body slightly higher, with a small recoil as the
    // two wings open. All layers see the same lens and camera.
    const turn = squash * (-.17 + .198*wings - .038*head + .014*press - .004*settle);
    const spin = hinge(center,pt(32,32,1),turn);
    const drift = pt(0,squash * (-3.1 + 2.5*wings + .8*head - .27*press + .07*settle));
    const focus = squash*(1-wings);
    const pose = (p: Point) => add(mix(center,spin(p),1+.124*focus),add(drift,pt(1.7*focus,-.42*focus)));
    const [a,b,c,d,e,f] = [A,B,C,D,E,F].map(pose);
    const body = [c,b,d];

    const open = ease(t,.491,.708);
    const spring = Math.sin(PI * ease(t,.691,.795));
    const backHinge = hinge(A,B,1.115*(1-open) - .09*spring);
    const peak = pose(mix(pt(32,12),backHinge(pt(38.20,10.74)),squash));
    const elbow = pose(mix(pt(32,25),backHinge(pt(39.64,33)),squash));
    const back = [a,peak,elbow,b];
    const separate = ease(t,.38,.45);

    lock.style.display = roll < 1 ? "" : "none";
    uncreased.style.display = separate < 1 ? "" : "none";
    if (roll < 1) {
      const side = hinge(F,A,PI*roll)(add(mix(F,A,.5),pt(-9,0)));
      const axis = unit(sub(D,B));
      const flap = hinge(B,D,PI*down)(add(B,pt(20*axis[1],-20*axis[0])));
      const u = pose(flap);
      tuckGroup.style.display = facing([f,a,pose(side)]) ? "none" : "";
      pleatGroup.style.display = facing([b,u,d]) ? "" : "none";
      tuck([f,a,pose(side)],1);
      pleat([b,u,d],1,ink("silk"),border * (1-down)*separate);
      rim(b,u,.65 * (1-down));
      // Keep the incident light continuous across the newly scored planes.
      if (separate < 1) {
        const half = [f,pose(side),a,peak,elbow,b,c];
        attr(uncreased,{opacity:1-separate});
        attr(jadeVeil,{points:points(half)});
        attr(paperVeil,{points:points([b,u,d,c])});
        spineShade(half,c,b,-4,.27);
        centerLine(c,u,.65);
      }
    }

    far(back,fx,ink("jade"));

    // These three flaps are folded into the packet. Until the sight line
    // clears each hinge the corresponding surface is occluded by the body.
    const sweep = ease(t,.51,.77);
    const blueHinge = hinge(B,E,1.69*(1-sweep) - .083*Math.sin(PI*ease(t,.75,.841)));
    const tip = pose(blueHinge(pt(60,23.41)));
    const wing = [b,tip,e];
    const shown = facing(wing) && t >= .51;
    const tailOpen = ease(t,.554,.744);
    const tailHinge = hinge(E,D,1.79*(1-tailOpen) - .078*Math.sin(PI*ease(t,.73,.806)));
    const tail = [e,pose(tailHinge(pt(42.90,43.85))),pose(tailHinge(pt(55.48,36.07))),d];
    const tailVisible = t >= .554 && facing([e,tail[2],d]);
    wingGroup.style.display = shown ? "" : "none";
    tailGroup.style.display = tailVisible ? "" : "none";
    const spread = shown ? ease(sweep,0,.22) : 0;
    wingShadow(back,b,tip,-4.7,.4 * spread * fx);
    train(tail,fx,ink("tail"),.32*ease(tailOpen,0,.2));
    tailShadow(tail,tip,e,-4.2,tailVisible ? .45*fx : 0);
    near(wing,fx);
    bodyShadow(wing,b,d,-3.6,.34 * spread * fx);
    joint([a,b,pose(mix(A,pt(23.9,42.77),squash))],0);
    const chest = [f,a,b,c];
    breast(chest,fx,ink("chest"));
    breastShadow(chest,c,b,-4.3,fx*(.27+.14*Math.sin(squash*PI)));

    // An inside reverse fold lifts the neck. The beak is folded in neck
    // coordinates first, so the crimp never breaks the common head seam.
    const lift = ease(t,.661,.885);
    const tilt = 1.93*(1-lift) - .108*Math.sin(PI*ease(t,.868,.964));
    const neck = hinge(F,A,tilt);
    const crimp = ease(t,.815,.945);
    const brow = pt(12.41,23.13), chin = pt(13.05,27.75);
    const beak = hinge(brow,chin,-1.95*(1-crimp) + .12*Math.sin(PI*ease(t,.934,.992)));
    const [h,i,j,k] = [brow,pt(16.85,25.03),chin,beak(pt(4,30.55))].map(neck).map(pose);
    const neckFace = [h,i,a,f,j];
    const headVisible = t >= .661 && facing([h,a,f]);
    const beakFace = [k,h,j];
    collar.style.display = headVisible ? "" : "none";
    const bite = ease(lift,.1,.28);
    throat(neckFace,fx,ink("ivory"),.34*bite);
    const reveal = crimp > 0 && facing(beakFace);
    beakGroup.style.display = reveal ? "" : "none";
    bill(beakFace,fx,"#EBE1D1",.38*ease(crimp,.12,.37));
    belly(body,fx,ink("ivory"),separate*(border+(.32-border)*separate));
    crease(h,j,headVisible ? .8*bite : 0);
    glint(b,tip,.75*spread);
    root(b,e,.32*spread);
    edge(c,b,fx*(.65+.16*separate));
    farEdge(a,peak,fx*.67*separate);
  }

  return (t: number, theme: Theme) => {
    const light = theme === "light";
    sheet.style.display = t < .19 ? "" : "none";
    kite.style.display = t >= .19 && t < .38 ? "" : "none";
    bird.style.display = t >= .38 ? "" : "none";
    if (t < .19) diagonal(t,light);
    else if (t < .38) corners(t,light);
    else crane(t,light);
  };
}

const INTRO = 2650, HOLD = 650, RETURN = 2100, REST = 160;
const CYCLE = INTRO + HOLD + RETURN + REST;
function beatAt(t: number) {
  return t < .19 ? "Diagonal crease" : t < .38 ? "Diamond base" :
    t < .535 ? "Chest lock" : t < .725 ? "Wings unfurl" :
    t < .945 ? "Neck & beak" : "Settle";
}

/** seek() pauses at normalized fold progress. play() resumes from that pose. */
export function createEtudeLogoFold(container: Element, options: EtudeFoldOptions = {}) {
  const svg = document.createElementNS(NS, "svg");
  const size = options.size ?? 160;
  attr(svg, { viewBox: "0 0 64 64", width: size, height: size, fill: "none", "aria-hidden": "true" });
  svg.style.display = "block";
  const draw = makeScene(svg);
  container.appendChild(svg);

  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const respect = options.respectReducedMotion !== false;
  let reduced = respect && media.matches;
  let mode: Mode = options.mode === "intro" ? "intro" : "loop";
  let theme: Theme = options.theme === "light" ? "light" : "dark";
  const initialSpeed = options.speed ?? 1;
  let speed = Number.isFinite(initialSpeed) && initialSpeed > 0 ? initialSpeed : 1;
  let elapsed = reduced ? INTRO : 0;
  let playing = false, requested = false, disposed = false, id = 0, last = 0;
  let lastT = -1, lastTheme: Theme | undefined;

  function getState(): EtudeFoldState {
    const phase = elapsed < INTRO ? "fold" : mode === "intro" || elapsed < INTRO + HOLD ?
      "hold" : elapsed < CYCLE - REST ? "unfold" : "rest";
    const t = phase === "fold" ? elapsed/INTRO : phase === "hold" ? 1 :
      phase === "rest" ? 0 : 1 - (elapsed - INTRO - HOLD)/RETURN;
    return { t, phase, playing, mode, theme, speed, beat: beatAt(t), reducedMotion: reduced };
  }
  function render() {
    if (disposed) return;
    const state = getState();
    if (state.t !== lastT || theme !== lastTheme) {
      draw(state.t,theme);
      lastT = state.t;
      lastTheme = theme;
    }
    options.onFrame?.(state);
  }
  function tick(now: number) {
    if (!playing || disposed) return;
    elapsed += Math.max(0,now - last)*speed;
    last = now;
    if (mode === "intro" && elapsed >= INTRO) {
      elapsed = INTRO;
      playing = requested = false;
    } else {
      elapsed %= CYCLE;
      id = requestAnimationFrame(tick);
    }
    render();
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(id);
  }
  function play() {
    if (disposed || playing) return;
    requested = true;
    if (reduced) { elapsed = INTRO; render(); return; }
    if (mode === "intro" && elapsed >= INTRO) elapsed = 0;
    playing = true;
    last = performance.now();
    id = requestAnimationFrame(tick);
    render();
  }
  function pause() { requested = false; stop(); render(); }
  function replay() { stop(); elapsed = 0; play(); }
  function seek(t: number) {
    if (!Number.isFinite(t)) return;
    requested = false;
    stop();
    elapsed = clamp(t) * INTRO;
    render();
  }
  function setMode(value: Mode) {
    if (value !== mode && (value === "loop" || value === "intro")) {
      elapsed = INTRO * getState().t;
      mode = value;
      if (mode === "intro" && elapsed === INTRO) {
        requested = false;
        stop();
      }
      render();
    }
  }
  function setSpeed(value: number) {
    if (!Number.isFinite(value) || value <= 0 || value === speed) return;
    speed = value;
    render();
  }
  function setTheme(value: Theme) {
    if ((value !== "dark" && value !== "light") || theme === value) return;
    theme = value;
    render();
  }
  function motionChanged() {
    reduced = media.matches;
    if (reduced) {
      stop();
      elapsed = INTRO;
      render();
    }
    else if (requested) replay();
    else render();
  }
  function destroy() {
    disposed = true;
    stop();
    media.removeEventListener("change",motionChanged);
    svg.remove();
  }
  if (respect) media.addEventListener("change",motionChanged);
  if (options.autoplay === false) render();
  else play();
  return { play, pause, replay, seek, setMode, setSpeed, setTheme, getState, destroy, svg };
}

// React adapter
export type EtudeLogoFoldProps = Omit<EtudeFoldOptions, "theme"> & {
  theme?: Theme | "auto";
  className?: string;
  label?: string;
  /** Supply normalized progress for scroll or loading driven animation. */
  progress?: number;
};

function readDomTheme(): Theme {
  if (typeof document === "undefined") return "dark";
  return pageScheme() === "light" ? "light" : "dark";
}

function useResolvedTheme(theme: Theme | "auto"): Theme {
  const [domTheme, setDomTheme] = React.useState<Theme>(() => (theme === "auto" ? readDomTheme() : theme));
  React.useEffect(() => {
    if (theme !== "auto") {
      setDomTheme(theme);
      return;
    }
    const sync = () => setDomTheme(readDomTheme());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      mo.disconnect();
    };
  }, [theme]);
  return theme === "auto" ? domTheme : theme;
}

export function EtudeLogoFold({
  size = 160, mode = "loop", theme = "auto", autoplay = true, speed = 1,
  respectReducedMotion = true, onFrame, progress, className, label,
}: EtudeLogoFoldProps) {
  const resolvedTheme = useResolvedTheme(theme);
  const reducePref = useReduceMotion();
  const forceReduced = respectReducedMotion && reducePref === "on";
  const effectiveRespect = respectReducedMotion && reducePref !== "off";
  const effectiveProgress = progress ?? (forceReduced ? 1 : undefined);
  const host = React.useRef<HTMLSpanElement>(null);
  const current = React.useRef({ onFrame, speed, theme: resolvedTheme });
  const player = React.useRef<ReturnType<typeof createEtudeLogoFold> | null>(null);
  React.useEffect(() => {
    current.current = { onFrame, speed, theme: resolvedTheme };
  }, [onFrame, speed, resolvedTheme]);
  React.useEffect(() => {
    const fold = createEtudeLogoFold(host.current!, {
      size, mode, respectReducedMotion: effectiveRespect, autoplay: false,
      speed: current.current.speed, theme: current.current.theme,
      onFrame: frame => {
        // Wait for the initial play/pause/seek effect before notifying a parent.
        if (player.current) current.current.onFrame?.(frame);
      },
    });
    player.current = fold;
    return () => { fold.destroy(); player.current = null; };
  }, [size, mode, effectiveRespect]);
  React.useEffect(() => {
    const fold = player.current!;
    fold.setTheme(resolvedTheme);
    fold.setSpeed(speed);
  }, [resolvedTheme, speed]);
  React.useEffect(() => {
    const fold = player.current!;
    if (effectiveProgress != null) fold.seek(effectiveProgress);
    else if (autoplay) fold.play();
    else fold.pause();
  }, [size, mode, effectiveRespect, autoplay, effectiveProgress]);
  return <span ref={host} className={className} role={label ? "img" : undefined}
    aria-label={label} aria-hidden={label ? undefined : true}
    style={{display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size, flex: "none", verticalAlign: "middle"}} />;
}

export function EtudeLoadingScreen({
  size = 96,
  speed = 1.05,
  label,
  className = "",
}: {
  size?: number;
  speed?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex w-full flex-col items-center justify-center gap-3.5 text-center text-muted-foreground ${className}`.trim()}
    >
      <EtudeLogoFold mode="loop" size={size} speed={speed} />
      {label ? <span className="text-[13.5px] font-medium tracking-[-0.01em]">{label}</span> : null}
    </div>
  );
}
