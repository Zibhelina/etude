import { truncateText } from "./geometry";

export function slugify(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return s || "chart";
}

function resolveCssColor(host: HTMLElement, value: string): string {
  if (!value || value === "none" || value === "transparent" || value.startsWith("url(")) return value;
  if (!value.includes("var(") && !value.includes("color-mix(")) return value;
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.color = value;
  host.appendChild(probe);
  try {
    const resolved = getComputedStyle(probe).color;
    return resolved || value;
  } finally {
    probe.remove();
  }
}

interface ExportLegendItem {
  label: string;
  color: string;
  value?: string;
}

export function buildStandaloneSvg(
  svgEl: SVGSVGElement | null,
  hostEl: HTMLElement | null,
  options?: {
    title?: string;
    legend?: ExportLegendItem[];
    fallbackKpi?: { value: string; subtitle: string; caption?: string };
  },
): { svgString: string; width: number; height: number } | null {
  const host = hostEl ?? document.body;
  const bg = resolveCssColor(host, "var(--background)") || "#141414";
  const fg = resolveCssColor(host, "var(--foreground)") || "#f5f5f5";
  const quiet = resolveCssColor(host, "var(--quiet)") || "#8c8c8c";
  const titleText = (options?.title ?? "").trim();
  const fallbackKpi = options?.fallbackKpi;

  if (!svgEl && fallbackKpi) {
    const width = 520;
    const showCaption = Boolean(fallbackKpi.caption && fallbackKpi.caption.trim() !== titleText);
    const hasTitle = Boolean(titleText);
    const headerOffset = hasTitle ? 32 : 0;
    const height = (showCaption ? 216 : 190) + headerOffset;
    const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const svgString = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;">`,
      `<rect width="${width}" height="${height}" fill="${bg}" />`,
      hasTitle ? `<text x="36" y="40" fill="${fg}" font-size="15" font-weight="600" letter-spacing="-0.01em">${esc(titleText)}</text>` : "",
      `<text x="36" y="${96 + headerOffset}" fill="${fg}" font-size="54" font-weight="650" letter-spacing="-0.04em">${esc(fallbackKpi.value)}</text>`,
      `<text x="36" y="${132 + headerOffset}" fill="${quiet}" font-size="14" font-weight="500">${esc(fallbackKpi.subtitle)}</text>`,
      showCaption ? `<text x="36" y="${160 + headerOffset}" fill="${quiet}" font-size="12.5">${esc(fallbackKpi.caption!)}</text>` : "",
      "</svg>",
    ].join("");
    return { svgString, width, height };
  }
  if (!svgEl) return null;

  const rect = svgEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(Number(svgEl.getAttribute("width")) || rect.width || 680));
  const chartHeight = Math.max(1, Math.round(Number(svgEl.getAttribute("height")) || rect.height || 340));
  const clone = svgEl.cloneNode(true) as SVGSVGElement;

  const colorAttrs = ["fill", "stroke", "stop-color"] as const;
  const walk = [clone, ...Array.from(clone.querySelectorAll("*"))];
  for (const node of walk) {
    for (const attr of colorAttrs) {
      const val = node.getAttribute(attr);
      if (val && (val.includes("var(") || val.includes("color-mix("))) {
        node.setAttribute(attr, resolveCssColor(host, val));
      }
    }
    if (node instanceof SVGElement) {
      if (node.style.fill) node.style.fill = resolveCssColor(host, node.style.fill);
      if (node.style.stroke) node.style.stroke = resolveCssColor(host, node.style.stroke);
    }
  }

  const ns = "http://www.w3.org/2000/svg";
  const headerPad = titleText ? 38 : 0;
  const legendItems = options?.legend ?? [];
  const padX = 18;
  const maxRowW = Math.max(140, width - padX * 2);
  const legendRows: { item: ExportLegendItem; x: number; labelW: number; valueW: number }[][] = [];
  if (legendItems.length > 0) {
    let row: { item: ExportLegendItem; x: number; labelW: number; valueW: number }[] = [];
    let curX = 0;
    for (const item of legendItems) {
      const labelW = Math.ceil(item.label.length * 7.1);
      const valueW = item.value ? Math.ceil(item.value.length * 6.9) : 0;
      const itemW = 10 + 6 + labelW + (valueW ? 6 + valueW : 0);
      if (row.length > 0 && curX + itemW > maxRowW) {
        legendRows.push(row);
        row = [];
        curX = 0;
      }
      row.push({ item, x: curX, labelW, valueW });
      curX += itemW + 18;
    }
    if (row.length > 0) legendRows.push(row);
  }
  const legendRowH = 22;
  const legendPad = legendRows.length > 0 ? 12 + legendRows.length * legendRowH + 10 : 0;
  const totalHeight = headerPad + chartHeight + legendPad;

  clone.setAttribute("xmlns", ns);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(totalHeight));
  clone.setAttribute("viewBox", `0 0 ${width} ${totalHeight}`);
  clone.style.fontFamily = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";

  if (headerPad > 0) {
    const chartGroup = document.createElementNS(ns, "g");
    chartGroup.setAttribute("transform", `translate(0, ${headerPad})`);
    const existing = Array.from(clone.childNodes);
    for (const child of existing) {
      if (child instanceof SVGElement && child.tagName.toLowerCase() === "defs") continue;
      chartGroup.appendChild(child);
    }
    clone.appendChild(chartGroup);
  }

  const bgRect = document.createElementNS(ns, "rect");
  bgRect.setAttribute("x", "0");
  bgRect.setAttribute("y", "0");
  bgRect.setAttribute("width", String(width));
  bgRect.setAttribute("height", String(totalHeight));
  bgRect.setAttribute("fill", bg);
  clone.insertBefore(bgRect, clone.firstChild);

  if (titleText) {
    const titleEl = document.createElementNS(ns, "text");
    titleEl.setAttribute("x", String(padX));
    titleEl.setAttribute("y", "25");
    titleEl.setAttribute("fill", fg);
    titleEl.setAttribute("font-size", "14.5");
    titleEl.setAttribute("font-weight", "600");
    titleEl.setAttribute("letter-spacing", "-0.01em");
    titleEl.textContent = truncateText(titleText, Math.max(20, Math.floor((width - padX * 2) / 8)));
    clone.appendChild(titleEl);
  }

  if (legendRows.length > 0) {
    const legendGroup = document.createElementNS(ns, "g");
    const baseY = headerPad + chartHeight + 10;
    legendRows.forEach((row, rIdx) => {
      const y = baseY + rIdx * legendRowH;
      for (const entry of row) {
        const ix = padX + entry.x;
        const swatch = document.createElementNS(ns, "rect");
        swatch.setAttribute("x", String(ix));
        swatch.setAttribute("y", String(y));
        swatch.setAttribute("width", "10");
        swatch.setAttribute("height", "10");
        swatch.setAttribute("rx", "2.5");
        swatch.setAttribute("fill", resolveCssColor(host, entry.item.color));
        legendGroup.appendChild(swatch);

        const lbl = document.createElementNS(ns, "text");
        lbl.setAttribute("x", String(ix + 16));
        lbl.setAttribute("y", String(y + 9));
        lbl.setAttribute("fill", quiet);
        lbl.setAttribute("font-size", "12");
        lbl.setAttribute("font-weight", "500");
        lbl.textContent = entry.item.label;
        legendGroup.appendChild(lbl);

        if (entry.item.value) {
          const val = document.createElementNS(ns, "text");
          val.setAttribute("x", String(ix + 16 + entry.labelW + 6));
          val.setAttribute("y", String(y + 9));
          val.setAttribute("fill", fg);
          val.setAttribute("font-size", "12");
          val.setAttribute("font-weight", "600");
          val.textContent = entry.item.value;
          legendGroup.appendChild(val);
        }
      }
    });
    clone.appendChild(legendGroup);
  }

  const serializer = new XMLSerializer();
  return { svgString: serializer.serializeToString(clone), width, height: totalHeight };
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
