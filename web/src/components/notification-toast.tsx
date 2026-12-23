import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { listenToInbox, openNotification, type InboxNotification } from "@/lib/notifications";

export function NotificationToast() {
  const { t } = useI18n();
  const [item, setItem] = useState<InboxNotification>();
  const [paused, setPaused] = useState(false);
  useEffect(() => listenToInbox((n) => {
    setPaused(false);
    setItem(n);
  }), []);
  useEffect(() => {
    if (!item || paused) return;
    const timer = window.setTimeout(() => setItem(undefined), 6000);
    return () => clearTimeout(timer);
  }, [item, paused]);
  if (!item) return null;
  return (
    <div role="status" data-notification-toast onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      className="fixed top-[calc(env(safe-area-inset-top)+12px)] right-3 z-[70] flex w-[min(352px,calc(100vw-24px))] items-center gap-1 rounded-[var(--et-r-md)] border bg-popover p-1.5 text-popover-foreground shadow-[0_12px_30px_rgb(0_0_0/0.24)]">
      <button type="button" className="min-w-0 flex-1 rounded-[10px] px-2.5 py-1.5 text-left [overflow-wrap:anywhere] focus-visible:outline-2"
        onClick={() => { setItem(undefined); openNotification(item); }}>
        <span data-toast-title className="line-clamp-2 text-[13.5px] font-medium">{item.title}</span>
        {item.body && <span className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground" data-toast-body>{item.body}</span>}
      </button>
      <button type="button" aria-label={t("editor.common.dismiss")} onClick={() => setItem(undefined)}
        className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-2 pointer-coarse:size-9"><X className="size-3.5" strokeWidth={1.9} /></button>
    </div>
  );
}
