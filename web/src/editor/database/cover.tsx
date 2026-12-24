import { Media } from "./cell";
import { tone } from "./shared";

export function Cover({ cover, fit }: { cover: string; fit?: "cover" | "contain" }) {
  return (
    <div
      className="db-cover"
      style={{
        background: cover.startsWith("files/") ? undefined : /^(linear|radial)-gradient\(/.test(cover) ? cover : tone(cover),
      }}
    >
      {cover.startsWith("files/") && <Media file={cover} fit={fit} preview />}
    </div>
  );
}
