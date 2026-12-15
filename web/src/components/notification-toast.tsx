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
      className="fixed top-[calc(env(safe-area-inset-top)+12px)] right-3 z-[70] flex w-[min(352px,calc(100vw-24px))] items-start rounded-xl border bg-card p-1 text-card-foreground shadow-sm">
      <button type="button" className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left [overflow-wrap:anywhere] focus-visible:outline-2"
        onClick={() => { setItem(undefined); openNotification(item); }}>
        <span className="line-clamp-2 text-sm font-medium">{item.title}</span>
        {item.body && <span className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">{item.body}</span>}
      </button>
      <button type="button" aria-label={t("editor.common.dismiss")} onClick={() => setItem(undefined)}
        className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-2 pointer-coarse:size-11"><X className="size-4" /></button>
    </div>
  );
}
