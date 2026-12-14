import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { agentFor } from "../core/agent.ts";
import type { Etude } from "../core/engine.ts";
import { createSpeech, type SpeakInput, type TranscribeInput } from "../core/speech.ts";
import type { SpeechFailure } from "../core/speech-providers.ts";
import { body } from "./http.ts";

function failure(c: Context, { status, ...details }: SpeechFailure) {
  return c.json(details, (status >= 400 && status < 600 ? status : 502) as ContentfulStatusCode);
}

export function speechRoutes(app: Hono, etude: Etude) {
  const agent = agentFor(etude);
  const speech = createSpeech(etude);

  app.get("/api/agent/stt/models", async (c) => {
    agent.assertEnabled();
    return c.json(await speech.sttModels());
  });

  app.post("/api/agent/stt/transcribe", async (c) => {
    agent.assertEnabled();
    const result = await speech.transcribe(await body<TranscribeInput>(c));
    return "error" in result ? failure(c, result) : c.json(result);
  });

  app.get("/api/agent/tts/models", async (c) => {
    agent.assertEnabled();
    return c.json(await speech.ttsModels());
  });

  app.post("/api/agent/tts/speak", async (c) => {
    agent.assertEnabled();
    const result = await speech.speak(await body<SpeakInput>(c));
    if ("error" in result) return failure(c, result);
    return new Response(result.audio, {
      status: 200,
      headers: { "Content-Type": result.contentType, "Cache-Control": "no-store" },
    });
  });
}
