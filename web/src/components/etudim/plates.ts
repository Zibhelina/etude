import type { CoverAnalysis, EtudimOverlayVariant } from "./types";
import { type EtudimScene, SCENE_FORMULA } from "./scenes";
import { buildPalette, clamp, rgba } from "./color";
import { computeFrame, drawClarityVeil } from "./plate-marks";
import { drawAlgoDijkstra, drawEmDipole, drawGeoGeodesic, drawLinalgEigen, drawLinalgSvd, drawNetworkWave, drawSignalMorse } from "./plates-math";
import { drawBioBranching, drawChemOrbital, drawChessTactics, drawLangScript, drawMusicFifths, drawMusicOvertone, drawOruGolden } from "./plates-nature";

export function drawEtudimScene(
  scene: EtudimScene,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  analysis: CoverAnalysis,
  variant: EtudimOverlayVariant,
  topFloorNorm: number,
  showFormula: boolean,
) {
  ctx.clearRect(0, 0, w, h);
  const pal = buildPalette(analysis);
  const frame = computeFrame(w, h, analysis, variant, topFloorNorm);

  ctx.save();
  // Quiet radial atmospheric veil only when local mid-tone contrast calls for separation (zero grey box!).
  drawClarityVeil(ctx, frame, pal);

  switch (scene) {
    case "linalg-svd":
      drawLinalgSvd(ctx, w, h, frame, pal, time);
      break;
    case "linalg-eigen":
      drawLinalgEigen(ctx, w, h, frame, pal, time);
      break;
    case "algo-dijkstra":
      drawAlgoDijkstra(ctx, w, h, frame, pal, time);
      break;
    case "network-wave":
      drawNetworkWave(ctx, w, h, frame, pal, time);
      break;
    case "em-dipole":
      drawEmDipole(ctx, w, h, frame, pal, time);
      break;
    case "music-overtone":
      drawMusicOvertone(ctx, w, h, frame, pal, time);
      break;
    case "music-fifths":
      drawMusicFifths(ctx, w, h, frame, pal, time);
      break;
    case "chem-orbital":
      drawChemOrbital(ctx, w, h, frame, pal, time);
      break;
    case "bio-branching":
      drawBioBranching(ctx, w, h, frame, pal, time);
      break;
    case "geo-geodesic":
      drawGeoGeodesic(ctx, w, h, frame, pal, time);
      break;
    case "chess-tactics":
      drawChessTactics(ctx, w, h, frame, pal, time);
      break;
    case "signal-morse":
      drawSignalMorse(ctx, w, h, frame, pal, time);
      break;
    case "lang-script":
      drawLangScript(ctx, w, h, frame, pal, time);
      break;
    case "oru-golden":
      drawOruGolden(ctx, w, h, frame, pal, time);
      break;
  }

  // Optically aligned bottom-left editorial formula (exact 22px left margin matching card metadata).
  if (showFormula && h >= 220) {
    const botBoost = clamp((analysis.botLuma - 0.40) / 0.44, 0, 1);
    const brightBottom = botBoost > 0.25 || pal.lumaAt(0.18, 0.89) > 0.56;
    ctx.save();
    ctx.font = 'italic 400 12px "STIX Two Math", Georgia, "Times New Roman", serif';
    ctx.fillStyle = brightBottom ? "rgba(255, 253, 248, 0.96)" : "rgba(255, 252, 246, 0.90)";
    ctx.shadowColor = rgba(analysis.scrimRgb, brightBottom ? 0.82 : 0.58);
    ctx.shadowBlur = brightBottom ? 6.5 : 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(SCENE_FORMULA[scene], 22, h - 43);
    ctx.restore();
  }
  ctx.restore();
}
