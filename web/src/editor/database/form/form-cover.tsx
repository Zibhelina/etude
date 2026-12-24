import { ImagePlus } from "lucide-react";
import { FilePicker, Media } from "../cell";
import { colors, dt, Pop, tone } from "../shared";

const FORM_COVER_GRADIENTS = [
  "linear-gradient(120deg,#395b69,#71bbaa)",
  "linear-gradient(145deg,#ba704b,#e5b887)",
  "linear-gradient(110deg,#626e9d,#b093ad)",
  "linear-gradient(140deg,#2f5148,#87a398)",
];

export function CoverBanner({ cover }: { cover: string }) {
  const isFile = cover.startsWith("files/");
  const isGrad = /^(linear|radial)-gradient\(/.test(cover);
  return (
    <div
      style={{
        height: 148,
        borderRadius: 12,
        border: "1px solid var(--et-tile-border)",
        overflow: "hidden",
        background: isFile ? undefined : isGrad ? cover : tone(cover),
      }}
    >
      {isFile && <Media file={cover} fit="cover" preview />}
    </div>
  );
}

export function FormCoverPicker({ cover, onPick }: { cover: string | null | undefined; onPick: (next: string | null) => void }) {
  return (
    <Pop
      label={dt("cover")}
      body={(close) => (
        <>
          <div className="db-chips">
            {[...colors, ...FORM_COVER_GRADIENTS].map((c, i) => (
              <button
                key={c}
                type="button"
                className="db-form-cover-swatch"
                title={i < colors.length ? dt(c) : `${dt("gradient")} ${i - colors.length + 1}`}
                style={{ background: c.startsWith("linear") ? c : tone(c) }}
                onClick={() => {
                  onPick(c);
                  close();
                }}
              />
            ))}
          </div>
          <FilePicker
            cover
            files={[]}
            change={(list) => {
              if (list[0]) onPick(list[0]);
              close();
            }}
          />
          {cover && (
            <button
              type="button"
              onClick={() => {
                onPick(null);
                close();
              }}
            >
              {dt("removeCover")}
            </button>
          )}
        </>
      )}
    >
      <ImagePlus size={14} />
      {cover ? dt("changeCover") : dt("addCover")}
    </Pop>
  );
}
