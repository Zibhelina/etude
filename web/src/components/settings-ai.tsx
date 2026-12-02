// Settings → AI: grading (providers, presets, key status and a live test), then Ask's agents and their providers.
import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, FlaskConical, Loader2, Sparkles } from "lucide-react";
import { AskSettings } from "@/components/settings-agents";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Markdown } from "@/components/markdown";
import { toast } from "sonner";
import { fmtNumber } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { account, chatModelsOf, openOutsideAsync, walletWarning80, type AccountStatus, type CreditPackId } from "@/lib/account";
import { chatGptSignInHere, saveApiKey, serverless } from "@/lib/native";
import { canShowPurchases } from "@/lib/platform";
import { canBuyInApp, inAppCreditPackIds, STOREKIT_EVENT } from "@/lib/storekit";
import { AppStoreCreditPacks } from "@/components/app-store-plans";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { cn } from "@/lib/utils";
import { BigSwitch, Block, Disclosure, Field, Group, NumberField, Section, TextField } from "@/components/settings-ui";
import { ChatGptBlock } from "@/components/settings-chatgpt";
import { AiConsentBlocks, useAiConsent } from "@/components/ai-consent";
import {
  aiProvidersOf,
  isChatGpt,
  isEtudeCloud,
  isOpenAiChat,
  keyVars,
  matchPreset,
  presetAi,
  providersForKey,
  usesDecisionModel,
  type AiSettings,
  type ChatGptProvider,
  type ChatProvider,
  type Errors,
  type EtudeCloudProvider,
  type OpenAiChatProvider,
  type PresetId,
  type SettingsResponse,
  type TestResult,
} from "@/components/settings-model";

const PRESETS: { id: PresetId; label: string; hint: string }[] = [
  { id: "etude", label: "Etude AI (hosted)", hint: "Ready to use with your Etude account, no API key needed. Includes 1,000 free welcome credits." },
  { id: "openrouter", label: "OpenRouter", hint: "Decision model for verdicts, a chat model for feedback. One key." },
  { id: "openai", label: "OpenAI", hint: "OpenAI's chat API judges and writes feedback. Needs an OpenAI key." },
  { id: "chatgpt", label: "ChatGPT", hint: "Grade with your ChatGPT Plus or Pro plan. No API key." },
  { id: "local", label: "Local", hint: "An OpenAI-compatible server on this machine (llama.cpp, Ollama, vLLM). No key." },
];

const sec = (ms: number | undefined) => (ms == null ? undefined : ms / 1000);
const ms = (s: number) => (Number.isNaN(s) ? NaN : Math.round(s * 1000));

export function AiSection({ ai, saved, errors, onChange }: { ai: AiSettings; saved: SettingsResponse; errors: Errors; onChange(ai: AiSettings): void }) {
  const defaults = saved.defaults?.ai;
  const preset = matchPreset(ai, defaults);
  const decisionOn = usesDecisionModel(ai);
  const set = (patch: Partial<AiSettings>) => onChange({ ...ai, ...patch });
  const fb = ai.feedback;
  const fbOpen = isOpenAiChat(fb) ? fb : null;
  const fbGpt = isChatGpt(fb) ? fb : null;
  const fbEtude = isEtudeCloud(fb) ? fb : null;
  const setFb = (patch: Partial<OpenAiChatProvider>) => set({ feedback: { ...(fbOpen ?? { kind: "openai-chat", url: "", model: "" }), ...patch } });
  const visionOpen = isOpenAiChat(ai.vision) ? ai.vision : null;
  const visionTarget = ai.vision ?? (fb?.vision ? fb : null);

  // Endpoints stay folded unless something in them needs fixing or the setup matches no preset.
  const endpointError = Object.keys(errors).some((k) => /^(decision|feedback|vision)\./.test(k) && k !== "feedback.model");
  const presets = PRESETS.filter((p) => chatGptSignInHere() || p.id !== "chatgpt");

  return (
    <Section id="ai" title="AI grading" bare>
      <div className="flex flex-col gap-7">
        <Group title="Who grades your answers">
          <div role="radiogroup" aria-label="Who grades your answers" data-settings-row className="settings-block relative first:rounded-t-[14px] last:rounded-b-[14px]">
            <span data-settings-title className="sr-only">Quick setup</span>
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={preset === p.id}
                data-preset={p.id}
                onClick={() => defaults && onChange(presetAi(p.id, defaults, ai))}
                disabled={!defaults}
                className="group relative flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition-colors first:rounded-t-[14px] hover:bg-accent/50 disabled:opacity-50 sm:px-[18px] [&+&]:before:absolute [&+&]:before:inset-x-4 [&+&]:before:top-0 [&+&]:before:h-px [&+&]:before:bg-border sm:[&+&]:before:inset-x-[18px]"
              >
                <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full ring-[1.5px] ring-border ring-inset", preset === p.id && "ring-foreground")}>
                  {preset === p.id && <span className="size-2 rounded-full bg-foreground" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[14.5px] font-semibold", preset === p.id ? "text-foreground" : "text-foreground/90")}>{p.label}</span>
                  <span className="mt-0.5 block text-[13px] leading-[1.45] text-muted-foreground">{p.hint}</span>
                </span>
              </button>
            ))}
          </div>
          {fbEtude && (
            <EtudeAiBlock
              provider={fbEtude}
              onChange={(patch: Partial<EtudeCloudProvider>) => set({ feedback: { ...fbEtude, ...patch } })}
            />
          )}
          {fbGpt && !chatGptSignInHere() && (
            <Block>
              <p className="text-sm text-warning">Signing in with ChatGPT needs the desktop app. Pick Etude AI, OpenRouter or OpenAI above.</p>
            </Block>
          )}
          {fbGpt && chatGptSignInHere() && (
            <ChatGptBlock
              provider={fbGpt}
              error={errors["feedback.model"]}
              onChange={(patch: Partial<ChatGptProvider>) => set({ feedback: { ...fbGpt, ...patch } })}
            />
          )}
          {!fbEtude && <KeysBlock ai={ai} saved={saved} />}
          <AiConsentBlocks savedAi={saved.ai} />
        </Group>

        <Group title="Feedback">
          <Block>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Write feedback automatically" hint={fbEtude ? "With Etude AI, automatic feedback runs on wrong or partial answers by default to save credits." : undefined}>
                <Select value={ai.autoFeedback} onValueChange={(v) => set({ autoFeedback: v as AiSettings["autoFeedback"] })}>
                  <SelectTrigger className="phone:h-10 w-full h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="wrong-or-partial">Only when wrong or partial</SelectItem>
                    <SelectItem value="ai-graded">After AI-graded answers</SelectItem>
                    <SelectItem value="always">After every graded answer</SelectItem>
                    <SelectItem value="never">Only when I ask</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <TextField
                label="Feedback language"
                value={ai.language}
                error={errors.language}
                hint="Plain words, e.g. English, Portuguese, or “the language the card is written in”."
                onChange={(v) => set({ language: v })}
              />
            </div>
          </Block>
        </Group>

        <Group title="Try it">
          <TestBlock ai={ai} saved={saved} />
        </Group>

        <Disclosure id="ai-endpoints" title="Models and endpoints" open={endpointError} defaultOpen={!preset && !fbGpt && !fbEtude}>
          <Group
            note={
              <>
                Open answers are graded in two steps. A small <em>decision model</em> reads the card, the reference and your answer and returns the verdict (correct, partial or
                incorrect) in about a second for a fraction of a cent. A <em>language model</em> then writes a few lines of feedback. Drawings skip the decision model and go
                to a <em>vision model</em>, which judges and explains in one call.
              </>
            }
          >
            <Block
              title="Decision model"
              description={
                ai.decision?.kind === "etude-cloud" ? (
                  "Managed by Etude AI. Verdicts run on Etude's fast decision model using your AI credits."
                ) : decisionOn ? (
                  <>Returns the verdict as calibrated probabilities, through OpenRouter's <code className="font-mono">openrouter-decisions</code> endpoint. Text answers only.</>
                ) : (
                  "Off. The feedback model judges the answer and writes feedback in one call."
                )
              }
              aside={
                ai.decision?.kind === "etude-cloud" ? undefined : (
                  <BigSwitch
                    checked={decisionOn}
                    aria-label="Use a decision model"
                    onCheckedChange={(on) =>
                      set({ decision: on ? { ...(defaults?.decision ?? { kind: "openrouter-decisions" }), ...(ai.decision?.kind === "openrouter-decisions" ? ai.decision : {}), kind: "openrouter-decisions" } : null })
                    }
                  />
                )
              }
            >
              {decisionOn && ai.decision && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="URL" mono className="sm:col-span-2" value={ai.decision.url ?? ""} error={errors["decision.url"]} onChange={(v) => set({ decision: { ...ai.decision!, url: v } })} />
                  <TextField label="Model" mono value={ai.decision.model ?? ""} error={errors["decision.model"]} onChange={(v) => set({ decision: { ...ai.decision!, model: v } })} placeholder="liquid/d1-ultra" />
                  <TextField
                    label="API key variable"
                    mono
                    value={ai.decision.apiKeyEnv ?? ""}
                    error={errors["decision.apiKeyEnv"]}
                    onChange={(v) => set({ decision: { ...ai.decision!, apiKeyEnv: v } })}
                    placeholder="OPENROUTER_API_KEY"
                  />
                  <NumberField label="Timeout" suffix="s" value={sec(ai.decision.timeoutMs ?? 8000)} error={errors["decision.timeoutMs"]} onChange={(v) => set({ decision: { ...ai.decision!, timeoutMs: ms(v) } })} />
                </div>
              )}
            </Block>

            <Block
              title="Feedback model"
              description={fbEtude ? "Grading and feedback run through Etude AI using your account credits." : fbGpt ? "Grading runs through your ChatGPT plan. The account and model are above." : "Any OpenAI-compatible chat completions endpoint."}
            >
              {fb ? (
                fbEtude ? (
                  <p className="text-sm text-muted-foreground">Managed by Etude AI. Drawings and retries are included automatically.</p>
                ) : fbGpt ? (
                  <div className="flex items-center justify-between gap-4">
                    <label htmlFor="fb-vision" className="min-w-0">
                      <span className="block text-sm">Accepts images</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">On when the model can see, so drawings can be graded without a separate vision model.</span>
                    </label>
                    <BigSwitch id="fb-vision" checked={fbGpt.vision !== false} onCheckedChange={(v) => set({ feedback: { ...fbGpt, vision: v } })} />
                  </div>
                ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="URL" mono className="sm:col-span-2" value={fbOpen?.url ?? ""} error={errors["feedback.url"]} onChange={(v) => setFb({ url: v })} placeholder="https://openrouter.ai/api/v1/chat/completions" />
                  <TextField label="Model" mono value={fbOpen?.model ?? ""} error={errors["feedback.model"]} onChange={(v) => setFb({ model: v })} placeholder={preset === "local" ? "the name your server reports" : ""} />
                  <TextField
                    label="API key variable"
                    mono
                    value={fbOpen?.apiKeyEnv ?? ""}
                    error={errors["feedback.apiKeyEnv"]}
                    hint={!fbOpen?.apiKeyEnv ? "Empty: no Authorization header is sent." : undefined}
                    onChange={(v) => setFb({ apiKeyEnv: v })}
                    placeholder="none"
                  />
                  <NumberField label="Timeout" suffix="s" value={sec(fbOpen?.timeoutMs ?? 45000)} error={errors["feedback.timeoutMs"]} onChange={(v) => setFb({ timeoutMs: ms(v) })} />
                  <NumberField label="Temperature" step={0.1} value={fbOpen?.temperature ?? 0.3} error={errors["feedback.temperature"]} hint="0 to 2. Lower is steadier." onChange={(v) => setFb({ temperature: v })} />
                  <div className="flex items-center justify-between gap-4 border-t pt-4 sm:col-span-2">
                    <label htmlFor="fb-vision" className="min-w-0">
                      <span className="block text-sm">Accepts images</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">On if this model can see, so drawings can be graded without a separate vision model.</span>
                    </label>
                    <BigSwitch id="fb-vision" checked={!!fbOpen?.vision} onCheckedChange={(v) => setFb({ vision: v })} />
                  </div>
                </div>
                )
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                  No feedback model. AI-graded cards can't be graded without one.
                  <Button size="sm" variant="outline" onClick={() => defaults?.feedback && set({ feedback: structuredClone(defaults.feedback) })}>Add the default</Button>
                </div>
              )}
            </Block>

            <Block
              title="Vision model"
              description={
                ai.vision
                  ? "Used for drawings and image answers instead of the feedback model."
                  : visionTarget
                    ? "Drawings go to the feedback model, which accepts images."
                    : "None. Drawing cards will fall back to self-rating until a model that accepts images is set."
              }
              aside={
                <BigSwitch
                  checked={!!ai.vision}
                  aria-label="Use a separate vision model"
                  onCheckedChange={(on) => set({ vision: on ? { kind: "openai-chat", url: fbOpen?.url ?? "", model: "", apiKeyEnv: fbOpen?.apiKeyEnv, vision: true, temperature: 0.3, timeoutMs: 60000 } : null })}
                />
              }
            >
              {visionOpen && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="URL" mono className="sm:col-span-2" value={visionOpen.url} error={errors["vision.url"]} onChange={(v) => set({ vision: { ...visionOpen, url: v } })} />
                  <TextField label="Model" mono value={visionOpen.model} error={errors["vision.model"]} onChange={(v) => set({ vision: { ...visionOpen, model: v } })} />
                  <TextField label="API key variable" mono value={visionOpen.apiKeyEnv ?? ""} error={errors["vision.apiKeyEnv"]} onChange={(v) => set({ vision: { ...visionOpen, apiKeyEnv: v } })} placeholder="none" />
                  <NumberField label="Timeout" suffix="s" value={sec(visionOpen.timeoutMs ?? 45000)} error={errors["vision.timeoutMs"]} onChange={(v) => set({ vision: { ...visionOpen, timeoutMs: ms(v) } })} />
                </div>
              )}
            </Block>
          </Group>
        </Disclosure>

        <AskSettings saved={saved} />
      </div>
    </Section>
  );
}

function EtudeAiBlock({ provider, onChange }: { provider: EtudeCloudProvider; onChange(patch: Partial<EtudeCloudProvider>): void }) {
  const [st, setSt] = useState<AccountStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState<CreditPackId | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    account
      .status()
      .then((s) => setSt(s))
      .catch(() => setSt(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const h = () => load();
    window.addEventListener(ACCOUNT_EVENT, h);
    window.addEventListener(STOREKIT_EVENT, h);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, h);
      window.removeEventListener(STOREKIT_EVENT, h);
    };
  }, [load]);

  const wallet = st?.ai?.wallet ?? st?.me?.ai ?? null;
  const models = chatModelsOf(st?.ai?.models?.chat ?? st?.offering?.ai?.models?.chat);
  const purchases = canShowPurchases();
  const storePacks = inAppCreditPackIds(st?.offering);
  const webPacks = st?.offering?.catalog?.creditPacks ?? [
    { id: "pack_10k" as const, name: "10,000 credits", credits: 10_000, webPrice: 500, storePrice: 699 },
    { id: "pack_50k" as const, name: "50,000 credits", credits: 50_000, webPrice: 2000, storePrice: 2499 },
  ];

  const buyWebPack = async (pack: CreditPackId) => {
    setBuying(pack);
    try {
      await openOutsideAsync(async () => (await account.creditsCheckout(pack)).url);
    } catch (e) {
      toast.error("Couldn't open credit checkout", { description: (e as Error).message });
    } finally {
      setBuying(null);
    }
  };

  return (
    <Block title="Etude AI account" description="Uses your Etude account credits. Monthly credits refresh every billing cycle; prepaid credits never expire.">
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Checking account…
        </div>
      ) : !st?.signedIn ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">
            Sign in to your Etude account in <a href="#sync" className="font-medium text-foreground underline underline-offset-4">Settings → Sync</a> or <a href="#account" className="font-medium text-foreground underline underline-offset-4">Account</a> to use Etude AI and claim 1,000 free welcome credits.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Sparkles className="size-4 shrink-0 text-highlight" />
            <span className="font-medium">{st.email}</span>
            {wallet && (
              <span className="tabular-nums text-muted-foreground" data-ai-credits={wallet.totalRemaining}>
                · <strong className="text-foreground">{fmtNumber(wallet.totalRemaining)}</strong> credits left
                {wallet.purchasedBalance > 0 ? ` (${fmtNumber(wallet.monthlyRemaining)} monthly + ${fmtNumber(wallet.purchasedBalance)} prepaid)` : ""}
              </span>
            )}
          </div>
          {walletWarning80(wallet) && (
            <p className="text-xs text-warning" role="status">
              You've used over 80% of your monthly AI credits. When credits run out, cards fall back to self-rating until renewal or top-up.
            </p>
          )}
          {models.length > 0 && (
            <Field label="Chat model for Ask Etude" hint="Curated fast models available on Etude AI credits. Use your own API key or ChatGPT for other models.">
              <Select value={provider.model || "__default__"} onValueChange={(v) => onChange({ model: v === "__default__" ? undefined : v })}>
                <SelectTrigger className="phone:h-10 h-9 sm:max-w-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">Automatic (recommended)</SelectItem>
                  {models.map((m) => (
                    <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {purchases && (
            <div className="flex flex-wrap items-center gap-2">
              {webPacks.map((p) => (
                <Button key={p.id} variant="outline" size="sm" className="phone:h-10 h-8 gap-1.5" disabled={buying !== null} onClick={() => void buyWebPack(p.id)}>
                  {buying === p.id ? <Loader2 className="size-3.5 animate-spin" /> : <ExternalLink className="size-3.5" />}
                  Buy {fmtNumber(p.credits)} credits · US${(p.webPrice / 100).toFixed(0)}
                </Button>
              ))}
            </div>
          )}
          {!purchases && canBuyInApp() && storePacks.length > 0 && (
            <AppStoreCreditPacks packs={storePacks} onBought={load} />
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Privacy: unlike end-to-end encrypted Sync, Etude AI sends the card and your answer through Etude's server to OpenRouter so we can meter credits. We don't store your cards or answers on our server.
          </p>
        </div>
      )}
    </Block>
  );
}

function KeysBlock({ ai, saved }: { ai: AiSettings; saved: SettingsResponse }) {
  const vars = keyVars(ai);
  if (serverless()) return <LocalKeysBlock ai={ai} vars={vars.length ? vars : [{ name: "OPENROUTER_API_KEY", usedBy: ["feedback"] }]} saved={saved} />;
  if (!vars.length)
    return (
      <Block title="API keys">
        <p className="text-sm text-muted-foreground">The current setup doesn't need any key.</p>
      </Block>
    );
  return (
    <LocalKeysBlock
      ai={ai}
      vars={vars}
      saved={saved}
      description={
        <>
          Saved to <code className="font-mono text-foreground/90">~/.etude/.env</code>, readable only by you, and used right away. Etude never shows a key again after you save it.
          {" "}From a terminal: <code className="font-mono text-foreground/90">etude settings key set NAME</code> reads the key from stdin.
        </>
      }
    />
  );
}

/** No server here (browser build, phone apps): keys are pasted in and kept in the app's private storage. */
function LocalKeysBlock({ ai, vars, saved, description }: { ai: AiSettings; vars: { name: string; usedBy: string[] }[]; saved: SettingsResponse; description?: React.ReactNode }) {
  const [status, setStatus] = useState<Record<string, boolean>>(saved.keyStatus);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const consent = useAiConsent();
  // A new key turns grading on with its provider: in the iPhone app the person agrees to that provider first.
  const saveKey = (name: string, value: string) => consent.confirm(providersForKey(ai, name), () => void save(name, value));
  const save = async (name: string, value: string) => {
    setBusy(name);
    try {
      await saveApiKey(name, value);
      setStatus((s) => ({ ...s, [name]: !!value.trim() }));
      setValues((v) => ({ ...v, [name]: "" }));
      toast.success(value.trim() ? (serverless() ? `${name} saved on this device` : `${name} saved`) : `${name} removed`);
    } catch (e) {
      toast.error("Couldn't save the key", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Block title="API keys" description={description ?? "Stored only on this device, in the app's private storage. Etude never shows a key again after you save it."}>
      <ul className="flex flex-col gap-4">
        {vars.map((v) => (
          <li key={v.name} className="flex flex-col gap-2" data-local-key={v.name}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {status[v.name] ? <CircleCheck className="size-4 shrink-0 text-success" /> : <CircleAlert className="size-4 shrink-0 text-warning" />}
              <span className="font-mono text-[13px]">{v.name}</span>
              <span className={cn("text-xs", status[v.name] ? "text-success" : "text-warning")}>{status[v.name] ? "set" : "missing"}</span>
              <span className="text-xs text-muted-foreground">· {v.usedBy.join(", ")}</span>
            </div>
            <div className="flex gap-2">
              <Input
                type="password"
                aria-label={`Value for ${v.name}`}
                autoComplete="off"
                spellCheck={false}
                placeholder={status[v.name] ? "Paste a new key to replace it" : "Paste the key"}
                className="phone:h-10 font-mono text-[13px] h-9"
                value={values[v.name] ?? ""}
                onChange={(e) => setValues((x) => ({ ...x, [v.name]: e.target.value }))}
              />
              <Button size="sm" className="phone:h-10 h-9" disabled={busy === v.name || !(values[v.name] ?? "").trim()} onClick={() => saveKey(v.name, values[v.name] ?? "")}>
                Save
              </Button>
              {status[v.name] && (
                <Button size="sm" variant="outline" className="phone:h-10 h-9" disabled={busy === v.name} onClick={() => save(v.name, "")}>
                  Remove
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {consent.dialog}
    </Block>
  );
}

function TestBlock({ ai, saved }: { ai: AiSettings; saved: SettingsResponse }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsaved = JSON.stringify(ai) !== JSON.stringify(saved.ai);
  const consent = useAiConsent();
  const run = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res: TestResult = await api.testAi();
      setResult(res);
      if (res?.verdict?.credits != null || res?.feedback?.credits != null) {
        window.dispatchEvent(new Event(ACCOUNT_EVENT));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };
  const v = result?.verdict;
  const f = result?.feedback;
  const credits = (v?.credits ?? 0) + (f?.credits ?? 0);
  const hasCredits = v?.credits != null || f?.credits != null;
  const cost = (v?.cost ?? 0) + (f?.cost ?? 0);
  const hasCost = !hasCredits && (v?.cost != null || f?.cost != null);
  const sameError = !!result?.verdictError && result.verdictError === result.feedbackError;
  return (
    <Block
      title="Test"
      description={<>Grades the answer “hypertext transfer protocol” to “What does HTTP stand for?” with the saved settings{unsaved ? ". Save first to test your edits" : ""}.</>}
      stackAside
      aside={
        <Button size="sm" variant="outline" className="phone:h-10 gap-1.5 h-8" onClick={() => consent.confirm(aiProvidersOf(saved.ai), () => void run())} disabled={running || unsaved}>
          {running ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
          {running ? "Testing…" : "Run test"}
        </Button>
      }
    >
      {consent.dialog}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {result && sameError && (
        <div className="flex gap-3 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="break-words text-destructive">{result.verdictError}</p>
            {/ is not set$/.test(result.verdictError ?? "") && <p className="mt-1 text-xs text-muted-foreground">Paste it under API keys above, then run the test again.</p>}
          </div>
        </div>
      )}
      {result && !sameError && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TestPart title="Verdict" error={result.verdictError}>
            {v && (
              <>
                <div className="flex items-baseline gap-2">
                  <span className={cn("text-base font-medium capitalize", v.verdict === "correct" ? "text-success" : v.verdict === "partial" ? "text-warning" : "text-danger")}>{v.verdict}</span>
                  <span className="tabular text-sm text-muted-foreground">score {v.score.toFixed(2)}{v.confidence != null ? `, confidence ${v.confidence.toFixed(2)}` : ""}</span>
                </div>
                <Meta model={v.model} ms={v.ms} cost={v.cost} credits={v.credits} />
              </>
            )}
          </TestPart>
          <TestPart title="Feedback" error={result.feedbackError}>
            {f && (
              <>
                <Markdown className="text-sm">{f.feedback}</Markdown>
                <Meta model={f.model} ms={f.ms} cost={f.cost} credits={f.credits} />
              </>
            )}
          </TestPart>
          {hasCredits && <p className="text-xs text-muted-foreground sm:col-span-2">This test used <span className="tabular text-foreground/85">{fmtCredits(credits)}</span> in total.</p>}
          {hasCost && <p className="text-xs text-muted-foreground sm:col-span-2">This test cost <span className="tabular text-foreground/85">{fmtCost(cost)}</span> in total, as reported by the providers.</p>}
        </div>
      )}
    </Block>
  );
}

function TestPart({ title, error, children }: { title: string; error?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-lg border p-3.5", error && "border-destructive/40")}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {error && <CircleAlert className="size-3.5 text-destructive" />}
        {title}
      </div>
      {error ? <p className="break-words text-sm text-destructive">{error}</p> : children}
    </div>
  );
}

function Meta({ model, ms, cost, credits }: { model: string; ms: number; cost?: number; credits?: number }) {
  return (
    <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t pt-2.5 text-xs">
      <dt className="text-muted-foreground">Model</dt>
      <dd className="min-w-0 break-all font-mono text-foreground/85">{model}</dd>
      <dt className="text-muted-foreground">Time</dt>
      <dd className="tabular text-foreground/85">{fmtMs(ms)}</dd>
      {credits != null ? (
        <>
          <dt className="text-muted-foreground">Cost</dt>
          <dd className="tabular text-foreground/85">{fmtCredits(credits)}</dd>
        </>
      ) : cost != null && (
        <>
          <dt className="text-muted-foreground">Cost</dt>
          <dd className="tabular text-foreground/85">{fmtCost(cost)}</dd>
        </>
      )}
    </dl>
  );
}

const fmtCredits = (n: number) => `${fmtNumber(n)} ${n === 1 ? "credit" : "credits"}`;

// Two significant digits, written out: $0.0000057 reads better than 5.7e-6.
const fmtCost = (c: number) => (c <= 0 ? "$0" : `$${c.toFixed(Math.min(10, Math.max(2, 1 - Math.floor(Math.log10(c)))))}`);

const fmtMs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
