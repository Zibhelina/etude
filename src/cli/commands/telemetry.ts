import { resetTelemetryId, telemetryFor } from "../../core/telemetry.ts";
import { resolveDeviceTraffic, writeTrafficConfig } from "../../core/traffic.ts";
import type * as Registry from "../registry.ts";

export function registerTelemetry({ group, command, CliError }: Pick<typeof Registry, "group" | "command" | "CliError">) {
  group({ name: "telemetry", summary: "Inspect telemetry permissions and classify traffic on this device", defaultVerb: "status" });

  command({
    name: "telemetry status",
    summary: "Show the effective traffic class, its source, the saved mode and the privacy switches.",
    description: "An explicit override takes precedence over ETUDE_TRAFFIC or ETUDE_TELEMETRY_MODE, then automated tests, then the device mode. The default is production. The CLI never starts telemetry.",
    examples: ["etude telemetry", "etude telemetry status"],
    output: "{ traffic, source, persisted, allowed, errorReports, usageStats }",
    run: (ctx) => telemetryFor(ctx.e).modeStatus(ctx.env),
  });

  command({
    name: "telemetry reset-id",
    summary: "Rotate the anonymous install ID and deck hash salt and drop queued usage events.",
    description: "When usage stats are disabled, no ID is created. A dry run reports whether a reset would take place without touching the queue.",
    examples: ["etude telemetry reset-id", "etude telemetry reset-id --dry-run"],
    output: "{ ok, reset, installId?, reason? } or { dryRun, ok, wouldReset, reason? }",
    writes: true,
    dryRun: true,
    run(ctx) {
      if (!ctx.dry) return resetTelemetryId(ctx.e);
      const wouldReset = ctx.e.settings().privacy.usageStats;
      return { ok: true, wouldReset, ...(!wouldReset && { reason: "usage_stats_disabled" }) };
    },
  });

  command({
    name: "telemetry internal",
    summary: "Mark this device's traffic as internal (on) or production (off).",
    description: "The mode stays in $ETUDE_HOME/telemetry-mode.json. It does not sync or change privacy switches. A dry run previews the resulting mode without writing it.",
    args: [{ name: "state", description: "on or off", required: true }],
    examples: ["etude telemetry internal on", "etude telemetry internal off --dry-run", "etude telemetry internal off"],
    output: "{ traffic, source, persisted, dryRun }",
    writes: true,
    dryRun: "self",
    noDb: true,
    run(ctx) {
      const state = ctx.args.state;
      if (state !== "on" && state !== "off") throw new CliError("state must be on or off", "usage");
      const mode = state === "on" ? "internal" : "production";
      if (!ctx.dry) writeTrafficConfig(ctx.home, mode);
      return { ...resolveDeviceTraffic(mode, { env: ctx.env }), dryRun: ctx.dry };
    },
  });
}
