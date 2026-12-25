// Native Etudim declarative widget bridge for Course v2/v3 lessons (`widget: "etudim"`).
// Renders `block.config?.spec` through Etude's sandboxed `SpecWidget` and bridges goal telemetry.
import { useEffect, useMemo, useRef, useState } from "react";
import { SpecWidget } from "@/components/agent-rich/widgets";
import {
  WidgetGoalStrip,
  clamp,
  type WidgetGoalTelemetry,
  type WidgetProps,
} from "./calc-plot";
import { resolveEtudimConfig } from "./etudim-spec";
import { CourseWidgetSkeleton } from "./skeleton";

export { ETUDIM_SPEC_KINDS, isEtudimSpecKind, resolveEtudimConfig } from "./etudim-spec";

function parseGoalTelemetry(raw: unknown): WidgetGoalTelemetry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.satisfied !== "boolean") return null;
  const rawProgress = typeof rec.progress === "number" && Number.isFinite(rec.progress) ? rec.progress : rec.satisfied ? 1 : 0;
  return {
    progress: clamp(rawProgress, 0, 1),
    satisfied: rec.satisfied,
    readout: typeof rec.readout === "string" ? rec.readout : undefined,
    misconceptionId: typeof rec.misconceptionId === "string" ? rec.misconceptionId : undefined,
    snapshot:
      rec.snapshot && typeof rec.snapshot === "object" && !Array.isArray(rec.snapshot)
        ? (rec.snapshot as Record<string, unknown>)
        : undefined,
  };
}

export function EtudimWidget({ config, challenge, onGoalChange, frameless }: WidgetProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onGoalRef = useRef(onGoalChange);
  onGoalRef.current = onGoalChange;
  const [telemetry, setTelemetry] = useState<WidgetGoalTelemetry | null>(null);

  const resolved = useMemo(() => resolveEtudimConfig(config), [config]);

  const effectiveSpec = useMemo(() => {
    if (!resolved.ok) return null;
    if (!challenge || resolved.spec.challenge !== undefined) return resolved.spec;
    return { ...resolved.spec, challenge };
  }, [resolved, challenge]);

  useEffect(() => {
    if (!onGoalRef.current && !challenge) return;
    const handleMessage = (ev: MessageEvent) => {
      const iframe = hostRef.current?.querySelector("iframe");
      if (!iframe || !iframe.contentWindow || ev.source !== iframe.contentWindow) return;
      const data = ev.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      const msg = data as Record<string, unknown>;
      if (!msg.etudeWidget || msg.kind !== "goal") return;
      const parsed = parseGoalTelemetry(msg.telemetry);
      if (!parsed) return;
      setTelemetry(parsed);
      onGoalRef.current?.(parsed);
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [challenge]);

  if (!resolved.ok || !effectiveSpec) {
    return (
      <div className="cw-fallback" role="note">
        {resolved.ok ? null : resolved.reason === "unsupported-kind" ? (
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
    <div
      ref={hostRef}
      className={frameless ? "cw-etudim is-frameless" : "cw-etudim"}
      data-etudim-kind={resolved.kind}
    >
      <WidgetGoalStrip challenge={challenge} telemetry={telemetry} />
      <SpecWidget
        spec={effectiveSpec}
        height={resolved.height}
        bare
        inCard={!frameless}
        allowSend={false}
        fallback={<CourseWidgetSkeleton compact />}
      />
    </div>
  );
}
