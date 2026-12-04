import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  extractLocalModelId,
  parseLlamaPrefillLog,
  probeLocalProgress,
  resetLocalProgressState,
} from "../src/core/local-progress.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("local-progress", () => {
  beforeEach(() => resetLocalProgressState());

  it("extracts raw local model ids from provider-prefixed refs", () => {
    assert.equal(extractLocalModelId("local:Qwen4-35B-A3B-Q4-256k"), "Qwen4-35B-A3B-Q4-256k");
    assert.equal(extractLocalModelId("custom:my-local:Qwen4-35B-A3B-Q4-256k"), "Qwen4-35B-A3B-Q4-256k");
    assert.equal(extractLocalModelId("ollama:qwen3:32b"), "qwen3:32b");
    assert.equal(extractLocalModelId("Qwen4-35B-A3B-Q4-256k"), "Qwen4-35B-A3B-Q4-256k");
    assert.equal(extractLocalModelId(""), null);
  });

  it("parses llama-server prefill journal lines and discards stale tasks", () => {
    const log = [
      "[60441] 0.17.279.823 I slot launch_slot_: id  0 | task 0 | processing task, is_child = 0",
      "[60441] 0.25.452.770 I slot print_timing: id  0 | task 0 | prompt processing, n_tokens =   8192, progress = 0.30, t =   8.17 s / 1002.34 tokens per second",
      "[60441] 1.29.889.527 I slot launch_slot_: id  0 | task 7 | processing task, is_child = 0",
      "[60441] 1.49.889.527 I slot print_timing: id  0 | task 7 | prompt processing, n_tokens =   1384, progress = 0.95, t =  20.00 s /  50.00 tokens per second",
    ].join("\n");

    const matched = parseLlamaPrefillLog(log, { port: 60441, taskId: 7 });
    assert.ok(matched);
    assert.equal(matched.taskId, 7);
    assert.equal(matched.processed, 1384);
    assert.equal(matched.progress, 0.95);
    assert.equal(matched.rate, 50);

    // Authority rule: a different active task id must not inherit task 7's progress.
    assert.equal(parseLlamaPrefillLog(log, { port: 60441, taskId: 8 }), null);
    assert.equal(parseLlamaPrefillLog(log, { port: 55555, taskId: 7 }), null);
  });

  it("computes cache-aware prefill total and ETA from router /slots + journal", async () => {
    const journal = [
      "[60441] 1.29.889.527 I slot launch_slot_: id  0 | task 7 | processing task, is_child = 0",
      "[60441] 1.49.889.527 I slot print_timing: id  0 | task 7 | prompt processing, n_tokens =   1384, progress = 0.95, t =  20.00 s /  50.00 tokens per second",
    ].join("\n");

    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/models")) {
        return jsonResponse({
          data: [
            {
              id: "Qwen4-35B-A3B-Q4-256k",
              status: { value: "loaded", args: ["llama-server", "--port", "60441", "--alias", "Qwen4-35B-A3B-Q4-256k"] },
            },
          ],
        });
      }
      if (url.includes("/slots")) {
        return jsonResponse([
          {
            id: 0,
            is_processing: true,
            id_task: 7,
            n_prompt_tokens_processed: 1384,
            n_prompt_tokens_cache: 25400,
            next_token: [{ n_decoded: 0 }],
          },
        ]);
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    const res = await probeLocalProgress({
      model: "custom:my-local:Qwen4-35B-A3B-Q4-256k",
      arbiterUrl: null,
      fetchFn,
      readJournal: async (port) => (port === 60441 ? journal : null),
      now: () => 1_000_000,
    });

    assert.equal(res.phase, "prefill");
    assert.equal(res.model, "Qwen4-35B-A3B-Q4-256k");
    assert.equal(res.cachedTokens, 25400);
    assert.equal(res.processedTokens, 1384);
    assert.equal(res.totalTokens, 28194);
    assert.ok(res.progress != null && Math.abs(res.progress - 0.95) < 0.01);
    assert.ok(res.etaSec != null && Math.abs(res.etaSec - 28.2) < 0.5);
    assert.equal(res.tokensPerSec, 50);
  });

  it("reports loading elapsed on first load, then estimates ETA on repeat load", async () => {
    let clock = 10_000;
    let status = "loading";
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/models")) {
        return jsonResponse({ data: [{ id: "Qwen4-35B-A3B-Q4-256k", status: { value: status } }] });
      }
      if (url.includes("/slots")) return jsonResponse([{ id: 0, is_processing: false }]);
      throw new Error(`unexpected fetch ${url}`);
    };

    // First load starts at t=10s, observed at t=14s (elapsed 4s, no ETA yet).
    await probeLocalProgress({ model: "local:Qwen4-35B-A3B-Q4-256k", arbiterUrl: null, fetchFn, now: () => clock });
    clock = 14_000;
    const first = await probeLocalProgress({ model: "local:Qwen4-35B-A3B-Q4-256k", arbiterUrl: null, fetchFn, now: () => clock });
    assert.equal(first.phase, "loading");
    assert.equal(first.elapsedSec, 4);
    assert.equal(first.etaSec, null);

    // Finishes loading at t=26s (total load duration = 16s).
    clock = 26_000;
    status = "loaded";
    const loaded = await probeLocalProgress({ model: "local:Qwen4-35B-A3B-Q4-256k", arbiterUrl: null, fetchFn, now: () => clock });
    assert.equal(loaded.phase, "idle");

    // Second load starts at t=100s, observed at t=106s -> ~10s remaining!
    clock = 100_000;
    status = "loading";
    await probeLocalProgress({ model: "local:Qwen4-35B-A3B-Q4-256k", arbiterUrl: null, fetchFn, now: () => clock });
    clock = 106_000;
    const second = await probeLocalProgress({ model: "local:Qwen4-35B-A3B-Q4-256k", arbiterUrl: null, fetchFn, now: () => clock });
    assert.equal(second.phase, "loading");
    assert.equal(second.estimated, true);
    assert.ok(second.etaSec != null && Math.abs(second.etaSec - 10) < 0.2);
    assert.ok(second.progress != null && Math.abs(second.progress - 6 / 16) < 0.02);
  });

  it("switches to generating once tokens are being decoded", async () => {
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/models")) return jsonResponse({ data: [{ id: "m1" }] });
      if (url.includes("/slots")) {
        return jsonResponse([{ id: 0, is_processing: true, id_task: 3, next_token: [{ n_decoded: 12 }] }]);
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const res = await probeLocalProgress({ model: "local:m1", arbiterUrl: null, fetchFn });
    assert.equal(res.phase, "generating");
  });

  it("ignores non-loopback URLs and falls back to local arbiter transitioning state", async () => {
    const seen: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url === "http://127.0.0.1:8770/status") {
        return jsonResponse({
          workloads: { llm: { active: 1, queued: 0 } },
          resource_status: { workloads: [{ workload: "llm", state: "transitioning", requested_selector: "Qwen4-35B-A3B-Q6-256k" }] },
        });
      }
      throw new Error("ECONNREFUSED");
    };
    const res = await probeLocalProgress({
      model: "local:Qwen4-35B-A3B-Q6-256k",
      localUrl: "https://api.example.com/v1/chat/completions",
      fetchFn,
      now: () => 50_000,
    });
    assert.ok(!seen.some((u) => u.includes("example.com")), "must never probe remote URLs");
    assert.equal(res.phase, "loading");
    assert.equal(res.model, "Qwen4-35B-A3B-Q6-256k");
  });
});
