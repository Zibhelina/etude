import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { navigate } from "@/lib/router";

const QUOTA_ERROR_RE = /out of etude ai credits|insufficient_credits|out of hosted ai credits|don't have enough hosted ai credits/i;

export function isEtudeAiQuotaError(message: string | null | undefined): boolean {
  return !!message && QUOTA_ERROR_RE.test(message);
}

/**
 * When hosted Etude AI returns an out-of-credits error (HTTP 402), shows a compact toast
 * with an action button that opens the Plans section in Settings.
 */
export function notifyEtudeAiQuotaExhausted(message: string | null | undefined): boolean {
  if (!isEtudeAiQuotaError(message)) return false;
  toast.warning(t("ai.quota.exhaustedTitle"), {
    id: "etude-ai-quota",
    description: t("ai.quota.exhaustedDescription"),
    action: {
      label: t("ai.quota.viewPlans"),
      onClick: () => navigate("/settings#sync"),
    },
  });
  return true;
}
