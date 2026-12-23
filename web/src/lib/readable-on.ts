import { useEffect, useLayoutEffect, useState } from "react";
import { THEME_EVENT } from "@/lib/theme";

const readableCache = new Map<string, string>();

/** Black or white, whichever reads better on a theme colour (light pinks on dark themes need black). */
export function useReadableOn(cssVar: string) {
  const [rev, setRev] = useState(0);
  const theme = typeof document !== "undefined" ? document.documentElement.dataset.theme ?? "" : "";
  const cacheKey = `${theme}|${rev}|${cssVar}`;
  const [color, setColor] = useState<string | undefined>(() => readableCache.get(cacheKey));
  useEffect(() => {
    const onTheme = () => {
      readableCache.clear();
      setRev((n) => n + 1);
    };
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, []);
  useLayoutEffect(() => {
    const cached = readableCache.get(cacheKey);
    if (cached) {
      setColor(cached);
      return;
    }
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute;visibility:hidden;background:var(${cssVar})`;
    document.body.appendChild(probe);
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.fillStyle = getComputedStyle(probe).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const resolved = 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#fff" : "oklch(0.16 0 0)";
      readableCache.set(cacheKey, resolved);
      setColor(resolved);
    }
    probe.remove();
  }, [cacheKey, cssVar]);
  return color;
}
