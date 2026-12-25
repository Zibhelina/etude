// Native Etudim declarative widget bridge for Course v2 lessons (`widget: "etudim"`).
// Renders `block.config?.spec` through Etude's sandboxed `SpecWidget` with zero nested card borders.
import { useMemo } from "react";
import { SpecWidget } from "@/components/agent-rich/widgets";
import type { WidgetProps } from "./calc-plot";
import { resolveEtudimConfig } from "./etudim-spec";
import { CourseWidgetSkeleton } from "./skeleton";

export { ETUDIM_SPEC_KINDS, isEtudimSpecKind, resolveEtudimConfig } from "./etudim-spec";

export function EtudimWidget({ config }: WidgetProps) {
  const resolved = useMemo(() => resolveEtudimConfig(config), [config]);

  if (!resolved.ok) {
    return (
      <div className="cw-fallback" role="note">
        {resolved.reason === "unsupported-kind" ? (
          <>
            Unsupported Etudim widget kind <code>{resolved.kind}</code>.
          </>
        ) : (
          <>Interactive Etudim widget specification is missing or invalid.</>
        )}
      </div>
    );
  }

  return (
    <div className="cw-etudim" data-etudim-kind={resolved.kind}>
      <SpecWidget
        spec={resolved.spec}
        height={resolved.height}
        bare
        inCard
        allowSend={false}
        fallback={<CourseWidgetSkeleton compact />}
      />
    </div>
  );
}
