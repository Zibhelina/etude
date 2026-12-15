import { useEffect, useMemo, useRef, useState } from "react";
import { api, type ItemReceipt } from "@/lib/api";
import { DATA_EVENT } from "@/lib/agent";
import { onWindowWake } from "@/lib/focus-wake";
import { receiptGroups } from "@/lib/composer";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { evaluateReceiptCounts, type ReceiptStatus } from "@/lib/study-counts";
import { startBatch } from "@/lib/study-batch";

export function BatchReceipt({ saved, onAddMore, onReviewed }: { saved: ItemReceipt[]; onAddMore(deck: string): void; onReviewed?(): void }) {
  const groups = useMemo(() => receiptGroups(saved), [saved]);
  return <>{groups.map((group) => <Receipt key={`${group.deck}:${group.cardIds[0]}`} {...group} onAddMore={onAddMore} onReviewed={onReviewed} />)}</>;
}

function Receipt({ deck, cardIds, onAddMore, onReviewed }: { deck: string; cardIds: number[]; onAddMore(deck: string): void; onReviewed?(): void }) {
  const { t, fmtNumber } = useI18n();
  const [status, setStatus] = useState<ReceiptStatus | null>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const onReviewedRef = useRef(onReviewed);
  onReviewedRef.current = onReviewed;
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const seq = ++revision;
      api.counts({ deck, allowedCardIds: cardIds }).then((c) => {
        if (revision !== seq) return;
        setFailed(false);
        const next = evaluateReceiptCounts(c);
        setStatus(next);
        if (next.kind === "reviewed") onReviewedRef.current?.();
      }).catch(() => { if (revision === seq) setFailed(true); });
    };
    refresh();
    const offWake = onWindowWake(refresh, { cooldownMs: 1500 });
    window.addEventListener(DATA_EVENT, refresh);
    return () => { revision++; offWake(); window.removeEventListener(DATA_EVENT, refresh); };
  }, [deck, cardIds, retry]);
  if (status?.kind === "reviewed") return null;
  const ready = status?.kind === "ready" ? status.ready : null;
  const n = cardIds.length;
  return <div className="cc-receipt">
    <div role="status"><strong>{t("compose.added", { count: n, n: fmtNumber(n), deck })}</strong>
      {ready !== null && ready < n && <p>{t("reviewGuide.ready", { saved: fmtNumber(n), ready: fmtNumber(ready) })}</p>}
      {ready === 0 && <p>{t("reviewGuide.none")}</p>}
    </div>
    {failed ? <button onClick={() => setRetry(retry + 1)}>{t("compose.retry")}</button>
      : ready !== null && ready > 0 && <button className="cc-primary" onClick={() => {
        try { startBatch(deck, cardIds, false); } catch { setFailed(true); }
      }}>{t("compose.studyThese", { n: fmtNumber(ready), count: ready })}</button>}
    {(failed || ready === 0) && <button onClick={() => navigate(`/deck?name=${encodeURIComponent(deck)}`)}>{t("notes.editor.cards.openDeck")}</button>}
    <button onClick={() => onAddMore(deck)}>{t("compose.moreCards")}</button>
  </div>;
}
