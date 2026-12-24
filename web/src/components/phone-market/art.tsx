import { useState } from "react";
import { Hourglass, Layers, Palette } from "lucide-react";
import { editorialSkinUrl } from "@/lib/deck-skins";
import { api } from "@/lib/api";
import type { Theme } from "@/lib/theme";
import { EtudeImg } from "@/lib/local-url";
import { cn } from "@/lib/utils";
import { isSoon, KIND_ICON, summaryOf } from "@/lib/market-helpers";
import type { PhoneMarketAnyItem } from "./model.ts";

/** 4-swatch square icon for themes at squircle size. */
function ThemeSquircle({ theme }: { theme: Theme }) {
  const v = theme.vars;
  return (
    <div className="relative grid size-full grid-cols-2 grid-rows-2 overflow-hidden">
      <span style={{ background: v["--background"] }} />
      <span style={{ background: v["--highlight"] ?? v["--primary"] }} />
      <span style={{ background: v["--card"] }} />
      <span style={{ background: v["--again"] ?? v["--accent"] }} />
      <span
        className="pointer-events-none absolute inset-0 grid place-items-center"
        style={{ background: "radial-gradient(circle, transparent 35%, rgb(0 0 0 / 0.16) 100%)" }}
      >
        <span
          className="grid size-6 place-items-center rounded-full shadow-sm"
          style={{ background: v["--card"], color: v["--primary"] }}
        >
          <Palette className="size-3.5" />
        </span>
      </span>
    </div>
  );
}

/**
 * A Market cover image. Until it has arrived, the loading shimmer covers its box (instead of the box's
 * empty background and hairline); then the image fades in. If it can't load, the box is left as it is.
 */
export function MarketCover({ src, own = true, className, loading }: { src: string; own?: boolean; className: string; loading?: "lazy" }) {
  // Which src has arrived, so a new src starts over without an effect racing a cached image's load event.
  const [arrived, setArrived] = useState<string | null>(null);
  const shown = arrived === src;
  const props = {
    src,
    alt: "",
    loading,
    className: cn(className, "transition-opacity duration-300", shown ? "opacity-100" : "opacity-0"),
    onLoad: () => setArrived(src),
    onError: () => setArrived(src),
  };
  return (
    <>
      {!shown && <div aria-hidden className="m-shimmer pointer-events-none" style={{ position: "absolute", inset: 0 }} />}
      {own ? <EtudeImg {...props} /> : <img {...props} />}
    </>
  );
}

/** Rounded-square artwork icon for any Market item (48px, 96px, or 32px), with editorialSkinUrl fallback. */
export function MarketSquircle({
  it,
  size = 48,
  className,
}: {
  it: PhoneMarketAnyItem;
  size?: number;
  className?: string;
}) {
  const radius = size >= 88 ? "rounded-[20px]" : size >= 44 ? "rounded-[10px]" : "rounded-[8px]";
  const fallbackArt = editorialSkinUrl(it.key);
  let content: React.ReactNode;
  if (isSoon(it)) {
    content = it.e.cover ? (
      <MarketCover src={api.comingSoonUrl(it.e.id, "cover")} loading="lazy" className="size-full object-cover object-center" />
    ) : fallbackArt ? (
      <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />
    ) : (
      <div className="grid size-full place-items-center bg-card text-foreground/75">
        <Hourglass className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else if (it.paid) {
    content = it.e.cover ? (
      <MarketCover src={it.e.cover} own={false} loading="lazy" className="size-full object-cover object-center" />
    ) : fallbackArt ? (
      <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />
    ) : (
      <div className="grid size-full place-items-center bg-card text-foreground/75">
        <Layers className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else {
    const e = it.e;
    if (e.kind === "theme") {
      content = <ThemeSquircle theme={summaryOf(e).theme} />;
    } else if (e.cover) {
      content = <MarketCover src={api.marketCoverUrl(e.kind, e.id)} loading="lazy" className="size-full object-cover object-center" />;
    } else if (fallbackArt) {
      content = <img src={fallbackArt} alt="" loading="lazy" className="size-full object-cover object-center" />;
    } else {
      const Icon = KIND_ICON[e.kind];
      content = (
        <div className="grid size-full place-items-center bg-card text-foreground/75">
          <Icon className="size-[44%]" />
        </div>
      );
    }
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={cn("pmk-icon", radius, className)}
    >
      {content}
    </div>
  );
}
