import { useI18n } from "@/lib/i18n";

const oru = "var(--specimen-oru)";
const ivory = "var(--specimen-ivory)";
const ebony = "var(--specimen-ebony)";

function PianoSpecimen() {
  return (
    <>
      <rect x="47" y="9" width="58" height="24" rx="12" fill="var(--card)" stroke="var(--border)" />
      <path d="M66 15v10a3.3 2.6-20 1 1-1.6-2.3V15l6-1.5v3l-4.4 1Z" fill={oru} />
      <text x="74" y="26" fontSize="14" fontWeight="600" fill="currentColor">Am⁷</text>
      <rect x="10" y="40" width="132" height="70" rx="6" fill={ebony} stroke="var(--border)" />
      {["C", "D", "E", "F", "G", "A", "B"].map((note, i) => (
        <g key={note} transform={`translate(${13 + 18 * i} 43)`}>
          <rect width="18" height="64" rx="3" fill={ivory} stroke={ebony} strokeWidth="1.2" />
          <path d="M1 59q8 2 16 0v2q0 2-2 2H3q-2 0-2-2Z" fill={ebony} opacity=".2" />
          {"CEGA".includes(note) && (
            <>
              <rect x=".6" y=".6" width="16.8" height="62.8" rx="2.6" fill="color-mix(in srgb, var(--specimen-oru) 34%, transparent)" />
              <circle cx="9" cy="51" r="3.2" fill={oru} stroke={ebony} strokeOpacity=".4" />
            </>
          )}
        </g>
      ))}
      {[1, 2, 4, 5, 6].map((i) => (
        <g key={i} transform={`translate(${8 + 18 * i} 43)`}>
          <rect y="2" width="11" height="39" rx="2.5" fill={ebony} opacity=".24" />
          <rect width="10" height="39" rx="2" fill={ebony} />
          <rect x="1.5" y="1" width="7" height="34" rx="1" fill={ivory} opacity=".14" />
          <path d="M2 35h6" stroke={ivory} strokeOpacity=".38" />
        </g>
      ))}
      <path d="M13 44h126" stroke={ebony} strokeWidth="3" opacity=".35" />
    </>
  );
}

function ChessSpecimen() {
  const move = "M55 69V57Q55 48 35 33m1 7-1-7 7-1";
  const pawn = "M5 19v-2q0-2 3.5-3.5L10 10a4 4 0 1 1 2 0l1.5 3.5Q17 15 17 17v2Z";
  return (
    <>
      <g transform="translate(32 15)">
        <rect width="88" height="88" rx="8" fill="color-mix(in srgb, var(--specimen-ivory) 82%, var(--specimen-ebony))" />
        <path
          fill="color-mix(in srgb, var(--specimen-ivory) 48%, var(--specimen-ebony))"
          d="M22 0h22v22H22ZM66 0h14a8 8 0 0 1 8 8v14H66ZM0 22h22v22H0ZM44 22h22v22H44ZM22 44h22v22H22ZM66 44h22v22H66ZM0 66h22v22H8a8 8 0 0 1-8-8ZM44 66h22v22H44Z"
        />
        <path d="M44 66h22v22H44Z" fill={oru} opacity=".42" />
        <rect x="22" y="22" width="22" height="22" fill="var(--background)" fillOpacity=".8" />
        <rect x="23" y="23" width="20" height="20" rx="3" fill={oru} fillOpacity=".2" stroke={oru} strokeWidth="1.5" />
        <g fill={ebony} stroke={ivory} strokeWidth=".65" strokeLinejoin="round">
          <path transform="translate(44)" d="M4 3h3.5v3h2V3h3v3h2V3H18v5l-2.6 2 .6 5 2 2v2H4v-2l2-2 .6-5L4 8ZM6 15h10M6.6 10h8.8" />
          <g transform="translate(66)">
            <path d="M10 1h2v2h2v1.7h-2V7h-2V4.7H8V3h2Z" />
            <path d="M11 5Q8 7 9 10C4 5 0 10 5 15l1 1-1 3h12l-1-3 1-1c5-5 1-10-4-5q1-3-2-5ZM6 16q5-2 10 0M11 7v6" />
          </g>
          <path transform="translate(44 22)" d={pawn} />
          <path transform="translate(66 22)" d={pawn} />
        </g>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={move} stroke="var(--background)" strokeOpacity=".72" strokeWidth="5.5" />
          <path d={move} stroke={oru} strokeWidth="3.2" />
        </g>
        <g transform="translate(44 66)" fill={ivory} stroke={ebony} strokeWidth="1.35">
          <path strokeLinejoin="round" d="M5 17q0-3 4-6l1-2-5 3-2-2 4-5V2l3 1.5Q19 3 18 17ZM4 17h15v3H4Z" />
          <circle cx="8.5" cy="6.5" r=".95" fill={ebony} stroke="none" />
          <path d="M12 6q4 2 3 8" fill="none" />
        </g>
      </g>
      <rect x="32" y="15" width="88" height="88" rx="8" fill="none" stroke="var(--border)" />
    </>
  );
}

function MapSpecimen() {
  const ink = "var(--muted-foreground)";
  return (
    <>
      <g fill="none" stroke="currentColor" strokeWidth=".75" opacity=".14">
        {Array.from({ length: 6 }, (_, i) => <path key={`h${i}`} d={`M0 ${9 + i * 20}q76 ${(i - 1) * 3} 152 0`} />)}
        {Array.from({ length: 7 }, (_, i) => <path key={`v${i}`} d={`M${4 + i * 24} 0q0 84 ${(3 - i) * 4} 118`} />)}
      </g>
      <g strokeLinejoin="round">
        <path
          fill={ink} fillOpacity=".2" stroke={ink}
          d="M43 17l5-5 7-2-1 5 4-1 1-4 6 3 7 1 2 3 5 1 6 4 4 1 4 4 2 3 5-1 6 3 5 1 5 4-2 5-4 4-2 8-5 5-6 1-4 4-2 6-5 3-4 2-5-2 3 7-5 4-5 1-1 5-4 2 2 3-5 4 1 5 4 3-9-1-4-5 1-4-3-2 2-7-2-2 3-10 1-13 1-8-10-6-4-8-5-5 2-4-2-2 5-6Z"
        />
        <path
          fill="color-mix(in srgb, var(--specimen-oru) 32%, transparent)" stroke={oru} strokeWidth="1.25"
          d="M93 27l2 3 5-1 6 3 5 1 5 4-2 5-4 4-2 8-5 5-6 1-4 4-2 6-5 3-5-4 5-6-2-4-5-1-1-7-8-3-2-6-7 2-1-3-6-1 3-6 6-2 1-7-3-2 6 1 5-3-2-3 6 1 1 5 6 2 5-1 1-2Z"
        />
        <path d="M58 55l4-11m-7-4-8-7-7-1m24-7-8-2-5 6-4 4m9 67 6-36 4-6 12 1 4 10-5 4m-11-15 3-10m8 11 1-7" stroke={ink} opacity=".65" strokeWidth=".8" fill="none" />
      </g>
      <g transform="translate(94 51)" stroke={oru}>
        <circle r="13" fill="none" opacity=".42" />
        <circle r="8" fill={oru} fillOpacity=".16" />
        <path d="M0 0Q-6-7-6-11a6 6 0 1 1 12 0Q6-7 0 0Z" fill={oru} stroke="var(--background)" strokeWidth="1.2" />
        <circle cy="-11" r="2" fill="var(--background)" stroke="none" />
      </g>
    </>
  );
}

function CodeSpecimen() {
  return (
    <>
      <rect x="8" y="10" width="136" height="98" rx="10" fill="color-mix(in srgb, var(--background) 72%, var(--card))" />
      <g fontFamily="var(--font-mono)" fontSize="12" fill="currentColor">
        <text x="18" y="33"><tspan fill={oru}>fn</tspan> roman(<tspan fill="var(--new)">s</tspan>) {"{"}</text>
        <text x="32" y="51"><tspan fill={oru}>return</tspan> <tspan fill="var(--new)">14</tspan>;</text>
        <text x="18" y="69">{"}"}</text>
      </g>
      <path d="M12 78h128" stroke="var(--phone-rule, var(--et-hairline))" />
      <circle cx="27" cy="93" r="7" fill="var(--review)" />
      <path d="m23.5 93 2.5 2.5 4.5-5" stroke="var(--background)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <text x="41" y="97" fill="var(--review)" fontSize="12" fontWeight="600">4/4 passed</text>
    </>
  );
}

function DrawSpecimen() {
  return (
    <>
      <rect x="34" y="17" width="84" height="84" rx="6" fill="color-mix(in srgb, var(--background) 52%, var(--card))" stroke="currentColor" strokeOpacity=".16" />
      <path d="M76 17v84M34 59h84" stroke="var(--muted-foreground)" strokeDasharray="3 3" opacity=".45" />
      <g fill="currentColor">
        <path d="M71 27q4-2 10 3 2 2 0 6-2 15-1 45 0 9-7 12-3-7-13-12 12 3 13 0 2-26 0-48Z" />
        <path d="M43 50q4 2 18-3l4-2q7 3 6 6l-4 5Q57 76 38 82q15-10 23-30l-12 5q-4 0-6-7Z" />
        <path d="M97 35q6 2 7 8-12 9-22 12 14-13 15-20Z" />
        <path d="M78 42Q91 65 113 75q-8 5-14 4-14-12-21-37Z" />
      </g>
      <circle cx="111" cy="76" r="3.2" fill={oru} stroke="var(--card)" strokeWidth="1.2" />
    </>
  );
}

function CrystalSpecimen() {
  return (
    <>
      <g transform="rotate(-18 76 59)" fill="none" stroke={oru} strokeWidth="1.5">
        <ellipse cx="76" cy="59" rx="66" ry="23" strokeDasharray="4 4" opacity=".6" />
        <path d="M20 47q-10 5-10 12m-4-5 4 6 5-5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g stroke="var(--background)" strokeLinejoin="round">
        <path d="M76 13 39 36 36 77 76 105 116 77 113 36Z" fill="var(--background)" />
        <g fill="currentColor">
          <path d="M76 13 39 36 76 52Z" opacity=".84" />
          <path d="M76 13 76 52 113 36Z" opacity=".53" />
          <path d="M39 36 36 77 55 72Z" opacity=".42" />
          <path d="M39 36 55 72 76 52Z" opacity=".67" />
          <path d="M76 52 55 72 76 105Z" opacity=".32" />
          <path d="M55 72 36 77 76 105Z" opacity=".19" />
          <path d="M76 52 76 105 116 77Z" opacity=".47" />
          <path d="M76 52 116 77 113 36Z" fill={oru} opacity=".74" />
        </g>
      </g>
      <g transform="rotate(-18 76 59)" stroke={oru} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 59a66 23 0 0 0 132 0" stroke="var(--background)" strokeWidth="3.5" opacity=".65" />
        <path d="M10 59a66 23 0 0 0 132 0" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M130 72q12-5 12-13m-5 4 5-5 4 6" strokeWidth="1.7" />
      </g>
    </>
  );
}

const specimens = {
  piano: { key: "home.blank.tilePiano", badge: "Am⁷", Stage: PianoSpecimen },
  chess: { key: "home.blank.tileChess", badge: "Nf7#", Stage: ChessSpecimen },
  map: { key: "home.blank.tileMap", badge: "BRA", Stage: MapSpecimen },
  code: { key: "home.blank.tileCode", badge: "✓ 4/4", Stage: CodeSpecimen },
  draw: { key: "home.blank.tileDraw", badge: "水", Stage: DrawSpecimen },
  "3d": { key: "home.blank.tile3d", badge: "360°", Stage: CrystalSpecimen },
} as const;

export function HomeShowcaseRibbon({
  onLaunch,
  busy,
}: {
  onLaunch(): void;
  busy?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="home-p-specimens" data-home-surface="ribbon" data-no-swipe="">
      {Object.values(specimens).map(({ key, badge, Stage }) => (
        <button type="button" key={key} className="home-p-specimen" data-no-liquid="" disabled={busy} onClick={onLaunch}>
          <span className="home-p-specimen-stage" aria-hidden="true">
            <svg viewBox="0 0 152 118" fill="none">
              <Stage />
            </svg>
          </span>
          <span className="home-p-specimen-meta">
            <strong>{t(key)}</strong>
            <small>{badge}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
