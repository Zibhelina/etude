import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

interface IpPreset {
  id: string;
  label: string;
  ip: string;
  octets: [number, number, number, number];
  hintPrefix: number;
}

interface RouteEntry {
  id: string;
  prefixStr: string;
  octets: [number, number, number, number];
  prefixLen: number;
  iface: string;
  nextHop: string;
}

const IP_PRESETS: IpPreset[] = [
  { id: "lab", label: "200.23.18.42", ip: "200.23.18.42", octets: [200, 23, 18, 42], hintPrefix: 27 },
  { id: "campus", label: "200.23.19.120", ip: "200.23.19.120", octets: [200, 23, 19, 120], hintPrefix: 23 },
  { id: "isp", label: "200.23.26.9", ip: "200.23.26.9", octets: [200, 23, 26, 9], hintPrefix: 20 },
  { id: "peer", label: "198.51.100.77", ip: "198.51.100.77", octets: [198, 51, 100, 77], hintPrefix: 24 },
  { id: "default", label: "93.184.216.34", ip: "93.184.216.34", octets: [93, 184, 216, 34], hintPrefix: 16 },
];

const ROUTING_TABLE: RouteEntry[] = [
  { id: "r-isp", prefixStr: "200.23.16.0/20", octets: [200, 23, 16, 0], prefixLen: 20, iface: "Link 0", nextHop: "Regional ISP" },
  { id: "r-campus", prefixStr: "200.23.18.0/23", octets: [200, 23, 18, 0], prefixLen: 23, iface: "Link 1", nextHop: "Campus Core" },
  { id: "r-lab", prefixStr: "200.23.18.32/27", octets: [200, 23, 18, 32], prefixLen: 27, iface: "Link 2", nextHop: "CS Dept Lab" },
  { id: "r-peer", prefixStr: "198.51.100.0/24", octets: [198, 51, 100, 0], prefixLen: 24, iface: "Link 3", nextHop: "Cloud Peer" },
  { id: "r-def", prefixStr: "0.0.0.0/0", octets: [0, 0, 0, 0], prefixLen: 0, iface: "Link 4", nextHop: "Default Gateway" },
];

function octetsToInt(o: [number, number, number, number]): number {
  return (((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0);
}

function intToIp(n: number): string {
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function prefixToMask(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return ((~0 << (32 - prefix)) >>> 0);
}

function toBits32(n: number): string {
  return (n >>> 0).toString(2).padStart(32, "0");
}

function bitCellX(bitIndex: number): number {
  const col = bitIndex % 16;
  const octetGap = col >= 8 ? 36 : 0;
  return 26 + col * 32 + octetGap;
}

export function NetCidrRoutingLabWidget({ config }: WidgetProps) {
  const { fmtNumber } = useI18n();
  const initPrefix = typeof config?.defaultPrefix === "number" ? clamp(config.defaultPrefix, 8, 30) : 23;
  const [presetId, setPresetId] = useState<string>(IP_PRESETS[0].id);
  const [prefix, setPrefix] = useState<number>(initPrefix);

  const preset = IP_PRESETS.find((p) => p.id === presetId) ?? IP_PRESETS[0];
  const ipInt = useMemo(() => octetsToInt(preset.octets), [preset]);
  const maskInt = useMemo(() => prefixToMask(prefix), [prefix]);
  const networkInt = (ipInt & maskInt) >>> 0;
  const hostBits = 32 - prefix;
  const hostMask = (~maskInt) >>> 0;
  const broadcastInt = (networkInt | hostMask) >>> 0;
  const firstUsableInt = (networkInt + 1) >>> 0;
  const lastUsableInt = (broadcastInt - 1) >>> 0;
  const totalAddrs = 2 ** hostBits;
  const usableHosts = Math.max(0, totalAddrs - 2);

  const ipBits = useMemo(() => toBits32(ipInt), [ipInt]);
  const maskBits = useMemo(() => toBits32(maskInt), [maskInt]);

  const lpmRows = useMemo(() => {
    const evaluated = ROUTING_TABLE.map((entry) => {
      const rInt = octetsToInt(entry.octets);
      const rMask = prefixToMask(entry.prefixLen);
      const matched = entry.prefixLen === 0 || ((ipInt & rMask) >>> 0) === ((rInt & rMask) >>> 0);
      return { ...entry, matched };
    });
    let bestLen = -1;
    let winnerId = "";
    for (const row of evaluated) {
      if (row.matched && row.prefixLen > bestLen) {
        bestLen = row.prefixLen;
        winnerId = row.id;
      }
    }
    return { rows: evaluated, winnerId };
  }, [ipInt]);

  const winner = lpmRows.rows.find((r) => r.id === lpmRows.winnerId) ?? lpmRows.rows[lpmRows.rows.length - 1];
  const matchCount = lpmRows.rows.filter((r) => r.matched).length;

  // Compute exact vertical CIDR divider coordinate at bit boundary `prefix`
  const prevIdx = prefix - 1;
  const cutRow = prevIdx < 16 ? 0 : 1;
  const cutCol = prevIdx % 16;
  const cutX = cutCol === 7 ? bitCellX(prevIdx) + 30 + 18 : bitCellX(prevIdx) + 31;
  const cutBoxY = cutRow === 0 ? 26 : 116;
  const cutPillX = clamp(cutX, 26, 574);

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Destination IPv4 presets">
          {IP_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="cw-btn"
              style={{ minHeight: 44, fontFamily: "var(--font-mono)" }}
              aria-pressed={p.id === preset.id}
              onClick={() => setPresetId(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {winner.prefixLen >= 8 && (
          <button
            type="button"
            className="cw-btn"
            style={{ minHeight: 44 }}
            onClick={() => setPrefix(clamp(winner.prefixLen, 8, 30))}
          >
            Inspect winning /{winner.prefixLen}
          </button>
        )}
      </div>

      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">
            CIDR prefix length <CourseMath tex={`/${prefix}`} /> ({prefix} network bits · {hostBits} host bits)
          </span>
          <span className="cw-control-val" style={{ fontFamily: "var(--font-mono)" }}>
            Mask {intToIp(maskInt)}
          </span>
        </div>
        <input
          type="range"
          className="cw-slider"
          style={{ minHeight: 44 }}
          min={8}
          max={30}
          step={1}
          value={prefix}
          aria-label="CIDR prefix length from /8 to /30"
          onChange={(e) => setPrefix(Number(e.target.value))}
        />
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 600 206" className="cw-svg" role="img" aria-label={`32-bit CIDR bit mask for ${preset.ip}/${prefix}`}>
          {[0, 1, 2, 3].map((octIdx) => {
            const row = octIdx < 2 ? 0 : 1;
            const startBit = octIdx * 8;
            const headerY = row === 0 ? 18 : 108;
            const boxY = row === 0 ? 26 : 116;
            const maskY = row === 0 ? 66 : 156;
            const xStart = bitCellX(startBit);
            return (
              <g key={octIdx}>
                <text x={xStart} y={headerY} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
                  Octet {octIdx + 1} (bits {startBit + 1}–{startBit + 8})
                </text>
                <text x={xStart + 254} y={headerY} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 11.5, fontWeight: 600 }}>
                  {preset.octets[octIdx]}
                </text>
                {Array.from({ length: 8 }, (_, k) => {
                  const bitIdx = startBit + k;
                  const x = bitCellX(bitIdx);
                  const isNet = bitIdx < prefix;
                  const bitChar = ipBits[bitIdx];
                  const maskChar = maskBits[bitIdx];
                  return (
                    <g key={bitIdx}>
                      <rect
                        x={x}
                        y={boxY}
                        width={30}
                        height={26}
                        rx={3}
                        fill={isNet ? "var(--cw-accent)" : "color-mix(in oklab, var(--cw-contrast) 16%, var(--card))"}
                        stroke={isNet ? "var(--cw-accent)" : "var(--cw-contrast)"}
                        strokeWidth={1.2}
                      />
                      <text
                        x={x + 15}
                        y={boxY + 17.5}
                        textAnchor="middle"
                        className="cw-svg-label"
                        style={{
                          fill: isNet ? "var(--card)" : "var(--foreground)",
                          fontFamily: "var(--font-mono)",
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                      >
                        {bitChar}
                      </text>
                      <text
                        x={x + 15}
                        y={maskY}
                        textAnchor="middle"
                        className="cw-svg-tick"
                        style={{
                          fill: isNet ? "var(--cw-accent)" : "var(--muted-foreground)",
                          fontFamily: "var(--font-mono)",
                          fontSize: 10.5,
                        }}
                      >
                        {maskChar}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Crisp CIDR prefix boundary divider */}
          <line x1={cutX} x2={cutX} y1={cutBoxY - 3} y2={cutBoxY + 46} stroke="var(--foreground)" strokeWidth={2.4} />
          <rect x={cutPillX - 18} y={cutBoxY + 46} width={36} height={15} rx={3} fill="var(--foreground)" />
          <text
            x={cutPillX}
            y={cutBoxY + 57}
            textAnchor="middle"
            className="cw-svg-tag"
            style={{ fill: "var(--card)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}
          >
            /{prefix}
          </text>

          {/* Compact legend */}
          <rect x={26} y={185} width={11} height={11} rx={2} fill="var(--cw-accent)" />
          <text x={42} y={194.5} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 11 }}>
            Network prefix ({prefix} bits, mask=1)
          </text>
          <rect x={294} y={185} width={11} height={11} rx={2} fill="color-mix(in oklab, var(--cw-contrast) 16%, var(--card))" stroke="var(--cw-contrast)" strokeWidth={1.2} />
          <text x={310} y={194.5} className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 11 }}>
            Host suffix ({hostBits} bits, mask=0)
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Subnet &amp; Broadcast</span>
          <span className="cw-metric-v cw-accent" style={{ fontFamily: "var(--font-mono)" }}>
            {intToIp(networkInt)}/{prefix} · {intToIp(broadcastInt)}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Usable host bounds</span>
          <span className="cw-metric-v" style={{ fontFamily: "var(--font-mono)" }}>
            {intToIp(firstUsableInt)} – {intToIp(lastUsableInt)}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Usable hosts <CourseMath tex={`2^{${hostBits}} - 2`} /></span>
          <span className="cw-metric-v cw-contrast">{fmtNumber(usableHosts)}</span>
        </div>
      </div>

      {/* Longest-Prefix-Match Router Forwarding Table */}
      <div style={{ borderTop: "1px solid var(--cw-hairline)", paddingTop: 10 }}>
        <div className="cw-row-between" style={{ marginBottom: 8 }}>
          <span className="cw-control-label" style={{ fontWeight: 600, color: "var(--foreground)" }}>
            Router Forwarding Table (LPM lookup for {preset.ip})
          </span>
          <span className="cw-metric-k">
            {matchCount} matching {matchCount === 1 ? "entry" : "entries"} → longest wins: <strong>{winner.iface}</strong>
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          {lpmRows.rows.map((row) => {
            const isWin = row.id === lpmRows.winnerId;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => {
                  if (row.prefixLen >= 8) setPrefix(clamp(row.prefixLen, 8, 30));
                }}
                style={{
                  appearance: "none",
                  border: 0,
                  borderTop: "1px solid var(--cw-hairline)",
                  background: isWin ? "var(--cw-accent-soft)" : "transparent",
                  color: "var(--foreground)",
                  minHeight: 44,
                  padding: "7px 8px",
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "4px 12px",
                  textAlign: "left",
                  cursor: row.prefixLen >= 8 ? "pointer" : "default",
                  fontFamily: "inherit",
                  fontSize: 12.5,
                }}
                aria-label={`Route ${row.prefixStr} via ${row.iface} ${row.nextHop}, ${isWin ? "winning longest prefix match" : row.matched ? "shorter match" : "no match"}`}
              >
                <span style={{ fontFamily: "var(--font-mono)", fontWeight: isWin ? 700 : 500, minWidth: 138 }}>
                  {row.prefixStr}
                </span>
                <span style={{ color: "var(--muted-foreground)", flex: "1 1 130px" }}>
                  {row.iface} · {row.nextHop}
                </span>
                <span
                  style={{
                    fontWeight: isWin ? 700 : 500,
                    color: isWin ? "var(--cw-positive)" : row.matched ? "var(--cw-contrast)" : "var(--muted-foreground)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {isWin ? `✓ LPM WINNER (/${row.prefixLen})` : row.matched ? `Match (/${row.prefixLen}, shorter)` : "No match"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="cw-note">
        Bitwise AND (`IP &amp; Mask`) zeroes all {hostBits} host bits to yield the subnet base {intToIp(networkInt)}; setting them to 1 gives broadcast {intToIp(broadcastInt)}. When multiple routes match, TCAM hardware always picks the longest prefix ({winner.prefixStr}).
      </p>
    </div>
  );
}
