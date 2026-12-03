import { useEffect, useState } from "react";
import { builtinTypeName } from "@/components/type-editor/starter";
import { api, type TypeSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Render report type names without translating custom, edited, unknown or stale values. */
export function useReportTypeLabel() {
  const { locale, t } = useI18n();
  const [types, setTypes] = useState<TypeSummary[]>([]);
  useEffect(() => {
    if (locale === "en") return;
    let live = true;
    void api.types().then((items) => { if (live) setTypes(items); }).catch(() => {});
    return () => { live = false; };
  }, [locale]);
  return (id: string, original: string) => {
    if (locale === "en") return original;
    const type = types.find((item) => item.id === id);
    return type && type.name === original && type.builtin && !type.edited ? builtinTypeName(type, t) : original;
  };
}
