import type { Etude } from "../engine.ts";
import { telemetryFor } from "../telemetry.ts";
import { TRAFFIC_HEADER, trafficHeaders } from "../traffic.ts";
import { CloudTransport as Transport } from "./transport.ts";

/** Resolve per request so a running sync sees device mode changes, including during media transfers. */
export class CloudTransport extends Transport {
  private readonly e: Etude;

  constructor(e: Etude, server: string, token: string) {
    super(server, token);
    this.e = e;
  }

  override request(path: string, opts: RequestInit = {}) {
    const headers = new Headers(opts.headers);
    headers.set(TRAFFIC_HEADER, telemetryFor(this.e).traffic);
    return super.request(path, { ...opts, headers });
  }

  // This public capability probe bypasses the authenticated request path.
  override async keepsKeys() {
    try {
      const res = await fetch(this.server + "/v1/server", { headers: trafficHeaders(telemetryFor(this.e).traffic), signal: AbortSignal.timeout(15_000) });
      const info = await res.json() as { sync?: { withoutPassword?: boolean } };
      return !!info?.sync?.withoutPassword;
    } catch {
      return false;
    }
  }
}
