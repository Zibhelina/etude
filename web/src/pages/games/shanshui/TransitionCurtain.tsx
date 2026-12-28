// The ink-wash scroll that covers the stage while one 3D world makes way for another.

import { MODE_HANZI, fill, gloss, type Copy } from "./copy";
import type { CurtainScene } from "./use-curtain";

/** Three washes of karst peaks, palest first. */
const RANGES = [
  "M0 250C60 236 92 150 128 132C160 116 176 196 214 204C258 212 276 92 318 84C358 78 372 190 420 200C470 210 498 128 540 122C584 116 604 206 652 210C704 214 726 100 772 92C816 86 838 190 884 200C930 210 962 150 1000 146V400H0Z",
  "M0 300C48 292 76 214 112 206C150 198 168 270 216 276C262 282 292 226 330 224C372 222 396 292 452 296C520 300 548 288 602 286C654 284 676 190 720 184C764 178 782 270 830 276C882 282 920 232 1000 226V400H0Z",
  "M0 346C70 338 104 290 150 288C202 286 230 340 300 346C390 354 470 350 560 352C650 354 700 340 752 322C806 304 846 300 890 312C934 324 962 340 1000 342V400H0Z",
];

export function TransitionCurtain({ copy, scene, lifting }: { copy: Copy; scene: CurtainScene; lifting: boolean }) {
  const { mode, step } = scene;
  const place = copy.places[mode];
  return (
    <div className="shanshui-curtain" data-testid="shanshui-transition" data-mode={mode} data-lifting={lifting}>
      <svg className="shanshui-curtain-ink" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="shanshui-wash" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.2" stopColor="#28363a" stopOpacity="0.9" />
            <stop offset="0.9" stopColor="#28363a" stopOpacity="0" />
          </linearGradient>
        </defs>
        {RANGES.map((d, k) => <path key={k} d={d} fill="url(#shanshui-wash)" opacity={0.16 + 0.16 * k} />)}
      </svg>
      <div className="shanshui-curtain-text" role="status">
        <span className="shanshui-curtain-seal" lang="zh-CN" aria-hidden>{MODE_HANZI[mode]}</span>
        <p className="shanshui-curtain-step shanshui-num">
          {step ? `${fill(copy.stepOf, { n: step.n, total: step.total })} · ${place}` : place}
        </p>
        <h2>{copy.modes[mode].name}</h2>
        <p className="shanshui-curtain-reason">{step ? gloss({ en: step.reasonEn, pt: step.reasonPt }, copy) : copy.modes[mode].lead}</p>
        {/* Two opposite slides uncover the stroke, so it keeps moving while the page is busy compiling. */}
        <span className="shanshui-curtain-brush" aria-hidden>
          <i>
            <svg viewBox="0 0 320 22" preserveAspectRatio="none">
              <path d="M3 13C24 5 62 3 104 6C168 10 232 5 286 6C304 6 314 8 318 10C300 11 288 13 270 13C208 15 150 13 96 17C58 20 20 21 3 13Z" />
            </svg>
          </i>
        </span>
      </div>
    </div>
  );
}
