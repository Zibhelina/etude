// Localized UI copy for Aether Drift (English and Portuguese).

import { fmtFixed } from "@/lib/i18n";

export const EN = {
  lead: "Dive for speed, climb the warm light, and ride the turquoise wind between the islands.",
  crossing: "Sunlit Crossing",
  millstone: "Millstone Updrafts",
  spiral: "Aqueduct Spiral",
  canyon: "Waterfall Canyon",
  gale: "Citadel Gale",
  grand: "Grand Archipelago",
  free: "Free Flight",
  courses: "Courses",
  fly: "Fly",
  resume: "Resume",
  again: "Fly again",
  next: "Next course",
  back: "Back to games",
  menu: "Pause and choose a course",
  restart: "Restart",
  camera: "Change camera",
  mute: "Mute sound",
  unmute: "Unmute sound",
  rings: "rings",
  speed: "m/s",
  missed: "Ring missed, +{n} s",
  missedCount: "{n} missed",
  best: "Best",
  record: "New best time",
  finished: "Course complete",
  paused: "Paused",
  tuck: "Dive",
  keys: "W S pitch · A D bank · Space tuck and dive · R restart · C camera · or drag to steer",
  touch: "Drag anywhere to steer · Hold Dive to accelerate",
  invert: "Invert pitch",
  drag: "Drag anywhere to steer",
  glide: "Gliding",
  thermal: "Thermal ↑",
  curl: "Vortex",
  shear: "Shear",
  mist: "Mist",
  stall: "Stall",
  starsLabel: "{n} of 3 stars",
  unsupported: "Aether Drift needs WebGL 2, which this browser or device has turned off.",
} as const;

export type Copy = Record<keyof typeof EN, string>;

export const PT: Copy = {
  lead: "Mergulhe para acelerar, suba na luz quente e siga o vento turquesa entre as ilhas.",
  crossing: "Travessia Ensolarada",
  millstone: "Correntes dos Moinhos",
  spiral: "Espiral do Aqueduto",
  canyon: "Cânion das Cachoeiras",
  gale: "Vendaval da Cidadela",
  grand: "Grande Arquipélago",
  free: "Voo Livre",
  courses: "Percursos",
  fly: "Voar",
  resume: "Continuar",
  again: "Voar de novo",
  next: "Próximo percurso",
  back: "Voltar aos jogos",
  menu: "Pausar e escolher um percurso",
  restart: "Recomeçar",
  camera: "Mudar câmera",
  mute: "Desativar som",
  unmute: "Ativar som",
  rings: "anéis",
  speed: "m/s",
  missed: "Anel perdido, +{n} s",
  missedCount: "{n} perdidos",
  best: "Recorde",
  record: "Novo recorde",
  finished: "Percurso completo",
  paused: "Pausado",
  tuck: "Mergulhar",
  keys: "W S nariz · A D asas · Espaço recolhe e mergulha · R recomeça · C câmera · ou arraste para pilotar",
  touch: "Arraste para pilotar · Segure Mergulhar para acelerar",
  invert: "Inverter subida e descida",
  drag: "Arraste para pilotar",
  glide: "Planando",
  thermal: "Térmica ↑",
  curl: "Vórtice",
  shear: "Cisalhamento",
  mist: "Névoa",
  stall: "Estol",
  starsLabel: "{n} de 3 estrelas",
  unsupported: "Aether Drift precisa do WebGL 2, que está desativado neste navegador ou dispositivo.",
};

export const fill = (text: string, n: number) => text.replace("{n}", String(n));

/** Flight time as minutes and seconds with tenths, like 0:03.2. */
export function formatClock(seconds: number): string {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const rest = tenths % 600;
  return `${Math.floor(tenths / 600)}:${rest < 100 ? "0" : ""}${fmtFixed(rest / 10, 1)}`;
}
