import { Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function Pending({ what }: { what: string }) {
  const { t } = useI18n();
  return (
    // No card: most of what it turns into sits on the chat itself.
    <div className="flex h-10 items-center gap-2 text-[13px] text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" />
      {what === "chart"
        ? t("agent.rich.pendingChart")
        : what === "note"
          ? t("agent.rich.pendingNote")
          : what === "answer"
            ? t("agent.rich.pendingAnswer")
            : what === "file"
              ? t("agent.rich.pendingFile")
              : t("agent.rich.pendingWidget")}
    </div>
  );
}
