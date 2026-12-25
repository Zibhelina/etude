import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, ShieldAlert, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

interface ActionOpt { id: string; label: string; correct: boolean; }

interface IncidentCase {
  id: string;
  title: string;
  metricLabel: string;
  unit: string;
  yMax: number;
  sloLimit: number;
  crisisKpi: string;
  fixedKpi: string;
  failedKpi: string;
  crisisSeries: number[];
  recoverSeries: number[];
  worsenSeries: number[];
  promptMd: string;
  choices: ActionOpt[];
  explanation: string;
}

const INCIDENTS: IncidentCase[] = [
  {
    id: "retry-storm", title: "Incident 1 · Metastable Retry Storm", metricLabel: "API p99 Latency", unit: "ms",
    yMax: 4500, sloLimit: 400, crisisKpi: "p99 4200 ms · 71% err", fixedKpi: "p99 180 ms · 0.2% err", failedKpi: "p99 4480 ms · 94% err",
    crisisSeries: [140, 150, 160, 210, 680, 1450, 2400, 3200, 3700, 3950, 4100, 4180, 4210, 4200],
    recoverSeries: [4200, 2900, 1650, 820, 410, 240, 190, 180],
    worsenSeries: [4200, 4320, 4410, 4460, 4480, 4490, 4480, 4490],
    promptMd: "A 5-second database hiccup ended **2 minutes ago**, yet API load stays pinned at **$3.8\\times$** normal and queues stay full because clients immediately retry timed-out calls. Stabilize the cluster:",
    choices: [
      { id: "a", label: "Shorten client RPC timeouts from 500 ms to 100 ms to fail faster", correct: false },
      { id: "b", label: "Enable exponential backoff with jitter, retry budgets, and edge load shedding", correct: true },
      { id: "c", label: "Double client max-retry counts so every request eventually succeeds", correct: false },
      { id: "d", label: "Restart all API pods simultaneously to flush in-memory queues", correct: false },
    ],
    explanation: "Tighter timeouts or extra retries **amplify** the positive feedback loop. **Jittered exponential backoff + client retry budgets + server load shedding** break the metastable cycle so queues drain cleanly.",
  },
  {
    id: "cache-stampede", title: "Incident 2 · Cache Stampede (Thundering Herd)", metricLabel: "Primary DB CPU", unit: "%",
    yMax: 100, sloLimit: 70, crisisKpi: "DB CPU 99% · 400 dup SQL", fixedKpi: "DB CPU 24% · 1 SQL/key", failedKpi: "DB CPU 100% · OOM crash",
    crisisSeries: [22, 24, 23, 25, 24, 26, 88, 96, 98, 99, 99, 98, 99, 99],
    recoverSeries: [99, 76, 52, 34, 27, 25, 24, 24],
    worsenSeries: [99, 100, 100, 100, 100, 100, 100, 100],
    promptMd: "A hot homepage Redis key (`TTL = 60 s`) expired simultaneously across **400** app servers. All 400 pods missed cache and fired identical expensive SQL joins at the primary database at once:",
    choices: [
      { id: "a", label: "Flush the entire Redis cluster to reset key expiration timers", correct: false },
      { id: "b", label: "Lower the hot key TTL from 60 s to 5 s for fresher reads", correct: false },
      { id: "c", label: "Add request coalescing (singleflight) and probabilistic early TTL jitter", correct: true },
      { id: "d", label: "Disable Redis caching and route all homepage traffic to the DB", correct: false },
    ],
    explanation: "**Request coalescing (singleflight)** collapses 400 concurrent misses into **1** upstream DB query while sharing its result, and **probabilistic early expiration / TTL jitter** stops hot keys from expiring in lockstep.",
  },
  {
    id: "split-brain", title: "Incident 3 · Split-Brain Zombie Leader", metricLabel: "Corrupted Writes / s", unit: "/s",
    yMax: 120, sloLimit: 5, crisisKpi: "94 stale writes/s", fixedKpi: "0 stale writes/s (fenced)", failedKpi: "118 stale writes/s",
    crisisSeries: [0, 0, 0, 0, 0, 0, 18, 46, 72, 85, 91, 94, 93, 94],
    recoverSeries: [94, 42, 8, 0, 0, 0, 0, 0],
    worsenSeries: [94, 104, 112, 116, 118, 118, 119, 118],
    promptMd: "Old primary **DB-1 (epoch 41)** froze in an 18-second GC pause; Raft promoted **DB-2 (epoch 42)**. Now **DB-1** has woken up and is still issuing stale writes to shared block storage:",
    choices: [
      { id: "a", label: "Require monotonic fencing tokens (epoch 42) validated at the storage layer", correct: true },
      { id: "b", label: "Trust DB-1's local wall-clock lease timer to self-expire before writing", correct: false },
      { id: "c", label: "Run NTP sync on DB-1 so both leaders share identical timestamps", correct: false },
      { id: "d", label: "Allow both primaries to write and merge disk blocks asynchronously", correct: false },
    ],
    explanation: "A paused process cannot safely check its own lease across a stop-the-world GC pause. **Monotonic fencing tokens** validated by storage guarantee that once epoch $42$ arrives, every delayed epoch-$41$ write is rejected.",
  },
  {
    id: "hot-shard", title: "Incident 4 · Celebrity Hot Shard", metricLabel: "Hottest Shard CPU", unit: "%",
    yMax: 100, sloLimit: 70, crisisKpi: "Shard 3: 99% · Avg: 22%", fixedKpi: "Max Shard: 31% · Balanced", failedKpi: "Shard 3: 100% · Throttled",
    crisisSeries: [14, 16, 15, 22, 48, 79, 94, 98, 99, 99, 98, 99, 99, 99],
    recoverSeries: [99, 74, 53, 38, 33, 31, 31, 31],
    worsenSeries: [99, 99, 100, 100, 100, 100, 100, 100],
    promptMd: "Consistent hashing with **128 virtual nodes** spreads keys uniformly across 8 shards, yet **Shard 3** is pegged at **$99\\%$ CPU** while the other 7 sit at **$11\\%$** because one viral account gets 250k writes/s:",
    choices: [
      { id: "a", label: "Increase virtual nodes per shard from 128 to 2048", correct: false },
      { id: "b", label: "Add 8 more physical shards to the consistent hash ring", correct: false },
      { id: "c", label: "Salt the hot key (account:0..k) to scatter writes and merge on read", correct: true },
      { id: "d", label: "Switch from consistent hashing to hash(key) mod 8", correct: false },
    ],
    explanation: "No hash function or vnode count can split a **single hot key** — all traffic for `account` still hashes to one shard. **Key salting** (`account:0..k`) fans writes across $k$ shards at the cost of reading $k$ buckets for hot accounts.",
  },
  {
    id: "poison-pill", title: "Incident 5 · Poison-Pill Consumer Loop", metricLabel: "Partition 4 Consumer Lag", unit: "k msg",
    yMax: 240, sloLimit: 20, crisisKpi: "Lag 195k · Crash Loop", fixedKpi: "Lag 0.4k · 1 msg in DLQ", failedKpi: "Lag 238k · Stalled",
    crisisSeries: [2, 3, 2, 12, 28, 49, 71, 94, 118, 140, 160, 174, 186, 195],
    recoverSeries: [195, 148, 96, 48, 18, 5, 1, 0.4],
    worsenSeries: [195, 206, 215, 222, 228, 233, 236, 238],
    promptMd: "Kafka **Partition 4** lag grows linearly while Partitions 0–3 sit at zero lag. One malformed JSON payload crashes the consumer **before** committing its offset, triggering endless rebalances:",
    choices: [
      { id: "a", label: "Scale the consumer group from 5 to 20 workers", correct: false },
      { id: "b", label: "Route failing records to a Dead-Letter Queue (DLQ) after bounded retries and advance offset", correct: true },
      { id: "c", label: "Disable offset commits so messages are reprocessed from offset 0", correct: false },
      { id: "d", label: "Increase Kafka broker disk retention from 7 days to 30 days", correct: false },
    ],
    explanation: "Extra workers sit idle once workers exceed partitions, and the poison record crashes every assignee. Routing persistently failing messages to a **Dead-Letter Queue (DLQ)** after bounded retries unblocks the partition immediately.",
  },
  {
    id: "control-plane", title: "Incident 6 · Control-Plane Outage", metricLabel: "Data-Plane Error Rate", unit: "%",
    yMax: 100, sloLimit: 1, crisisKpi: "Config 503 · Fail-open risk", fixedKpi: "Data Plane: 0.1% err", failedKpi: "Data Plane: 98% err",
    crisisSeries: [0.1, 0.1, 0.2, 0.1, 0.2, 12, 38, 62, 74, 80, 82, 84, 85, 86],
    recoverSeries: [86, 44, 14, 2.5, 0.5, 0.2, 0.1, 0.1],
    worsenSeries: [86, 91, 94, 96, 97, 98, 98, 98],
    promptMd: "Your cluster's **Control Plane** (service discovery & routing config API) crashed during a region failover, and data-plane proxies are failing customer requests because they poll the control plane synchronously:",
    choices: [
      { id: "a", label: "Block all data-plane traffic until the control plane restarts cleanly", correct: false },
      { id: "b", label: "Clear every proxy's local routing cache so no stale endpoints remain", correct: false },
      { id: "c", label: "Reboot the data-plane fleet to re-bootstrap against the control plane", correct: false },
      { id: "d", label: "Static stability: serve from cached last-known-good routing state asynchronously", correct: true },
    ],
    explanation: "**Static stability** decouples data-plane availability from the control plane: proxies keep serving traffic from their cached last-known-good state and apply config updates asynchronously once the control plane recovers.",
  },
];

const TAP = { minHeight: 44 };

function buildLine(vals: number[], startX: number, vp: PlotViewport): string {
  const { toX, toY } = makeProjector(vp);
  return vals.map((v, i) => `${i === 0 ? "M" : "L"}${toX(startX + i).toFixed(1)},${toY(Math.min(vp.yMax, Math.max(vp.yMin, v))).toFixed(1)}`).join(" ");
}

export function DistOutageCommanderGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [sloBudget, setSloBudget] = useState(100);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const cur = INCIDENTS[roundIdx];
  const maxScore = INCIDENTS.length;
  const vp: PlotViewport = useMemo(
    () => ({ width: 520, height: 176, padL: 48, padR: 16, padT: 26, padB: 28, xMin: 0, xMax: 20, yMin: 0, yMax: cur.yMax }),
    [cur.yMax],
  );
  const proj = makeProjector(vp);
  const crisisPath = useMemo(() => buildLine(cur.crisisSeries, 0, vp), [cur.crisisSeries, vp]);
  const postPath = useMemo(
    () => (submitted ? buildLine(submitted.correct ? cur.recoverSeries : cur.worsenSeries, 13, vp) : ""),
    [submitted, cur.recoverSeries, cur.worsenSeries, vp],
  );

  const pickAction = (opt: ActionOpt) => {
    if (submitted) return;
    setPickedId(opt.id);
    setSubmitted({ correct: opt.correct });
    if (opt.correct) { setScore((s) => s + 1); setStreak((st) => st + 1); }
    else { setStreak(0); setSloBudget((b) => Math.max(0, b - 20)); }
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else { setRoundIdx((i) => i + 1); setPickedId(null); setSubmitted(null); }
  };

  const nowX = proj.toX(13);
  const sloY = proj.toY(cur.sloLimit);
  const statusKpi = !submitted ? cur.crisisKpi : submitted.correct ? cur.fixedKpi : cur.failedKpi;

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Distributed Systems Mini-Game · Outage Commander</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Incident {roundIdx + 1} / {maxScore}</span>}
          <span className={`cb-pill cb-tabular ${sloBudget >= 60 ? "cb-pill-teal" : "cb-pill-warn"}`}>
            <ShieldAlert size={12} aria-hidden />
            <span>SLO Budget {sloBudget}%</span>
          </span>
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary={`Final SLO error budget remaining: ${sloBudget}%. You stabilized retry storms, cache stampedes, zombie leaders, hot shards, poison pills, and control-plane failures.`}
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setSloBudget(100); setPickedId(null); setSubmitted(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{cur.title}</span>
            <span className={`cb-pill cb-tabular ${submitted && submitted.correct ? "cb-pill-success" : "cb-pill-warn"}`}>{statusKpi}</span>
          </div>

          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 520 198" role="img" aria-label={`Live incident telemetry for ${cur.title}`}>
              <text x={vp.padL} y={16} fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>{cur.metricLabel} ({cur.unit})</text>
              <text x={vp.width - vp.padR} y={16} textAnchor="end" fontSize="11" fontWeight={600} style={{ fill: !submitted ? "var(--cb-rose)" : submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)" }}>
                {!submitted ? "LIVE ALERT · MITIGATE" : submitted.correct ? "STABILIZED IN SLO" : "CASCADE WORSENED (−20% SLO)"}
              </text>

              <rect x={nowX} y={vp.padT} width={vp.width - vp.padR - nowX} height={vp.height - vp.padT - vp.padB} fill={submitted ? (submitted.correct ? "var(--cb-sage-soft)" : "var(--cb-rose-soft)") : "color-mix(in oklab, var(--foreground) 4%, transparent)"} />

              {[0, 0.5, 1].map((frac) => {
                const v = cur.yMax * frac;
                const py = proj.toY(v);
                return (
                  <g key={`gy-${frac}`}>
                    <line x1={vp.padL} x2={vp.width - vp.padR} y1={py} y2={py} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" strokeWidth={1} />
                    <text x={vp.padL - 6} y={py + 3.5} textAnchor="end" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>{Math.round(v)}</text>
                  </g>
                );
              })}

              <line x1={vp.padL} x2={vp.width - vp.padR} y1={sloY} y2={sloY} stroke="var(--cb-teal)" strokeWidth={1.3} strokeDasharray="5 4" />
              <text x={vp.padL + 5} y={Math.max(vp.padT + 11, sloY - 4)} fontSize="10" fontWeight={600} style={{ fill: "var(--cb-teal)" }}>SLO ≤ {cur.sloLimit}{cur.unit}</text>
              <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="none" stroke="var(--border)" strokeWidth={1} />
              <line x1={nowX} x2={nowX} y1={vp.padT} y2={vp.height - vp.padB} stroke="var(--muted-foreground)" strokeWidth={1.2} strokeDasharray="3 3" />
              <text x={nowX} y={vp.height - 10} textAnchor="middle" fontSize="10" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>Intervention</text>
              <text x={vp.padL} y={vp.height - 10} fontSize="10" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>T−2m</text>
              <text x={vp.width - vp.padR} y={vp.height - 10} textAnchor="end" fontSize="10" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>T+1m</text>

              <path d={crisisPath} fill="none" stroke="var(--cb-rose)" strokeWidth={2.3} strokeLinejoin="round" />
              {submitted && <path d={postPath} fill="none" stroke={submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)"} strokeWidth={2.6} strokeLinejoin="round" />}
              <circle cx={nowX} cy={proj.toY(cur.crisisSeries[cur.crisisSeries.length - 1])} r={4.5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.5} />

              <text x={vp.padL} y={191} fontSize="10.5" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>Monthly SLO Budget</text>
              <rect x={166} y={182} width={296} height={10} rx={0} fill="var(--muted)" stroke="var(--border)" strokeWidth={1} />
              <rect x={166} y={182} width={(sloBudget / 100) * 296} height={10} rx={0} fill={sloBudget >= 60 ? "var(--cb-sage)" : sloBudget >= 40 ? "var(--cb-amber)" : "var(--cb-rose)"} />
              <text x={504} y={191} textAnchor="end" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight={600} style={{ fill: "var(--foreground)" }}>{sloBudget}%</text>
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{cur.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="Incident mitigation options">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => pickAction(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body">{ch.label}</span>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Report" : "Next Incident"}</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
