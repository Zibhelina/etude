import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { t as translate } from "@/lib/i18n";

export async function run(fn: () => Promise<unknown>, done?: string) {
  try {
    await fn();
    if (done) toast.success(done);
    return true;
  } catch (e) {
    toast.error(translate("settings.common.couldNotSave"), { description: (e as Error).message });
    return false;
  }
}

/** Text that's saved on its own: a reply is taken unless the person has typed since what it answers. */
export function useSavedText(saved: string) {
  const [text, setText] = useState(saved);
  const settled = useRef(saved);
  useEffect(() => {
    const from = settled.current;
    settled.current = saved;
    setText((cur) => (cur === from ? saved : cur));
  }, [saved]);
  return { text, setText, submitted: () => void (settled.current = text) };
}
