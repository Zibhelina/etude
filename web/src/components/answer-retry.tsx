import { useI18n } from "@/lib/i18n";

export function AnswerRetry({ hint }: { hint: string }) {
  const { t } = useI18n();
  return (
    <div role="status" className="st-rise rounded-2xl bg-muted px-4 py-3 text-[15px] leading-relaxed">
      <p className="text-xs font-bold tracking-[0.08em] text-warning uppercase">{t("study.retry.heading")}</p>
      <p className="mt-1">{hint}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("study.retry.notGraded")}</p>
    </div>
  );
}
