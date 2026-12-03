// What the collection keeps until you decide: cards a type no longer makes, media nothing names.
import { useCallback, useState } from "react";
import { Loader2, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api, type CleanupReport } from "@/lib/api";
import { navigate } from "@/lib/router";
import { serverless } from "@/lib/native";
import { Block, Section } from "@/components/settings-ui";
import { fmtFixed, fmtNumber, useI18n } from "@/lib/i18n";
import { useReportTypeLabel } from "@/lib/report-type-label";

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${fmtFixed(n / 1024, 0)} KB` : `${fmtFixed(n / 1024 / 1024, 1)} MB`);

/** Leftover cards to delete: every one, or one type's face. */
type CardTarget = { type?: string; face?: string; label?: string; cards: number; reviews: number };

export function CleanupSection() {
  const { t } = useI18n();
  const typeLabel = useReportTypeLabel();
  const [report, setReport] = useState<CleanupReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ cards: CardTarget } | { media: true } | null>(null);
  const [busy, setBusy] = useState(false);
  // Checking reads every item and the whole media folder, which takes a while on a big collection, so
  // it runs when asked rather than each time Settings opens.
  const [asked, setAsked] = useState(false);

  const load = useCallback(() => {
    setAsked(true);
    setError(null);
    api.cleanup().then(setReport, (e) => setError((e as Error).message));
  }, []);

  const remove = async (what: NonNullable<typeof confirm>) => {
    setBusy(true);
    try {
      if ("cards" in what) {
        const r = await api.deleteLeftoverCards({ type: what.cards.type, face: what.cards.face });
        toast.success(t("settings.cleanup.deletedCards", { count: r.cards, n: fmtNumber(r.cards) }));
      } else {
        const r = await api.deleteUnusedMedia();
        toast.success(t("settings.cleanup.deletedFiles", { count: r.files, n: fmtNumber(r.files), size: size(r.bytes) }));
      }
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const left = report?.leftover;
  const media = report?.media;
  const target = confirm && "cards" in confirm ? confirm.cards : null;
  const checking = !asked
    ? <p className="text-sm text-muted-foreground">{t("settings.cleanup.notCheckedYet")}</p>
    : !report && !error && <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t("settings.common.checking")}</span>;
  const deleteButton = (label: string, n: number | undefined, onClick: () => void) => (
    <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!n || busy} onClick={onClick}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}{label}
    </Button>
  );

  return (
    <Section id="cleanup" title={t("settings.cleanup.title")} description={serverless() ? t("settings.cleanup.descriptionServerless") : t("settings.cleanup.descriptionLocal")}>
      <Block
        title={t("settings.cleanup.leftover.title")}
        description={t("settings.cleanup.leftover.description")}
        stackAside
        aside={
          !asked ? (
            <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={load}>
              <Search className="size-4" />
              {t("settings.cleanup.checkNow")}
            </Button>
          ) : (
            left && deleteButton(left.faces.length > 1 ? t("settings.cleanup.deleteAll") : t("settings.common.delete"), left.cards, () => setConfirm({ cards: left }))
          )
        }
      >
        {error && <p className="text-sm text-destructive">{error}</p>}
        {checking}
        {left && (left.cards ? (
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {left.faces.map((f) => {
              const name = typeLabel(f.type, f.typeName);
              const cardsText = t("settings.cleanup.countCards", { count: f.cards, n: fmtNumber(f.cards) });
              const reviewsText = f.reviews ? t("settings.cleanup.countReviews", { count: f.reviews, n: fmtNumber(f.reviews) }) : "";
              return (
                <li key={`${f.type}/${f.face}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                    <span>{name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{f.face}</span>
                    <span className="tabular text-muted-foreground">
                      {f.reviews ? t("settings.cleanup.faceMetaWithReviews", { cards: cardsText, reviews: reviewsText }) : t("settings.cleanup.faceMeta", { cards: cardsText })}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <Button variant="ghost" size="sm" className="h-8" onClick={() => navigate(`/browse?q=${encodeURIComponent(`is:leftover type:${f.type} face:${f.face}`)}`)}>{t("settings.cleanup.view")}</Button>
                    {left.faces.length > 1 && (
                      <Button variant="ghost" size="sm" className="h-8" disabled={busy} onClick={() => setConfirm({ cards: { type: f.type, face: f.face, label: `${name}, ${f.face}`, cards: f.cards, reviews: f.reviews } })}>{t("settings.common.delete")}</Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("settings.cleanup.none")}</p>)}
      </Block>
      <Block
        title={t("settings.cleanup.media.title")}
        description={t("settings.cleanup.media.description")}
        stackAside
        aside={media && deleteButton(t("settings.common.delete"), media.count, () => setConfirm({ media: true }))}
      >
        {checking}
        {media && (media.count ? (
          <details className="text-sm">
            <summary className="cursor-pointer tabular">{t("settings.cleanup.mediaSummary", { count: media.count, n: fmtNumber(media.count), size: size(media.bytes) })}</summary>
            <ul className="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto">
              {media.files.map((f) => (
                <li key={f.path} className="flex gap-3">
                  <span className="min-w-0 flex-1 break-all font-mono text-xs">{f.path}</span>
                  <span className="tabular shrink-0 text-xs text-muted-foreground">{size(f.bytes)}</span>
                </li>
              ))}
              {media.count > media.files.length && (
                <li className="text-xs text-muted-foreground">
                  {t("settings.cleanup.moreFiles", { count: media.count - media.files.length, n: fmtNumber(media.count - media.files.length) })}
                </li>
              )}
            </ul>
          </details>
        ) : <p className="text-sm text-muted-foreground">{t("settings.cleanup.none")}</p>)}
      </Block>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {target
                ? target.label
                  ? t("settings.cleanup.confirmCardsTitleLabel", { count: target.cards, n: fmtNumber(target.cards), label: target.label })
                  : t("settings.cleanup.confirmCardsTitle", { count: target.cards, n: fmtNumber(target.cards) })
                : t("settings.cleanup.confirmMediaTitle", { count: media?.count ?? 0, n: fmtNumber(media?.count ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {target
                ? !target.reviews
                  ? t("settings.cleanup.confirmNoHistory", { count: target.cards })
                  : t("settings.cleanup.confirmWithHistory", {
                      count: target.cards,
                      reviews: t("settings.cleanup.countReviews", { count: target.reviews, n: fmtNumber(target.reviews) }),
                    })
                : t("settings.cleanup.confirmMediaDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("settings.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirm && remove(confirm)}>{t("settings.common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
