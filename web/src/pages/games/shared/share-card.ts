// Viral spoiler-free share text + offscreen 1200x630 Retina PNG Run Card generator.
// Pure Canvas2D + same-origin Vite assets only (CSP-safe, zero external fonts, zero locale formatting).

export type ShareRunMode = "daily" | "endless" | "stage";
export interface ShareStatItem { readonly label: string; readonly value: string; }
export interface RunSharePayload {
  readonly slug: string; readonly title: string; readonly mode: ShareRunMode;
  readonly dayNumber?: number; readonly dateIso?: string;
  readonly primaryScoreLabel: string; readonly primaryScoreText: string; readonly grade: string;
  readonly stats: readonly ShareStatItem[]; readonly matrixRows: readonly string[];
  readonly accentHex: string; readonly capsuleUrl?: string; readonly footerTag?: string;
}

const CARD_W = 1200, CARD_H = 630, HEX6_RE = /^#([0-9a-fA-F]{6})$/;
const SANS = "'Inter', ui-sans-serif, system-ui, sans-serif";
const TIGHT = "'Inter Tight', 'Inter', ui-sans-serif, system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";
// Canonical cut-paper Oru origami crane polygons in the 24x24 viewBox (mirrors `components/logo.tsx`).
const ORU_POLYGONS: readonly (readonly (readonly [number, number])[])[] = [
  [[0, 11.6], [3.7, 8.4], [5.3, 9.1], [8.3, 14.5], [14.4, 3], [14.94, 11.3], [8.5, 14.5], [6.05, 19.1], [3.8, 10.7]],
  [[6.45, 21], [9.15, 15.7], [14.7, 21]],
  [[10, 15], [24, 8.3], [15.95, 18.8], [22, 14.1], [16, 21]],
];

const cleanSlug = (slug: string): string => slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
const modeLabel = (p: RunSharePayload): string =>
  p.mode === "daily" ? (typeof p.dayNumber === "number" && p.dayNumber > 0 ? `Daily #${Math.floor(p.dayNumber)}` : "Daily")
    : p.mode === "stage" ? "Stage" : "Endless";
const parseHexRgb = (hex: string): readonly [number, number, number] => {
  const c = HEX6_RE.exec(hex.trim())?.[1] ?? "5cc49a";
  return [Number.parseInt(c.slice(0, 2), 16), Number.parseInt(c.slice(2, 4), 16), Number.parseInt(c.slice(4, 6), 16)] as const;
};
const rgba = (rgb: readonly [number, number, number], a: number): string => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;

/** Builds a compact, spoiler-free plain-text share snippet for Discord, X, and WhatsApp. */
export function buildShareText(payload: RunSharePayload): string {
  const slug = cleanSlug(payload.slug);
  const scoreBits = [
    `${payload.primaryScoreLabel} ${payload.primaryScoreText}`,
    ...(payload.grade ? [payload.grade] : []),
    ...payload.stats.slice(0, 2).map((s) => `${s.label} ${s.value}`),
  ];
  const lines = [`Etude · ${payload.title} · ${modeLabel(payload)}`, scoreBits.join(" · ")];
  const matrix = payload.matrixRows.map((row) => row.trim()).filter(Boolean);
  if (matrix.length > 0) lines.push(...matrix);
  lines.push(`etude.study/app/games/${slug}`);
  return lines.join("\n");
}

/** Copies text via Clipboard API with a safe DOM textarea fallback. Never throws. */
export async function copyShareText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    if (typeof document === "undefined" || !document.body) return false;
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", "");
    Object.assign(ta.style, { position: "fixed", top: "-9999px", left: "-9999px", opacity: "0" });
    document.body.appendChild(ta); ta.focus(); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

function isSameOriginAsset(url: string): boolean {
  const t = url.trim();
  if (!t) return false;
  if (t.startsWith("data:image/") || t.startsWith("blob:") || (t.startsWith("/") && !t.startsWith("//"))) return true;
  try { return typeof window !== "undefined" && new URL(t, window.location.href).origin === window.location.origin; } catch { return false; }
}

function loadLocalImage(url: string): Promise<HTMLImageElement | null> {
  if (!isSameOriginAsset(url) || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image(); img.decoding = "async";
    img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = url;
  });
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath();
}

function drawOruMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string): void {
  const s = size / 24;
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = fill; ctx.beginPath();
  for (const poly of ORU_POLYGONS) {
    ctx.moveTo(poly[0][0] * s, poly[0][1] * s);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0] * s, poly[i][1] * s);
    ctx.closePath();
  }
  ctx.fill(); ctx.restore();
}

function drawFittedText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, baseSize: number, weight: number, family: string,
): number {
  let size = baseSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > 24 && ctx.measureText(text).width > maxW) { size -= 2; ctx.font = `${weight} ${size}px ${family}`; }
  ctx.fillText(text, x, y, maxW);
  return Math.min(maxW, ctx.measureText(text).width);
}

function drawRunMatrix(ctx: CanvasRenderingContext2D, rows: readonly string[], rgb: readonly [number, number, number]): void {
  const boxX = 816, boxY = 142, boxW = 320, boxH = 258;
  roundedRect(ctx, boxX, boxY, boxW, boxH, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.045)"; ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.11)"; ctx.lineWidth = 1; ctx.stroke();

  const parsed = rows.map((r) => [...r.replace(/\s+/g, "")]).filter((c) => c.length > 0).slice(0, 10);
  if (parsed.length === 0) return;
  const maxCols = parsed.reduce((m, r) => Math.max(m, r.length), 1), gap = 8;
  const cell = Math.max(10, Math.min(34, Math.floor(Math.min((boxW - 52 - gap * (maxCols - 1)) / maxCols, (boxH - 52 - gap * (parsed.length - 1)) / parsed.length))));
  const startY = boxY + (boxH - (parsed.length * cell + (parsed.length - 1) * gap)) * 0.5;

  for (let r = 0; r < parsed.length; r++) {
    const row = parsed[r], startX = boxX + (boxW - (row.length * cell + (row.length - 1) * gap)) * 0.5;
    for (let c = 0; c < row.length; c++) {
      const ch = row[c], x = startX + c * (cell + gap), y = startY + r * (cell + gap);
      roundedRect(ctx, x, y, cell, cell, Math.max(3, cell * 0.22));
      if ("◆★●GW".includes(ch)) { ctx.fillStyle = rgba(rgb, 0.94); ctx.fill(); }
      else if ("■█#1".includes(ch)) { ctx.fillStyle = "#f2f2ee"; ctx.fill(); }
      else if ("▣◐▲~YP".includes(ch)) {
        ctx.fillStyle = rgba(rgb, 0.38); ctx.fill();
        ctx.strokeStyle = rgba(rgb, 0.78); ctx.lineWidth = 1.25; ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(255, 255, 255, 0.08)"; ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.14)"; ctx.lineWidth = 1; ctx.stroke();
      }
    }
  }
}

/** Renders an offscreen 1200x630 Retina PNG Blob for native sharing or clean file download. */
export async function renderShareCardBlob(payload: RunSharePayload): Promise<Blob> {
  if (typeof document === "undefined") throw new Error("renderShareCardBlob requires a browser DOM environment");
  try { await document.fonts?.ready; } catch { /* system fallback */ }

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W; canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D canvas context");

  const accentRgb = parseHexRgb(payload.accentHex);
  ctx.fillStyle = "#101012"; ctx.fillRect(0, 0, CARD_W, CARD_H);

  const img = payload.capsuleUrl ? await loadLocalImage(payload.capsuleUrl) : null;
  if (img && (img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const scale = Math.max(CARD_W / iw, CARD_H / ih);
    ctx.drawImage(img, (CARD_W - iw * scale) * 0.5, (CARD_H - ih * scale) * 0.5, iw * scale, ih * scale);
  }

  const vig = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  vig.addColorStop(0, img ? "rgba(14, 14, 16, 0.80)" : "rgba(22, 22, 25, 0.96)");
  vig.addColorStop(0.55, img ? "rgba(14, 14, 16, 0.88)" : "rgba(15, 15, 17, 0.98)");
  vig.addColorStop(1, "rgba(12, 12, 14, 0.96)");
  ctx.fillStyle = vig; ctx.fillRect(0, 0, CARD_W, CARD_H);

  const glow = ctx.createRadialGradient(210, 190, 20, 210, 190, 560);
  glow.addColorStop(0, rgba(accentRgb, 0.16)); glow.addColorStop(1, rgba(accentRgb, 0));
  ctx.fillStyle = glow; ctx.fillRect(0, 0, CARD_W, CARD_H);

  roundedRect(ctx, 24, 24, CARD_W - 48, CARD_H - 48, 18);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)"; ctx.lineWidth = 1; ctx.stroke();

  drawOruMark(ctx, 64, 58, 30, "#f4f4f2");
  ctx.fillStyle = "#f4f4f2"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.font = `700 26px ${TIGHT}`; ctx.fillText("etude", 104, 73);

  const pillText = (
    payload.mode === "daily" && payload.dateIso ? `${modeLabel(payload)} · ${payload.dateIso}`
      : payload.mode === "daily" ? modeLabel(payload)
        : payload.mode === "stage" ? "STAGE CLEAR" : "ENDLESS RUN"
  ).toUpperCase();
  ctx.font = `600 13.5px ${MONO}`;
  const pillW = Math.ceil(ctx.measureText(pillText).width) + 32, pillX = CARD_W - 64 - pillW;
  roundedRect(ctx, pillX, 55, pillW, 34, 17);
  ctx.fillStyle = "rgba(255, 255, 255, 0.07)"; ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)"; ctx.stroke();
  ctx.fillStyle = "#f0f0ec"; ctx.textAlign = "center"; ctx.fillText(pillText, pillX + pillW * 0.5, 72.5);

  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#f4f4f2";
  drawFittedText(ctx, payload.title, 64, 186, 710, 44, 600, SANS);
  ctx.fillStyle = "rgba(244, 244, 242, 0.62)"; ctx.font = `600 14px ${SANS}`;
  ctx.fillText(payload.primaryScoreLabel.toUpperCase(), 64, 232);
  ctx.fillStyle = "#ffffff";
  const scoreW = drawFittedText(ctx, payload.primaryScoreText, 64, 336, 540, 92, 700, SANS);

  if (payload.grade) {
    const gx = 64 + scoreW + 24;
    ctx.font = `700 32px ${TIGHT}`;
    const gw = Math.max(76, Math.ceil(ctx.measureText(payload.grade).width) + 36);
    roundedRect(ctx, gx, 266, gw, 72, 14);
    ctx.fillStyle = rgba(accentRgb, 0.18); ctx.fill();
    ctx.strokeStyle = rgba(accentRgb, 0.72); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "#f8f8f5"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(payload.grade, gx + gw * 0.5, 303);
  }

  if (payload.matrixRows.length > 0) drawRunMatrix(ctx, payload.matrixRows, accentRgb);

  const stats = payload.stats.slice(0, 4);
  if (stats.length > 0) {
    const gap = 14, tileW = (CARD_W - 128 - gap * (stats.length - 1)) / stats.length;
    for (let i = 0; i < stats.length; i++) {
      const tx = 64 + i * (tileW + gap);
      roundedRect(ctx, tx, 434, tileW, 84, 12);
      ctx.fillStyle = "rgba(255, 255, 255, 0.05)"; ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.10)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(244, 244, 242, 0.58)"; ctx.font = `500 13px ${SANS}`;
      ctx.fillText(stats[i].label, tx + 18, 464, tileW - 36);
      ctx.fillStyle = "#f4f4f2"; ctx.font = `600 24px ${MONO}`;
      ctx.fillText(stats[i].value, tx + 18, 498, tileW - 36);
    }
  }

  ctx.beginPath(); ctx.moveTo(64, 544); ctx.lineTo(CARD_W - 64, 544);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.10)"; ctx.lineWidth = 1; ctx.stroke();
  const urlText = `etude.study/app/games/${cleanSlug(payload.slug)}`;
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillStyle = "rgba(244, 244, 242, 0.62)"; ctx.font = `500 15px ${SANS}`;
  ctx.fillText(payload.footerTag ?? `Play free at ${urlText}`, 64, 574);
  if (payload.footerTag) {
    ctx.textAlign = "right"; ctx.fillStyle = "rgba(244, 244, 242, 0.48)"; ctx.font = `500 14px ${MONO}`;
    ctx.fillText(urlText, CARD_W - 64, 574);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Canvas failed to encode PNG blob"))), "image/png");
  });
}

/** Shares the rendered 1200x630 PNG via native Share Sheet when supported, else downloads cleanly. */
export async function downloadOrShareCard(payload: RunSharePayload, filename?: string): Promise<"shared" | "downloaded" | "failed"> {
  try {
    const blob = await renderShareCardBlob(payload);
    const slug = cleanSlug(payload.slug) || "game";
    const suffix = payload.mode === "daily" && payload.dayNumber ? `daily-${Math.floor(payload.dayNumber)}` : payload.mode;
    const safeName = filename?.trim() || `etude-${slug}-${suffix}.png`;

    if (typeof navigator !== "undefined" && typeof File !== "undefined" && typeof navigator.canShare === "function" && typeof navigator.share === "function") {
      const file = new File([blob], safeName, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `Etude · ${payload.title}`, text: buildShareText(payload) });
          return "shared";
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return "failed";
        }
      }
    }

    if (typeof document === "undefined" || typeof URL === "undefined") return "failed";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = safeName; link.rel = "noopener";
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return "downloaded";
  } catch { return "failed"; }
}
