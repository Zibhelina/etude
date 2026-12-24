import { useEffect, useState } from "react";
import { EtudeImg } from "@/lib/local-url";
import { OfficialSeal } from "@/components/market-official";

/**
 * A Market cover with the entry's name set on its dark left side, as the Featured card does. The covers leave that
 * side dark for the title, so a cover shown without it reads as an empty gap. Sizes follow the cover's own width.
 */
export function TitledCover({
  src,
  eyebrow,
  name,
  official,
  local = true,
  onError,
}: {
  src: string;
  eyebrow: string;
  name: string;
  official?: boolean;
  local?: boolean;
  onError?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const handleError = () => {
    setFailed(true);
    onError?.();
  };
  return (
    <div className="mk-tcover">
      {!failed && (local ? <EtudeImg src={src} alt="" loading="lazy" onError={handleError} /> : <img src={src} alt="" loading="lazy" onError={handleError} />)}
      <div className="mk-tcover-text" aria-hidden="true">
        <div className="mk-tcover-eyebrow">{eyebrow}</div>
        <div className="mk-tcover-name">{name}{official && <OfficialSeal size={18} />}</div>
      </div>
    </div>
  );
}
