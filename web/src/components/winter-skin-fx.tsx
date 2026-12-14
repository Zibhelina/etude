import { useCallback, type CSSProperties } from "react";
import { getAnimatedSkinFx, type AnimatedSkinFxKind, type AnimatedSkinFxSpec, type MythicSkinFxKind, type WinterSkinFxKind } from "@/lib/deck-skins";
import "./winter-skin-fx.css";

export function useSkinFoilTilt(enabled: boolean) {
  return useCallback((card: HTMLElement | null) => {
    if (!card || !enabled) return;
    const { style } = card;
    const reduced = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let frame = 0;
    let x = 0, y = 0;

    const update = () => {
      frame = 0;
      const box = card.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const u = Math.max(0, Math.min(1, (x - box.left) / box.width));
      const v = Math.max(0, Math.min(1, (y - box.top) / box.height));
      style.setProperty("--foil-x", `${u * 100}%`);
      style.setProperty("--foil-y", `${v * 100}%`);
      style.setProperty("--tilt-x", `${(0.5 - v) * 12}deg`);
      style.setProperty("--tilt-y", `${(u - 0.5) * 16}deg`);
      style.setProperty("--foil-on", "1");
    };

    function move(event: PointerEvent) {
      if (event.pointerType === "touch" || reduced?.matches || document.documentElement.dataset.reduceMotion === "on") return;
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = requestAnimationFrame(update);
    }

    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const key of ["--tilt-x", "--tilt-y", "--foil-x", "--foil-y", "--foil-on"]) style.removeProperty(key);
    }

    card.addEventListener("pointermove", move);
    card.addEventListener("pointerleave", reset);
    card.addEventListener("pointercancel", reset);
    reduced?.addEventListener("change", reset);
    window.addEventListener("etude:reduce-motion", reset);
    return () => {
      reset();
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerleave", reset);
      card.removeEventListener("pointercancel", reset);
      reduced?.removeEventListener("change", reset);
      window.removeEventListener("etude:reduce-motion", reset);
    };
  }, [enabled]);
}

// Ring instruments sit centered on the catalogue focus; fold/fracture paths trace the 420 × 560 art.
const glints: Record<WinterSkinFxKind, [number, number][]> = {
  "frost-etch": [[50, 27], [74, 58], [26, 37], [50, 68], [74, 37], [26, 58]],
  crystal: [[10, 43.5], [31, 32], [40, 63], [76, 19.5], [50, 43], [90.5, 43], [59, 63], [19.5, 38.5]],
  scarlet: [[50, 19], [28, 28], [79, 46], [50, 74], [21, 46], [70, 67], [50, 51], [65, 20]],
  crimson: [[50, 15], [63, 47.5], [32, 61], [50, 79], [37, 47.5], [70, 37], [50, 35.5], [50, 59.5]],
  cryo: [[50, 29], [72.5, 57], [27.5, 38.5], [50, 66], [72.5, 38.5], [27.5, 57]],
  chrome: [[50, 11], [93.5, 65.5], [26, 47.5], [6.5, 30], [50, 84.5], [74, 47.5], [93.5, 30], [6.5, 65.5]],
  frostfire: [[50, 62], [50, 28], [92, 93], [50, 92], [24, 14], [8, 93], [50, 47], [76, 18]],
  icecrown: [[50, 32], [50, 5], [64, 54], [74, 45], [50, 87], [36, 54], [50, 65], [26, 45]],
};

// Mythic paths and glints use the original 420 × 560 artwork coordinates.
const art = "0 0 420 560";
const mythicGlints: Record<MythicSkinFxKind, [number, number][]> = {
  singularity: [[49, 46], [337, 408], [362, 283], [82, 153], [49, 516], [371, 44]],
  cyber: [[210, 173], [36, 37], [316, 208], [210, 388], [384, 522], [104, 208]],
  eclipse: [[210, 99], [331, 159], [382, 280], [331, 401], [210, 461], [89, 401], [38, 280], [89, 159]],
  void: [[210, 193], [111, 280], [303, 200], [210, 367], [309, 280], [117, 360]],
  reactor: [[210, 232], [252, 305], [168, 305], [210, 328], [168, 255], [252, 255]],
  jade: [[183, 125], [387, 280], [210, 526], [236, 435], [33, 280], [210, 34]],
  synth: [[32, 31], [387, 527], [302, 183], [76, 278], [387, 31], [32, 527], [118, 183], [344, 278]],
  astral: [[104, 116], [334, 335], [249, 248], [86, 405], [210, 168], [129, 335], [336, 403], [80, 159]],
};

const star = "M0-10Q1-1 9 0Q1 1 0 10Q-1 1-9 0Q-1-1 0-10";
const dial = "-210 -210 420 420";

function Glints({ fx }: { fx: AnimatedSkinFxSpec }) {
  const mythic = fx.edition === "mythic";
  const points = mythic ? mythicGlints[fx.kind] : glints[fx.kind];
  return points.map(([x, y], i) => (
    <svg key={i} className="ws-glint" viewBox="-10 -10 20 20" style={{
      left: `${mythic ? x / 420 * 100 : x}%`, top: `${mythic ? y / 560 * 100 : y}%`,
      width: `${i % 3 === 0 && fx.kind !== "jade" ? 11 : 7.5}%`,
      color: fx.kind === "frostfire" && y < fx.fxY ? fx.sheen : fx.particles[i % 3],
      animationDelay: `${-i * 0.53 - 0.3}s`,
    }}>
      <path fill="currentColor" d={star} />
      <path fill="white" d="M-4-4 0-1 4-4 1 0 4 4 0 1-4 4-1 0Z" />
    </svg>
  ));
}

// Fine geometric star-sparks orbiting cleanly around the focal emblem (zero dripping drops).
function StarOrbit({ radius, color }: { radius: number; color: string }) {
  return (
    <svg className="ws-focus ws-orbit" viewBox={dial}>
      {Array.from({ length: 10 }, (_, i) => {
        const s = i % 2 === 0 ? 0.46 : 0.28;
        return (
          <g key={i} transform={`rotate(${i * 36 + (i % 3) * 7}) translate(0 -${radius - (i * 11 % 19)}) scale(${s})`}>
            <path fill={color} d={star} />
            <circle r="2.2" fill="white" />
          </g>
        );
      })}
    </svg>
  );
}

// 1. Glacial engraving — counter-rotating watchwork compass + 6 radial freeze-vein tracers
function Compass({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-focus ws-compass" viewBox={dial}>
        <circle r="139" fill="none" stroke="#9edfff" strokeWidth="7" strokeDasharray="0.8 3.2" pathLength="360" />
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} transform={`rotate(${i * 30})`} fill={i % 3 ? "#acdaff" : "white"}
            d={i % 3 ? "M0-146 3.5-140 0-134-3.5-140Z" : "M0-154 5.5-140 0-128-5.5-140Z"} />
        ))}
      </svg>
      <svg className="ws-focus ws-engraving" viewBox={dial} fill="none">
        <circle r="119" stroke="#b7e3ff" strokeWidth="2.5" strokeDasharray="18 3 2 3 1 3" pathLength="360" />
        <circle r="124" stroke="white" strokeWidth="3" strokeDasharray="5 55" pathLength="360" />
      </svg>
      {!thumb && (
        <svg className="ws-focus ws-freeze" viewBox={dial}>
          <path d="M0 0V-115M0 0 100-58M0 0 100 58M0 0V115M0 0-100 58M0 0-100-58" />
        </svg>
      )}
    </>
  );
}

// 2. Diamond Oru — sweeping volumetric starlight rays + origami wing-crease laser tracers + orbiting stars
function Crane({ thumb }: { thumb: boolean }) {
  return (
    <>
      <span className="ws-sky"><span className="ws-focus ws-rays" /></span>
      <StarOrbit radius={156} color="#9be6ff" />
      {!thumb && (
        <svg className="ws-seams" viewBox="0 0 420 560">
          <path d="M81 215 131 181 168 354 211 238 246 351 320 110M168 354 111 299 41 244 143 259" />
          <path d="M168 354 230 277 382 241 307 295 168 354 149 289 41 244M131 181 185 263 211 238 258 267 320 110" />
        </svg>
      )}
    </>
  );
}

// 3. Scarlet prism — twin expanding diamond shockwaves + jagged ruby lightning fractures
function Prism({ thumb }: { thumb: boolean }) {
  return (
    <>
      {[0, 1].map(i => (
        <svg key={i} className="ws-focus ws-wave" viewBox={dial} fill="none">
          <path d="M0-164 92-14 0 143-92-14Z" stroke="#ff002e" strokeWidth="10" opacity=".32" />
          <path d="M0-164 92-14 0 143-92-14Z" stroke="#ff2746" strokeWidth="3.5" />
          <path d="M0-164 92-14 0 143-92-14Z" stroke="#ffddcc" strokeWidth="1.4" />
        </svg>
      ))}
      {!thumb && (
        <svg className="ws-seams ws-arcs" viewBox="0 0 420 560">
          <path d="M210 59V128L204 154 213 149 207 203 212 217 210 281 216 301 207 327 213 323 210 416V470" />
          <path d="M67 220 119 259 145 251 142 260 167 262 210 286 237 266 249 262 247 256 301 259 355 224" />
          <path d="M210 110 178 166 180 175 166 183 119 259 162 329 159 319 177 355 210 416 254 338 249 344 301 259 259 195 261 187 250 181Z" />
        </svg>
      )}
    </>
  );
}

// 4. Crimson crest — rotating 24k gold filigree medallion + orbiting golden stars + ruby cross-flare
function Crest({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-focus ws-filigree" viewBox={dial} fill="none" stroke="#ffdc69" strokeWidth="2.5">
        <circle r="106" strokeDasharray="25 5" pathLength="360" />
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 30})`}>
            <path d="M-27-103Q-8-101 0-120 8-101 27-103M-19-105C-29-116-8-117-14-107M19-105C29-116 8-117 14-107" />
            <path fill="#fffbd6" d="M0-114 3.5-105 0-98-3.5-105Z" />
          </g>
        ))}
      </svg>
      {!thumb && <>
        <StarOrbit radius={132} color="#ffda69" />
        <span className="ws-focus ws-flare" />
      </>}
    </>
  );
}

// 5. Cryo core — counter-rotating sci-fi tactical HUD rings + 4.2s radar scanner + containment pulse
function Hud({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-focus ws-segments" viewBox={dial} fill="none" stroke="#47f9ff">
        <circle r="157" pathLength="360" strokeWidth="6" strokeDasharray="32 6 4 4 4 40" />
        <circle r="166" pathLength="360" strokeWidth="2" strokeDasharray="13 4 42 31" />
        <path fill="white" stroke="none" d="M-8-168H8L0-154ZM8 168H-8L0 154Z" />
      </svg>
      <svg className="ws-focus ws-lock" viewBox={dial} fill="none">
        <circle r="130" stroke="#75edff" strokeWidth="8" pathLength="360" strokeDasharray="1 3 1 3 1 3 1 17" />
        <circle r="122" stroke="white" strokeWidth="3" pathLength="360" strokeDasharray="15 75" />
      </svg>
      <span className="ws-focus ws-radar" />
      {!thumb && <span className="ws-focus ws-containment" />}
    </>
  );
}

// 6. Liquid chrome — luminance-masked flowing holographic rainbow mercury + expanding metal ripples
function Mercury({ thumb }: { thumb: boolean }) {
  return (
    <>
      <span className="ws-metal">
        <span className="ws-focus ws-spectrum" />
        <span className="ws-focus ws-ripple" />
        {!thumb && <span className="ws-focus ws-ripple" />}
      </span>
      {!thumb && <StarOrbit radius={186} color="#b7d8ff" />}
    </>
  );
}

// 7. Frostfire — luminance-masked glacial ice current (top) vs molten magma surge (bottom) strictly inside the art
function Frostfire({ thumb }: { thumb: boolean }) {
  return (
    <span className="ws-ff-art">
      <span className="ws-ff-ice" />
      <span className="ws-ff-fire" />
      {!thumb && <span className="ws-focus ws-ff-clash" />}
    </span>
  );
}

// 8. Glacier throne — luminance-masked sub-zero energy ripples flowing strictly through the painted crystal & runes
function Throne({ thumb }: { thumb: boolean }) {
  return (
    <span className="ws-throne-art">
      <span className="ws-focus ws-throne-flow" />
      <span className="ws-focus ws-throne-pulse" />
      {!thumb && <span className="ws-focus ws-throne-pulse" />}
    </span>
  );
}

function Singularity({ thumb }: { thumb: boolean }) {
  return (
    <>
      <span className="ws-focus ws-accretion" />
      <span className="ws-focus ws-photon" />
      {!thumb && <>
        <svg className="ws-focus ws-orrery" viewBox={dial} fill="none">
          <circle r="165" stroke="#ffe3ac" strokeWidth="1.6" pathLength="360" strokeDasharray="36 42 2 10" />
          <circle r="155" stroke="#c9ab83" strokeWidth="9" pathLength="360" strokeDasharray=".6 3.4" />
        </svg>
        <svg className="ws-focus ws-counter" viewBox={dial} fill="none">
          <circle r="181" stroke="#a4abb9" strokeWidth="1.5" pathLength="360" strokeDasharray="14 6 48 52" />
          <circle r="149" stroke="#ffdaa3" strokeWidth="3" pathLength="360" strokeDasharray="7 83" />
        </svg>
        <svg className="ws-art ws-disk" viewBox={art}>
          <path d="M58 282C91 307 329 307 362 282M74 280Q209 311 346 280" />
          <path d="M357 282C263 263 316 199 210 199S157 263 63 282" />
        </svg>
      </>}
    </>
  );
}

function Ronin({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-art ws-circuits" viewBox={art}>
        <path d="M210 19V51L200 61V80M210 541V509L220 499V480M210 99V149M210 461V411M201 198V217M219 362V343" />
        <path d="M215 216 208 223V265M205 344 212 337V295M215 79 205 89M205 481 215 471" />
        {!thumb && [0, 180].map(angle => (
          <g key={angle} transform={`rotate(${angle} 210 280)`}>
            <path d="M53 54 92 94V158L127 193M367 54 328 94V158L293 193M94 200 117 241 138 258M326 200 303 241 282 258" />
            <path d="M41 101 70 130V206L93 229M379 101 350 130V206L327 229M178 19V91L162 107V124M242 19V91L258 107V124" />
          </g>
        ))}
      </svg>
      <span className="ws-focus ws-crest" />
      {!thumb && <span className="ws-holo" />}
    </>
  );
}

function Eclipse({ thumb }: { thumb: boolean }) {
  return (
    <>
      <span className="ws-focus ws-corona" />
      <svg className="ws-focus ws-prominence" viewBox={dial}>
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} transform={`rotate(${45 * i}) scale(1 ${1 + (i % 3) * .09})`}
            d="M-32-68Q-8-81 4-106Q-1-85 24-73Q1-80-32-68Z" fill={i % 2 ? "#ff8819" : "#ffcf56"} />
        ))}
      </svg>
      {!thumb && <>
        <svg className="ws-focus ws-orrery" viewBox={dial} fill="none" stroke="#ffce77">
          <circle r="144" strokeWidth="3" pathLength="360" strokeDasharray="24 4 2 15" />
          <circle r="150" strokeWidth="8" pathLength="360" strokeDasharray="1 2 1 2 1 38" />
        </svg>
        <svg className="ws-focus ws-counter" viewBox={dial} fill="none" stroke="#ffe5ab" strokeWidth="2">
          <circle r="107" pathLength="360" strokeDasharray="22 8" />
          {Array.from({ length: 8 }, (_, i) => (
            <path key={i} transform={`rotate(${i * 45})`} d="M-27-104 0-116 27-104M-5-108 0-122 5-108 0-101Z" />
          ))}
        </svg>
      </>}
    </>
  );
}

function Nexus({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-art ws-rift" viewBox={art}>
        <path d="M110 280 137 280 151 271 163 277 180 258 191 271 200 285 211 279 225 264 226 259 234 262 237 256 251 251 251 243 255 234 254 224 239 216 225 212" />
        <path d="M159 346 163 334 162 326 175 307 190 296 206 292 217 285 225 277 240 276 251 281 267 268 277 265 278 273 290 280 311 280" />
        {!thumb && <path d="M149 217 163 226 171 220 180 232 169 249 165 269 163 277M137 280 143 289 153 298 169 299 175 307 196 311 195 324M211 284 225 299 222 309 238 309 252 318 252 327 259 330 255 339" />}
      </svg>
      {!thumb && <>
        <svg className="ws-focus ws-sigil" viewBox={dial} fill="none" stroke="#dd91ff" strokeWidth="2.5">
          <circle r="98" pathLength="360" strokeDasharray="21 9" />
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} transform={`rotate(${i * 30})`} d="M-9-99 0-112 9-99M-4-96 0-104 4-96 0-91Z" />
          ))}
        </svg>
        <svg className="ws-focus ws-counter" viewBox={dial} fill="none">
          <circle r="118" pathLength="360" stroke="#b059ff" strokeWidth="4" strokeDasharray="26 8 3 2 3 3" />
          <circle r="124" pathLength="360" stroke="#ffdcff" strokeWidth="1.5" strokeDasharray="12 78" />
        </svg>
        <span className="ws-focus ws-shock" />
      </>}
    </>
  );
}

function Reactor({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-focus ws-turbine" viewBox={dial} fill="none">
        <circle r="79" stroke="#ff7914" strokeWidth="12" pathLength="360" strokeDasharray="13 7" />
        <circle r="79" stroke="#fff498" strokeWidth="6" pathLength="360" strokeDasharray="3 17" />
        <circle r="91" stroke="#ffcf63" strokeWidth="3" pathLength="360" strokeDasharray="18 72" />
      </svg>
      {!thumb && <>
        <svg className="ws-focus ws-telemetry" viewBox={dial} fill="none">
          <circle r="111" stroke="#ffb347" strokeWidth="5" pathLength="360" strokeDasharray="29 6 2 3 2 18" />
          <circle r="101" stroke="#fff4c9" strokeWidth="8" pathLength="360" strokeDasharray="1 4 1 4 1 19" />
        </svg>
        <svg className="ws-art ws-conduits" viewBox={art}>
          {["scale(1)", "translate(420 0) scale(-1 1)", "translate(0 560) scale(1 -1)", "rotate(180 210 280)"].map(transform => (
            <path key={transform} transform={transform}
              d="M144 165 133 144V123L100 88V47L87 33M93 212 55 188V169L34 148" />
          ))}
        </svg>
        <span className="ws-focus ws-fusion" />
      </>}
    </>
  );
}

function Jade({ thumb }: { thumb: boolean }) {
  return (
    <>
      <svg className="ws-focus ws-spirit" viewBox={dial}>
        {[0, 120, 240].map(angle => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path fill="#38ffb2" d="M-55 22C-70-38-8-72 25-32C-4-54-55-31-55 22Z" />
            <path fill="#eafff6" d="M-45-19C-9-76 44-12 8 6C38-22-12-58-45-19Z" />
          </g>
        ))}
      </svg>
      <span className="ws-focus ws-jewel" />
      {!thumb && (
        <svg className="ws-focus ws-counter" viewBox={dial} fill="none" stroke="#ffe08d" strokeWidth="1.8">
          <circle r="55" pathLength="360" strokeDasharray="36 9" />
          {Array.from({ length: 8 }, (_, i) => (
            <path key={i} transform={`rotate(${i * 45})`} d="M-21-51 0-62 21-51M0-69 4-59 0-50-4-59Z" />
          ))}
        </svg>
      )}
    </>
  );
}

function Synth({ thumb }: { thumb: boolean }) {
  return (
    <>
      <span className="ws-sun"><span className="ws-band" /></span>
      {!thumb && <>
        <span className="ws-grid"><span /><span /><span /></span>
        <svg className="ws-art ws-prism-edge" viewBox={art}>
          <path d="M27 377V27H107L116 35H304L313 27H393V183M393 183V533H313L304 525H116L107 533H27V377" />
          <path d="M44 62V166L36 175V385L44 394V498M376 498V394L384 385V175L376 166V62M56 43H139L147 35H273L281 43H364M364 517H281L273 525H147L139 517H56" />
        </svg>
      </>}
    </>
  );
}

function Astral({ thumb }: { thumb: boolean }) {
  return (
    <>
      {!thumb && <>
        <span className="ws-nebula" />
        <span className="ws-orbits">
          <svg className="ws-focus ws-orrery" viewBox={dial} fill="none" stroke="#ffd579">
            <circle r="165" strokeWidth="2" pathLength="360" strokeDasharray="48 9 3 60" />
            <circle r="157" strokeWidth="3" pathLength="360" strokeDasharray="1 3 1 3 1 51" />
          </svg>
          <svg className="ws-focus ws-counter" viewBox={dial} fill="none" stroke="#ffecb1">
            <circle r="143" strokeWidth="2.5" pathLength="360" strokeDasharray="12 6 32 40" />
            <circle r="114" strokeWidth="2" pathLength="360" strokeDasharray="24 48" />
            <path fill="#ffda80" d="M0-155 3-146 12-143 3-140 0-131-3-140-12-143-3-146Z" />
          </svg>
        </span>
      </>}
      <svg className="ws-art ws-kintsugi" viewBox={art}>
        {[0, 1].map(side => (
          <g key={side} transform={side ? "translate(420 0) scale(-1 1)" : undefined}>
            <path d="M210 331 165 304 181 262 146 227 53 205 125 303 172 320 186 348 210 331" />
            <path d="M53 205 143 252 146 227M143 252 125 303 165 290M165 270 194 250 199 194 196 180 210 167" />
            {!thumb && <path d="M210 454 193 374 195 342 210 331 191 276 194 250 165 304 186 348M196 180 210 187V221L199 194" />}
          </g>
        ))}
      </svg>
    </>
  );
}

const effects = {
  singularity: Singularity, cyber: Ronin, eclipse: Eclipse, void: Nexus,
  reactor: Reactor, jade: Jade, synth: Synth, astral: Astral,
  "frost-etch": Compass, crystal: Crane, scarlet: Prism, crimson: Crest,
  cryo: Hud, chrome: Mercury, frostfire: Frostfire, icecrown: Throne,
} satisfies Record<AnimatedSkinFxKind, React.ComponentType<{ thumb: boolean }>>;

type Mode = "card" | "preview" | "thumb" | "fan";

let offscreenObserver: IntersectionObserver | null | undefined;

function getOffscreenObserver(): IntersectionObserver | null {
  if (offscreenObserver !== undefined) return offscreenObserver;
  if (typeof IntersectionObserver === "undefined") {
    offscreenObserver = null;
    return null;
  }
  offscreenObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (entry.isIntersecting) el.removeAttribute("data-offscreen");
      else el.dataset.offscreen = "true";
    }
  });
  return offscreenObserver;
}

function observeOffscreen(el: HTMLSpanElement | null) {
  if (!el) return;
  const observer = getOffscreenObserver();
  if (!observer) return;
  observer.observe(el);
  return () => {
    observer.unobserve(el);
  };
}

export function WinterSkinFx({ skin, mode }: { skin?: string | null; mode: Mode }) {
  const fx = getAnimatedSkinFx(skin);
  if (!fx) return null;
  const full = mode === "card" || mode === "preview";
  const thumb = mode === "thumb";
  const Effect = effects[fx.kind];
  return (
    <span ref={observeOffscreen} aria-hidden="true" className="winter-fx" data-edition={fx.edition} data-kind={fx.kind} data-mode={mode} style={{
      "--fx-x": `${fx.fxX}%`, "--fx-y": `${fx.fxY}%`,
      "--fx-accent": fx.accent, "--sheen": fx.sheen, "--rim": fx.rim,
    } as CSSProperties}>
      <span className="ws-living">
        <Effect thumb={thumb} />
        {!thumb && <>
          {fx.edition === "winter" && fx.kind !== "chrome" && <span className="ws-focus ws-core" />}
          <Glints fx={fx} />
        </>}
      </span>
      <span className="ws-edge" />
      {full && <span className="ws-glare" />}
      {thumb && <span className="ws-gem" />}
    </span>
  );
}
