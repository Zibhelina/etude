import { useState } from "react";
import { daysWords } from "@/components/item-memory";
import type { ItemDetail } from "@/lib/api";
import { fmtFixedPercent, fmtNumber, useI18n } from "@/lib/i18n";
import { DAY, decayOf, recallAt } from "./query";

/** The card's FSRS-6 memory: four figures between hairlines, then recall from the last review onwards. */
export function Telemetry({ item }: { item: ItemDetail }) {
  const { t, locale } = useI18n();
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const [face, setFace] = useState(0);
  const card = item.cards[Math.min(face, item.cards.length - 1)];
  if (!card) return null;
  const S = card.stability, R = card.retrievability, studied = card.state !== 0 && card.reps > 0;
  const model = studied && S > 0 && R != null && !!card.last_review;
  const pct = (n: number) => fmtFixedPercent(n, 0);
  const figures: [string, string][] = [
    [model ? daysWords(S) : "—", copy("Stability", t("editor.browse.col.every"))],
    [model ? card.difficulty.toFixed(1) : "—", copy("Difficulty", t("notes.database.initial.difficulty"))],
    [model ? pct(R) : "—", copy("Retrievability", t("editor.browse.col.recall"))],
    [`${fmtNumber(card.reps)} / ${fmtNumber(card.lapses)}`, copy("Reviews / Lapses", `${t("editor.memory.factReviews")} / ${t("editor.browse.col.missed")}`)],
  ];
  let spark = null, note = copy("The memory curve starts after the first review.", t("editor.memory.notStudiedYet"));
  if (studied && !model) note = t("editor.memory.customSchedulerExplain");
  if (model) {
    const elapsed = Math.max(0, (Date.now() - new Date(card.last_review!).getTime()) / DAY), decay = decayOf(S, elapsed, R);
    const span = Math.max(S * 2, elapsed * 1.3), floor = Math.min(0.8, recallAt(span, S, decay) - 0.02);
    const y = (r: number) => ((1 - r) / (1 - floor)) * 48 + 4;
    const line = Array.from({ length: 49 }, (_, i) => `${i ? "L" : "M"}${((400 * i) / 48).toFixed(1)} ${y(recallAt((span * i) / 48, S, decay)).toFixed(2)}`).join("");
    const left = S - elapsed, wait = daysWords(Math.abs(left));
    note = card.suspended ? t("editor.memory.suspendedLabel")
      : left >= 0 ? copy(`Falls to 90% in ${wait}.`, `90% · ${t("editor.time.inLower", { duration: wait })}`) : copy(`Passed 90% ${wait} ago.`, `90% · ${t("editor.time.late", { duration: wait })}`);
    spark = (
      <div className="bu-spark" role="img" aria-label={`${t("editor.browse.col.recall")} ${pct(R)}. ${note}`}>
        <svg viewBox="0 0 400 56" preserveAspectRatio="none" aria-hidden>
          <path className="is-fill" d={`${line}L400 56L0 56Z`} /><path className="is-target" d={`M0 ${y(0.9).toFixed(2)}H400`} /><path className="is-line" d={line} />
        </svg>
        <i style={{ left: `${(elapsed / span) * 100}%`, top: `${(y(R) / 56) * 100}%` }} />
      </div>
    );
  }
  return (
    <section className="bu-memory" aria-label={t("editor.item.tabMemory")}>
      {item.cards.length > 1 && (
        <div className="bu-faces" role="group" aria-label={t("editor.browse.col.card")}>
          {item.cards.map((c, i) => <button key={c.id} type="button" aria-pressed={c === card} onClick={() => setFace(i)}>{c.face || fmtNumber(i + 1)}</button>)}
        </div>
      )}
      <div className="bu-figures">{figures.map(([value, label]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
      {spark}
      <p className="bu-note">{model && <b>{copy(`${pct(R)} now.`, pct(R))} </b>}{note}</p>
    </section>
  );
}
