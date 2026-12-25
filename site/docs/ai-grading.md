---
title: AI Grading, Providers & Privacy
description: How Etude's optional AI and hybrid grading work, the instruction cascade, every supported provider (Etude AI credits, ChatGPT OAuth, OpenRouter, 6 direct APIs, and local Ollama/LM Studio/llama.cpp servers), key storage, and privacy controls.
section: AI & Agents
order: 15
schema: article
last-updated: 2026-12-12
---

AI grading in Etude is **100% optional and off by default**. Deterministic types (`typed`, `numeric`, `mcq`, `order`, `match`, `cloze`, `math`, JavaScript `code` tests, and `occlusion`) always grade locally with zero network traffic. When you opt in, Etude can grade open-ended written explanations (`free`), arbitrary programming languages (`code`), handwritten drawings (`draw`), and `hybrid` fallback answers using your choice of **Etude AI hosted credits**, your **ChatGPT Plus/Pro plan**, **OpenRouter**, **6 direct API providers**, or a **100% private local LLM server**.

## How `ai` and `hybrid` grading work

Card types declare one of four grader kinds (`self`, `script`, `ai`, `hybrid`):

- **`ai` grader:** Evaluates the learner's answer using up to two specialized roles:
  1. **Decision model (verdict & score):** For text answers, Etude can call a fast typed decision model (via OpenRouter Decisions `liquid/d1-ultra` or Etude AI hosted `/v1/ai/decisions`) that returns calibrated probabilities across `incorrect` (`0`), `partial` (`0.5`), and `correct` (`1`) in milliseconds. If no decision model is configured (`ai.decision=null`) or if it fails, Etude falls back to the language model (`ai.feedback`) in single-call JSON mode.
  2. **Feedback model (explanation):** Generates 2–4 concise Markdown/KaTeX sentences telling the learner what was right, what was missing or wrong, and how to fix it. Controlled by `ai.autoFeedback`: `"ai-graded"` (default), `"wrong-or-partial"`, `"always"`, or `"never"` (on-demand button only).
  3. **Vision model (`draw` and image answers):** Cards with `grader.vision: true` or image answers (`{ image: "data:image/png;base64,..." }`) bypass the text-only decision model and route directly to `ai.vision` (defaulting to `ai.feedback` when vision-capable) for verdict and feedback in one call.
  4. **Retry hints ("Another try"):** When a card's `prepare` script defines `retry.when`, grading routes to the language model so it can return a non-spoilering hint instead of recording a miss.
- **`hybrid` grader:** Runs the local QuickJS `grade.js` script first. If the script returns a numeric `score`, that score stands with zero AI call. Only when the script returns `{ defer: true }` or `{ score: null }` does Etude invoke the AI grader.
- **Graceful failure:** If an AI request times out, loses network, or lacks credentials, Etude never loses your work—the attempt is kept as `ungraded` so you can self-rate immediately.

## The grading context cascade

When grading a card with AI, Etude sends **only that single card's context**—never the rest of your collection:

1. **Prepared card view and fields:** Every non-empty field after `prepare` runs (labelled by field name, with private fields marked "hidden from the student"). Any `generator` script is excluded.
2. **Grading instructions (most specific first—earlier rules win on conflict):**
   1. **Item fields** such as `rubric` and `reference` (sent as card fields).
   2. **Tag instructions** on the item's tags, ordered most-specific level first (`algo::graphs::bfs`, then `algo::graphs`, then `algo`).
   3. **Deck hierarchy instructions**, walking leaf-to-root (the item's deck first, then each parent deck).
   4. **Card type instructions** (`type.instructions`).
3. **Learner's answer:** Plain text as typed, an attached image for `draw` / vision cards, or JSON for structured answers.

## Complete provider matrix

Etude supports **10+ AI backends** across hosted credits, OAuth plans, aggregators, direct vendor APIs, and local inference servers:

| Provider | Protocol (`kind`) | Auth / Env var | Endpoint | Default model | Notes |
| --- | --- | --- | --- | --- | --- |
| **Etude AI (hosted)** | `etude-cloud` | Signed-in Etude account (`account.json`) | `https://sync.etude.study/v1/ai/*` | `deepseek/deepseek-v4.1-flash-1017` (grading), `meta/muse-ember-1.1` (Ask chat) | Uses free welcome/monthly credits, Sync plan credits, or prepaid packs. Routes through Etude's server to OpenRouter to meter credits (cards/answers are not stored). |
| **ChatGPT Plus / Pro** | `chatgpt` | OAuth PKCE (`etude settings chatgpt login`) | `https://api.openai.com/v1/responses` | `gpt-6.1-sol` (or account catalog) | Uses your existing ChatGPT subscription directly; tokens saved to `$ETUDE_HOME/chatgpt.json` (`0600`). |
| **OpenRouter** | `openai-chat` + `openrouter-decisions` | `OPENROUTER_API_KEY` | `https://openrouter.ai/api/v1/chat/completions` & `/api/alpha/decisions` | `deepseek/deepseek-v4.1-flash-1017` / `liquid/d1-ultra` | Supports fast typed decision verdicts plus hundreds of chat/vision models. |
| **Anthropic** | `anthropic` | `ANTHROPIC_API_KEY` | `https://api.anthropic.com/v1/messages` | `claude-sonnet-4-6` | Direct Anthropic Messages API (also supports Claude Opus 4.6, Haiku 4.5, vision). |
| **OpenAI** | `openai-chat` | `OPENAI_API_KEY` | `https://api.openai.com/v1/chat/completions` | `gpt-6-luna` | Direct OpenAI API (`gpt-6-luna`, `gpt-5.4`, `gpt-4.1`, `o4-mini`, vision). |
| **Google Gemini** | `openai-chat` | `GEMINI_API_KEY` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | `gemini-2.5-flash` | OpenAI-compatible Gemini endpoint (`gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.5-flash-lite`, vision). |
| **Groq** | `openai-chat` | `GROQ_API_KEY` | `https://api.groq.com/openai/v1/chat/completions` | `llama-3.3-70b-versatile` | Ultra-low-latency hosted inference (Llama 3.3 70B, Llama 4 Scout vision). |
| **DeepSeek** | `openai-chat` | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/chat/completions` | `deepseek-chat` | Direct DeepSeek API (`deepseek-chat`, `deepseek-reasoner`). |
| **xAI** | `openai-chat` | `XAI_API_KEY` | `https://api.x.ai/v1/chat/completions` | `grok-3-mini` | Direct xAI API (`grok-3-mini`, `grok-3` vision). |
| **TrustedRouter** | `openai-chat` | `TRUSTEDROUTER_API_KEY` | `https://api.trustedrouter.com/v1/chat/completions` | `deepseek/deepseek-v4-flash` | OpenAI-compatible router. Any id from its [public model list](https://api.trustedrouter.com/v1/models) works (`anthropic/claude-sonnet-5.5`, `openai/gpt-6-luna`, `google/gemini-3.8-flash`). |
| **Ollama (local)** | `openai-chat` | None (optional) | `http://127.0.0.1:11434/v1/chat/completions` | Auto-detected from `/v1/models` | **Zero cloud traffic.** Auto-detected in Settings → AI. |
| **LM Studio (local)** | `openai-chat` | None (optional) | `http://127.0.0.1:1234/v1/chat/completions` | Auto-detected from `/v1/models` | **Zero cloud traffic.** Auto-detected in Settings → AI. |
| **llama.cpp / vLLM (local)** | `openai-chat` | None (optional) | `http://127.0.0.1:8080/v1/chat/completions` | Auto-detected from `/v1/models` | **Zero cloud traffic.** Works with any OpenAI-compatible local or LAN server. |

> [!TIP]
> You can configure `ai.localUrl` separately from your grading provider so local models from Ollama, LM Studio, or llama.cpp appear in [Ask Etude](ask-and-acp) even when grading uses a cloud provider.

## Key storage, privacy & consent

- **Strict offline default:** Without a configured API key, ChatGPT OAuth session, or Etude AI account, Etude makes zero AI requests.
- **Secrets never enter SQLite or Sync:** Settings store only environment variable *names* (such as `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY`), never raw secret values. `etude settings set` explicitly refuses keys matching `apiKey`, `secret`, or `token` unless the name ends in `Env`.
- **Owner-only `.env` file:** Keys saved through Settings or `etude settings key set` are stored in `$ETUDE_HOME/.env` with `0600` permissions (never returned by the HTTP API or CLI `settings get`, which only reports boolean `keyStatus`).
- **ChatGPT OAuth storage:** `etude settings chatgpt login` runs a standard PKCE loopback flow on `127.0.0.1`, verifies the RS256 ID token against OpenAI's JWKS, and writes tokens atomically to `$ETUDE_HOME/chatgpt.json` (`0600`)—or iOS Keychain / Android Keystore on mobile. Rotating refresh tokens replace old ones automatically, and `logout` revokes the session with OpenAI. For headless servers, you can adopt a token file with `etude settings chatgpt import <file>`.
- **Per-provider consent:** On mobile (and inspectable anywhere via `etude settings consent list`), Etude tracks explicit per-provider consent (`settings.aiConsent`) before sending cards, chat messages, or mobile voice STT/TTS audio and text to any non-local host. Local loopback URLs (`localhost`, `127.x.x.x`, `::1`) never require consent. Consent stays local to the device and cannot be modified by Ask Etude or `etude mcp`.
- **Feedback language:** By default `ai.language` is `"the language the card is written in"`. Set it to any language (`etude settings set ai.language="Portuguese"`) to receive consistent feedback regardless of card language.

## Configuring and testing AI from the CLI

```bash
# Save an API key securely from stdin (never passes through shell argv/history)
printf '%s' "$ANTHROPIC_API_KEY" | etude settings key set ANTHROPIC_API_KEY

# Switch grading to direct Anthropic
etude settings set \
  ai.decision=null \
  ai.feedback.kind=anthropic \
  ai.feedback.url=https://api.anthropic.com/v1/messages \
  ai.feedback.model=claude-sonnet-4-6 \
  ai.feedback.apiKeyEnv=ANTHROPIC_API_KEY

# Or point grading at a 100% local Ollama model (zero cloud calls)
etude settings set \
  ai.decision=null \
  ai.feedback.kind=openai-chat \
  ai.feedback.url=http://127.0.0.1:11434/v1/chat/completions \
  ai.feedback.model=qwen2.5:14b \
  ai.feedback.apiKeyEnv=""

# Or sign in with your ChatGPT Plus / Pro subscription
etude settings chatgpt login
etude settings chatgpt models
etude settings set ai.decision=null ai.feedback.kind=chatgpt ai.feedback.model=gpt-6.1-sol

# Configure feedback timing and language
etude settings set ai.autoFeedback=wrong-or-partial ai.language="English"

# Verify your active grading setup with a quick sample card
etude settings test-ai

# Inspect or manage per-provider consent
etude settings consent list
etude settings consent agree api.anthropic.com
etude settings consent withdraw api.anthropic.com
```

> [!NOTE]
> Keys saved via **Settings → AI** take effect immediately on a running server. If you write a key via `etude settings key set` from another terminal while `etude serve` is already running, restart the server so it reloads `$ETUDE_HOME/.env`.

## Related docs

- [Ask Etude & External Agents (ACP)](ask-and-acp) — in-app chat assistant and external agent harnesses
- [Building Custom Card Types](custom-card-types) — writing `ai` and `hybrid` graders plus retry hints
- [Security, Privacy & Data Flow](security) — complete audit of every outbound request Etude can make
