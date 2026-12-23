// Settings → AI: grading (providers, presets, key status and a live test), then Ask's agents and their providers.
import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, FlaskConical, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { LocalAgents, useLocalAgents } from "@/components/local-agents";
import { AskSettings } from "@/components/settings-agents";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Markdown } from "@/components/markdown";
import { toast } from "sonner";
import { fmtFixed, fmtNumber, fmtUsd, t as translate, useI18n, type TranslateFn } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { account, chatModelsOf, openOutsideAsync, walletWarning80, type AccountStatus, type CreditPackId } from "@/lib/account";
import { chatGptSignInHere, saveApiKey, serverless } from "@/lib/native";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { canBuyInApp, inAppCreditPackIds, STOREKIT_EVENT } from "@/lib/storekit";
import { AppStoreCreditPacks } from "@/components/app-store-plans";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { cn } from "@/lib/utils";
import { BigSwitch, Block, Disclosure, Field, Group, NumberField, Section, TextField, rich, translateSettingsError } from "@/components/settings-ui";
import { ChatGptBlock } from "@/components/settings-chatgpt";
import { AiConsentBlocks, useAiConsent } from "@/components/ai-consent";
import {
  aiProvidersOf,
  directProviderById,
  isAnthropic,
  isChatGpt,
  isEtudeCloud,
  isOpenAiChat,
  keyVars,
  LOCAL_SERVER_PRESETS,
  matchPreset,
  normalizeChatCompletionsUrl,
  presetAi,
  providersForKey,
  usesDecisionModel,
  type AiSettings,
  type AnthropicProvider,
  type ChatGptProvider,
  type ChatProvider,
  type DirectProviderSpec,
  type Errors,
  type EtudeCloudProvider,
  type OpenAiChatProvider,
  type PresetId,
  type SettingsResponse,
  type TestResult,
} from "@/components/settings-model";

import { AI_KEYS_EVENT } from "@/lib/ai-settings-events";

const PRESETS: { id: PresetId; label?: string; labelKey?: string; hintKey: string }[] = [
  { id: "etude", labelKey: "settings.ai.preset.etudeLabel", hintKey: "settings.ai.preset.etudeHint" },
  { id: "openrouter", label: "OpenRouter", hintKey: "settings.ai.preset.openrouterHint" },
  { id: "anthropic", label: "Anthropic", hintKey: "settings.ai.preset.anthropicHint" },
  { id: "openai", label: "OpenAI", hintKey: "settings.ai.preset.openaiHint" },
  { id: "gemini", label: "Google Gemini", hintKey: "settings.ai.preset.geminiHint" },
  { id: "chatgpt", label: "ChatGPT", hintKey: "settings.ai.preset.chatgptHint" },
  { id: "local", labelKey: "settings.ai.preset.localLabel", hintKey: "settings.ai.preset.localHint" },
];

const USED_BY_KEYS: Record<string, string> = {
  verdicts: "settings.ai.keys.usedBy.verdicts",
  feedback: "settings.ai.keys.usedBy.feedback",
  "verdicts and feedback": "settings.ai.keys.usedBy.verdictsAndFeedback",
  drawings: "settings.ai.keys.usedBy.drawings",
};

const VERDICT_KEYS: Record<string, string> = {
  correct: "settings.ai.test.verdict.correct",
  partial: "settings.ai.test.verdict.partial",
  incorrect: "settings.ai.test.verdict.incorrect",
};

const sec = (ms: number | undefined) => (ms == null ? undefined : ms / 1000);
const ms = (s: number) => (Number.isNaN(s) ? NaN : Math.round(s * 1000));

export function AiSection({ ai, saved, errors, onChange, onConnected }: { ai: AiSettings; saved: SettingsResponse; errors: Errors; onChange(ai: AiSettings): void; onConnected(): void }) {
  const local = useLocalAgents();
  const { t } = useI18n();
  const defaults = saved.defaults?.ai;
  const preset = matchPreset(ai, defaults);
  const decisionOn = usesDecisionModel(ai);
  const set = (patch: Partial<AiSettings>) => onChange({ ...ai, ...patch });
  const fb = ai.feedback;
  const fbOpen = isOpenAiChat(fb) ? fb : null;
  const fbAnth = isAnthropic(fb) ? fb : null;
  const fbGpt = isChatGpt(fb) ? fb : null;
  const fbEtude = isEtudeCloud(fb) ? fb : null;
  const setFb = (patch: Partial<OpenAiChatProvider>) => set({ feedback: { ...(fbOpen ?? { kind: "openai-chat", url: "", model: "" }), ...patch } });
  const setFbAnth = (patch: Partial<AnthropicProvider>) => set({ feedback: { ...(fbAnth ?? { kind: "anthropic", url: "https://api.anthropic.com/v1/messages", model: "", apiKeyEnv: "ANTHROPIC_API_KEY" }), ...patch } });
  const directSpec = preset === "anthropic" || preset === "openai" || preset === "gemini" ? directProviderById(preset) ?? null : null;
  const visionOpen = isOpenAiChat(ai.vision) ? ai.vision : null;
  const visionTarget = ai.vision ?? (fb?.vision ? fb : null);

  // Endpoints stay folded unless something in them needs fixing or the setup matches no preset.
  const endpointError = Object.keys(errors).some((k) => /^(decision|feedback|vision)\./.test(k) && k !== "feedback.model" && !(preset === "local" && k === "feedback.url"));
  const presets = PRESETS.filter((p) => (chatGptSignInHere() || p.id !== "chatgpt") && (!isNativeApp() || p.id !== "local"));
  const err = (k: string) => translateSettingsError(errors[k], t);

  return (
    <Section id="ai" title={t("settings.ai.title")} bare>
      <div className="flex flex-col gap-7">
        <Group>
          <Block title={t("wave1.assistant")} aside={<BigSwitch aria-label={t("wave1.assistant")} checked={ai.assistantEnabled !== false} onCheckedChange={(assistantEnabled) => set({ assistantEnabled })} />} />
          <Block title={t("wave1.grading")} aside={<BigSwitch aria-label={t("wave1.grading")} checked={ai.gradingEnabled !== false} onCheckedChange={(gradingEnabled) => set({ gradingEnabled })} />} />
          <Block title={t("wave1.floatingAsk")} aside={<BigSwitch aria-label={t("wave1.floatingAsk")} disabled={ai.assistantEnabled === false} checked={ai.floatingAsk !== false} onCheckedChange={(floatingAsk) => set({ floatingAsk })} />} />
        </Group>
        <LocalAgents scan={local} enabled={saved.ai.assistantEnabled !== false} onConnected={onConnected} />
        <Group title={t("settings.ai.whoGrades")}>
          <div role="radiogroup" aria-label={t("settings.ai.whoGrades")} data-settings-row className="settings-block relative first:rounded-t-[16px] last:rounded-b-[16px]">
            <span data-settings-title className="sr-only">{t("settings.ai.quickSetup")}</span>
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={preset === p.id}
                data-preset={p.id}
                onClick={() => defaults && onChange(presetAi(p.id, defaults, ai))}
                disabled={!defaults}
                className="group relative flex w-full items-start gap-3.5 px-[18px] py-3 text-left transition-colors first:rounded-t-[16px] hover:bg-accent/50 disabled:opacity-50 sm:px-[18px] [&+&]:border-t [&+&]:border-[var(--et-hairline)]"
              >
                <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full ring-[1.5px] ring-muted-foreground/45 ring-inset", preset === p.id && "ring-foreground")}>
                  {preset === p.id && <span className="size-2 rounded-full bg-foreground" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[14px] leading-[1.35] font-[540]", preset === p.id ? "text-foreground" : "text-foreground/90")}>{p.labelKey ? t(p.labelKey) : p.label}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-muted-foreground">{t(p.hintKey)}</span>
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
              <p className="text-sm text-warning">{t("settings.ai.chatgptDesktopOnly")}</p>
            </Block>
          )}
          {fbGpt && chatGptSignInHere() && (
            <ChatGptBlock
              provider={fbGpt}
              error={errors["feedback.model"]}
              onChange={(patch: Partial<ChatGptProvider>) => set({ feedback: { ...fbGpt, ...patch } })}
            />
          )}
          {directSpec && (fbOpen || fbAnth) && (
            <DirectModelBlock
              spec={directSpec}
              model={(fbAnth ?? fbOpen)!.model}
              error={err("feedback.model")}
              onChange={(model) => (fbAnth ? setFbAnth({ model }) : setFb({ model }))}
            />
          )}
          {preset === "local" && fbOpen && !isNativeApp() && (
            <LocalGradingBlock
              url={fbOpen.url}
              model={fbOpen.model}
              urlError={err("feedback.url")}
              modelError={err("feedback.model")}
              onChange={(patch) => setFb(patch)}
            />
          )}
          {!fbEtude && (preset !== "local" || keyVars(ai).length > 0) && <KeysBlock ai={ai} saved={saved} />}
          <AiConsentBlocks savedAi={saved.ai} />
        </Group>

        <Group title={t("settings.ai.feedback.title")}>
          <Block>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("settings.ai.feedback.autoLabel")} hint={fbEtude ? t("settings.ai.feedback.autoHintEtude") : undefined}>
                <Select value={ai.autoFeedback} onValueChange={(v) => set({ autoFeedback: v as AiSettings["autoFeedback"] })}>
                  <SelectTrigger className="phone:h-10 w-full h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="wrong-or-partial">{t("settings.ai.feedback.autoWrongOrPartial")}</SelectItem>
                    <SelectItem value="ai-graded">{t("settings.ai.feedback.autoAiGraded")}</SelectItem>
                    <SelectItem value="always">{t("settings.ai.feedback.autoAlways")}</SelectItem>
                    <SelectItem value="never">{t("settings.ai.feedback.autoNever")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <TextField
                label={t("settings.ai.feedback.languageLabel")}
                value={ai.language}
                error={err("language")}
                hint={t("settings.ai.feedback.languageHint")}
                onChange={(v) => set({ language: v })}
              />
            </div>
          </Block>
        </Group>

        {ai.gradingEnabled !== false && saved.ai.gradingEnabled !== false && (
          <Group title={t("settings.ai.tryIt")}>
            <TestBlock ai={ai} saved={saved} />
          </Group>
        )}

        <Disclosure id="ai-endpoints" title={t("settings.ai.endpoints.title")} open={endpointError} defaultOpen={!preset && !fbGpt && !fbEtude}>
          <Group
            note={rich(t("settings.ai.endpoints.note"), {
              e1: (c) => <em>{c}</em>,
              e2: (c) => <em>{c}</em>,
              e3: (c) => <em>{c}</em>,
            })}
          >
            <Block
              title={t("settings.ai.decision.title")}
              description={
                ai.decision?.kind === "etude-cloud"
                  ? t("settings.ai.decision.descriptionEtude")
                  : decisionOn
                    ? rich(t("settings.ai.decision.descriptionOpenRouter"), {
                        code: (c) => <code className="font-mono">{c}</code>,
                      })
                    : t("settings.ai.decision.descriptionOff")
              }
              aside={
                ai.decision?.kind === "etude-cloud" ? undefined : (
                  <BigSwitch
                    checked={decisionOn}
                    aria-label={t("settings.ai.decision.switchAria")}
                    onCheckedChange={(on) =>
                      set({ decision: on ? { ...(defaults?.decision ?? { kind: "openrouter-decisions" }), ...(ai.decision?.kind === "openrouter-decisions" ? ai.decision : {}), kind: "openrouter-decisions" } : null })
                    }
                  />
                )
              }
            >
              {decisionOn && ai.decision && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label={t("settings.ai.field.url")} mono className="sm:col-span-2" value={ai.decision.url ?? ""} error={err("decision.url")} onChange={(v) => set({ decision: { ...ai.decision!, url: v } })} />
                  <TextField label={t("settings.ai.field.model")} mono value={ai.decision.model ?? ""} error={err("decision.model")} onChange={(v) => set({ decision: { ...ai.decision!, model: v } })} placeholder="liquid/d1-ultra" />
                  <TextField
                    label={t("settings.ai.field.apiKeyVar")}
                    mono
                    value={ai.decision.apiKeyEnv ?? ""}
                    error={err("decision.apiKeyEnv")}
                    onChange={(v) => set({ decision: { ...ai.decision!, apiKeyEnv: v } })}
                    placeholder="OPENROUTER_API_KEY"
                  />
                  <NumberField label={t("settings.ai.field.timeout")} suffix="s" value={sec(ai.decision.timeoutMs ?? 8000)} error={err("decision.timeoutMs")} onChange={(v) => set({ decision: { ...ai.decision!, timeoutMs: ms(v) } })} />
                </div>
              )}
            </Block>

            <Block
              title={t("settings.ai.feedbackModel.title")}
              description={fbEtude ? t("settings.ai.feedbackModel.descriptionEtude") : fbGpt ? t("settings.ai.feedbackModel.descriptionChatGpt") : t("settings.ai.feedbackModel.descriptionCustom")}
            >
              {fb ? (
                fbEtude ? (
                  <p className="text-sm text-muted-foreground">{t("settings.ai.feedbackModel.managedNote")}</p>
                ) : fbGpt ? (
                  <div className="flex items-center justify-between gap-4">
                    <label htmlFor="fb-vision" className="min-w-0">
                      <span className="block text-sm">{t("settings.ai.feedbackModel.acceptsImages")}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("settings.ai.feedbackModel.acceptsImagesHintGpt")}</span>
                    </label>
                    <BigSwitch id="fb-vision" checked={fbGpt.vision !== false} onCheckedChange={(v) => set({ feedback: { ...fbGpt, vision: v } })} />
                  </div>
                ) : fbAnth ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("settings.ai.field.protocol")} className="sm:col-span-2">
                    <Select
                      value="anthropic"
                      onValueChange={(v) => {
                        if (v === "openai-chat") {
                          set({
                            feedback: {
                              kind: "openai-chat",
                              url: "https://api.openai.com/v1/chat/completions",
                              model: fbAnth.model,
                              apiKeyEnv: fbAnth.apiKeyEnv === "ANTHROPIC_API_KEY" ? "OPENAI_API_KEY" : fbAnth.apiKeyEnv,
                              vision: fbAnth.vision,
                              temperature: fbAnth.temperature,
                              timeoutMs: fbAnth.timeoutMs,
                            },
                          });
                        }
                      }}
                    >
                      <SelectTrigger className="phone:h-10 h-9 w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai-chat">{t("settings.ai.field.protocolOpenAi")}</SelectItem>
                        <SelectItem value="anthropic">{t("settings.ai.field.protocolAnthropic")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <TextField label={t("settings.ai.field.url")} mono className="sm:col-span-2" value={fbAnth.url ?? ""} error={err("feedback.url")} onChange={(v) => setFbAnth({ url: v })} placeholder="https://api.anthropic.com/v1/messages" />
                  <TextField label={t("settings.ai.field.model")} mono value={fbAnth.model} error={err("feedback.model")} onChange={(v) => setFbAnth({ model: v })} placeholder="claude-sonnet-4-6" />
                  <TextField
                    label={t("settings.ai.field.apiKeyVar")}
                    mono
                    value={fbAnth.apiKeyEnv ?? ""}
                    error={err("feedback.apiKeyEnv")}
                    hint={!fbAnth.apiKeyEnv ? t("settings.ai.field.apiKeyVarEmptyHint") : undefined}
                    onChange={(v) => setFbAnth({ apiKeyEnv: v })}
                    placeholder="ANTHROPIC_API_KEY"
                  />
                  <NumberField label={t("settings.ai.field.timeout")} suffix="s" value={sec(fbAnth.timeoutMs ?? 45000)} error={err("feedback.timeoutMs")} onChange={(v) => setFbAnth({ timeoutMs: ms(v) })} />
                  <NumberField label={t("settings.ai.field.temperature")} step={0.1} value={fbAnth.temperature ?? 0.3} error={err("feedback.temperature")} hint={t("settings.ai.field.temperatureHint")} onChange={(v) => setFbAnth({ temperature: v })} />
                  <div className="flex items-center justify-between gap-4 border-t border-[var(--et-hairline)] pt-4 sm:col-span-2">
                    <label htmlFor="fb-vision" className="min-w-0">
                      <span className="block text-sm">{t("settings.ai.feedbackModel.acceptsImages")}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("settings.ai.feedbackModel.acceptsImagesHintCustom")}</span>
                    </label>
                    <BigSwitch id="fb-vision" checked={fbAnth.vision !== false} onCheckedChange={(v) => setFbAnth({ vision: v })} />
                  </div>
                </div>
                ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("settings.ai.field.protocol")} className="sm:col-span-2">
                    <Select
                      value="openai-chat"
                      onValueChange={(v) => {
                        if (v === "anthropic") {
                          const spec = directProviderById("anthropic")!;
                          set({
                            feedback: {
                              kind: "anthropic",
                              url: spec.url,
                              model: spec.defaultModel,
                              apiKeyEnv: spec.apiKeyEnv,
                              vision: true,
                              temperature: Math.min(1, fbOpen?.temperature ?? 0.3),
                              timeoutMs: fbOpen?.timeoutMs ?? 45000,
                            },
                          });
                        }
                      }}
                    >
                      <SelectTrigger className="phone:h-10 h-9 w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai-chat">{t("settings.ai.field.protocolOpenAi")}</SelectItem>
                        <SelectItem value="anthropic">{t("settings.ai.field.protocolAnthropic")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <TextField label={t("settings.ai.field.url")} mono className="sm:col-span-2" value={fbOpen?.url ?? ""} error={err("feedback.url")} onChange={(v) => setFb({ url: v })} placeholder="https://openrouter.ai/api/v1/chat/completions" />
                  <TextField label={t("settings.ai.field.model")} mono value={fbOpen?.model ?? ""} error={err("feedback.model")} onChange={(v) => setFb({ model: v })} placeholder={preset === "local" ? t("settings.ai.field.localModelPlaceholder") : ""} />
                  <TextField
                    label={t("settings.ai.field.apiKeyVar")}
                    mono
                    value={fbOpen?.apiKeyEnv ?? ""}
                    error={err("feedback.apiKeyEnv")}
                    hint={!fbOpen?.apiKeyEnv ? t("settings.ai.field.apiKeyVarEmptyHint") : undefined}
                    onChange={(v) => setFb({ apiKeyEnv: v })}
                    placeholder={t("settings.ai.field.nonePlaceholder")}
                  />
                  <NumberField label={t("settings.ai.field.timeout")} suffix="s" value={sec(fbOpen?.timeoutMs ?? 45000)} error={err("feedback.timeoutMs")} onChange={(v) => setFb({ timeoutMs: ms(v) })} />
                  <NumberField label={t("settings.ai.field.temperature")} step={0.1} value={fbOpen?.temperature ?? 0.3} error={err("feedback.temperature")} hint={t("settings.ai.field.temperatureHint")} onChange={(v) => setFb({ temperature: v })} />
                  <div className="flex items-center justify-between gap-4 border-t border-[var(--et-hairline)] pt-4 sm:col-span-2">
                    <label htmlFor="fb-vision" className="min-w-0">
                      <span className="block text-sm">{t("settings.ai.feedbackModel.acceptsImages")}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("settings.ai.feedbackModel.acceptsImagesHintCustom")}</span>
                    </label>
                    <BigSwitch id="fb-vision" checked={!!fbOpen?.vision} onCheckedChange={(v) => setFb({ vision: v })} />
                  </div>
                </div>
                )
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
                  {t("settings.ai.feedbackModel.missing")}
                  <Button size="sm" variant="outline" onClick={() => defaults?.feedback && set({ feedback: structuredClone(defaults.feedback) })}>{t("settings.ai.feedbackModel.addDefault")}</Button>
                </div>
              )}
            </Block>

            <Block
              title={t("settings.ai.vision.title")}
              description={
                ai.vision
                  ? t("settings.ai.vision.descriptionSeparate")
                  : visionTarget
                    ? t("settings.ai.vision.descriptionFeedback")
                    : t("settings.ai.vision.descriptionNone")
              }
              aside={
                <BigSwitch
                  checked={!!ai.vision}
                  aria-label={t("settings.ai.vision.switchAria")}
                  onCheckedChange={(on) => set({ vision: on ? { kind: "openai-chat", url: fbOpen?.url ?? "", model: "", apiKeyEnv: fbOpen?.apiKeyEnv, vision: true, temperature: 0.3, timeoutMs: 60000 } : null })}
                />
              }
            >
              {visionOpen && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label={t("settings.ai.field.url")} mono className="sm:col-span-2" value={visionOpen.url} error={err("vision.url")} onChange={(v) => set({ vision: { ...visionOpen, url: v } })} />
                  <TextField label={t("settings.ai.field.model")} mono value={visionOpen.model} error={err("vision.model")} onChange={(v) => set({ vision: { ...visionOpen, model: v } })} />
                  <TextField label={t("settings.ai.field.apiKeyVar")} mono value={visionOpen.apiKeyEnv ?? ""} error={err("vision.apiKeyEnv")} onChange={(v) => set({ vision: { ...visionOpen, apiKeyEnv: v } })} placeholder={t("settings.ai.field.nonePlaceholder")} />
                  <NumberField label={t("settings.ai.field.timeout")} suffix="s" value={sec(visionOpen.timeoutMs ?? 45000)} error={err("vision.timeoutMs")} onChange={(v) => set({ vision: { ...visionOpen, timeoutMs: ms(v) } })} />
                </div>
              )}
            </Block>
          </Group>
        </Disclosure>

        {ai.assistantEnabled !== false && <AskSettings saved={saved} hermes={local.result} />}
      </div>
    </Section>
  );
}

function DirectModelBlock({
  spec,
  model,
  error,
  onChange,
}: {
  spec: DirectProviderSpec;
  model: string;
  error?: string;
  onChange(model: string): void;
}) {
  const { t } = useI18n();
  return (
    <Block title={t("settings.ai.direct.modelTitle")} description={t("settings.ai.direct.modelHint", { provider: spec.label })}>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {spec.fallbackModels.map((m) => {
            const active = model === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange(m.id)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-foreground/50 bg-foreground/10 text-foreground"
                    : "border-border/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {m.name}
              </button>
            );
          })}
        </div>
        <TextField label={t("settings.ai.field.model")} mono value={model} error={error} onChange={onChange} placeholder={spec.defaultModel} />
      </div>
    </Block>
  );
}

function LocalGradingBlock({
  url,
  model,
  urlError,
  modelError,
  onChange,
}: {
  url: string;
  model: string;
  urlError?: string;
  modelError?: string;
  onChange(patch: Partial<OpenAiChatProvider>): void;
}) {
  const { t } = useI18n();
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<{ id: string; label: string; chatUrl: string; models: string[] }[] | null>(null);

  const detect = async () => {
    setDetecting(true);
    try {
      const res = await api.detectLocalAi();
      const found = res.servers.filter((s) => s.reachable);
      setDetected(found);
      const first = found.find((s) => s.models.length > 0) ?? found[0];
      if (first) {
        onChange({ url: first.chatUrl, ...(first.models[0] ? { model: first.models[0] } : {}) });
      }
    } catch {
      setDetected([]);
    } finally {
      setDetecting(false);
    }
  };

  const models = detected?.flatMap((s) => s.models.map((m) => ({ server: s, model: m }))) ?? [];

  return (
    <Block
      title={t("settings.ai.local.title")}
      description={t("settings.ai.local.description")}
      stackAside
      aside={
        !serverless() ? (
          <Button size="sm" variant="outline" className="phone:h-10 h-8 gap-1.5" disabled={detecting} onClick={() => void detect()} data-local-detect>
            {detecting ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {detecting ? t("settings.ai.local.detecting") : t("settings.ai.local.detect")}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          {LOCAL_SERVER_PRESETS.map((p) => {
            const active = normalizeChatCompletionsUrl(url) === p.chatUrl;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange({ url: p.chatUrl })}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-foreground/50 bg-foreground/10 text-foreground"
                    : "border-border/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {detected && models.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t("settings.ai.local.detectedModels")}</span>
            <div className="flex flex-wrap gap-1.5">
              {models.map(({ server, model: m }) => {
                const active = model === m && normalizeChatCompletionsUrl(url) === server.chatUrl;
                return (
                  <button
                    key={`${server.chatUrl}:${m}`}
                    type="button"
                    onClick={() => onChange({ url: server.chatUrl, model: m })}
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-mono text-xs transition-colors",
                      active
                        ? "border-foreground/50 bg-foreground/10 text-foreground"
                        : "border-border/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                    )}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {detected && detected.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("settings.ai.local.noneFound")}</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("settings.ai.field.url")} mono className="sm:col-span-2" value={url} error={urlError} onChange={(v) => onChange({ url: v })} placeholder={LOCAL_SERVER_PRESETS[0].chatUrl} />
          <TextField label={t("settings.ai.field.model")} mono className="sm:col-span-2" value={model} error={modelError} onChange={(v) => onChange({ model: v })} placeholder={t("settings.ai.field.localModelPlaceholder")} />
        </div>
      </div>
    </Block>
  );
}

function EtudeAiBlock({ provider, onChange }: { provider: EtudeCloudProvider; onChange(patch: Partial<EtudeCloudProvider>): void }) {
  const { t } = useI18n();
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
  const welcomeCredits = st?.offering?.catalog?.plans?.find((p) => p.id === "free")?.welcomeCredits ?? 0;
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
      toast.error(t("settings.ai.etude.checkoutFailed"), { description: (e as Error).message });
    } finally {
      setBuying(null);
    }
  };

  return (
    <Block title={t("settings.ai.etude.title")} description={t("settings.ai.etude.description")}>
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {t("settings.ai.etude.checkingAccount")}
        </div>
      ) : !st?.signedIn ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">
            {rich(
              welcomeCredits > 0
                ? t("settings.ai.etude.signInPromptCredits", { credits: fmtNumber(welcomeCredits) })
                : t("settings.ai.etude.signInPrompt"),
              {
                sync: (c) => <a href="#sync" className="font-medium text-foreground underline underline-offset-4">{c}</a>,
                account: (c) => <a href="#account" className="font-medium text-foreground underline underline-offset-4">{c}</a>,
              },
            )}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Sparkles className="size-4 shrink-0 text-highlight" />
            <span className="font-medium">{st.email}</span>
            {wallet && wallet.plan !== "free" && (
              <span className="tabular-nums text-muted-foreground" data-ai-credits={wallet.totalRemaining}>
                {rich(t("settings.ai.etude.creditsLeft", { count: wallet.totalRemaining, n: fmtNumber(wallet.totalRemaining) }), {
                  b: (c) => <strong className="text-foreground">{c}</strong>,
                })}
                {wallet.purchasedBalance > 0
                  ? t("settings.ai.etude.creditsBreakdown", {
                      monthly: fmtNumber(wallet.monthlyRemaining),
                      prepaid: fmtNumber(wallet.purchasedBalance),
                    })
                  : ""}
              </span>
            )}
          </div>
          {wallet && wallet.plan !== "free" && walletWarning80(wallet) && (
            <p className="text-xs text-warning" role="status">
              {t("settings.ai.etude.warning80")}
            </p>
          )}
          {models.length > 0 && (
            <Field label={t("settings.ai.etude.chatModelLabel")} hint={t("settings.ai.etude.chatModelHint")}>
              <Select value={provider.model || "__default__"} onValueChange={(v) => onChange({ model: v === "__default__" ? undefined : v })}>
                <SelectTrigger className="phone:h-10 h-9 sm:max-w-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">{t("settings.ai.etude.chatModelAuto")}</SelectItem>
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
                  {t("settings.ai.etude.buyPack", { count: p.credits, credits: fmtNumber(p.credits), price: fmtUsd(p.webPrice / 100, 0) })}
                </Button>
              ))}
            </div>
          )}
          {!purchases && canBuyInApp() && storePacks.length > 0 && (
            <AppStoreCreditPacks packs={storePacks} onBought={load} />
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("settings.ai.etude.privacyNote")}
          </p>
        </div>
      )}
    </Block>
  );
}

function KeysBlock({ ai, saved }: { ai: AiSettings; saved: SettingsResponse }) {
  const { t } = useI18n();
  const vars = keyVars(ai);
  if (serverless()) return <LocalKeysBlock ai={ai} vars={vars.length ? vars : [{ name: "OPENROUTER_API_KEY", usedBy: ["feedback"] }]} saved={saved} />;
  if (!vars.length)
    return (
      <Block title={t("settings.ai.keys.title")}>
        <p className="text-sm text-muted-foreground">{t("settings.ai.keys.noneNeeded")}</p>
      </Block>
    );
  return (
    <LocalKeysBlock
      ai={ai}
      vars={vars}
      saved={saved}
      description={rich(t("settings.ai.keys.descriptionLocal"), {
        c1: (c) => <code className="font-mono text-foreground/90">{c}</code>,
        c2: (c) => <code className="font-mono text-foreground/90">{c}</code>,
      })}
    />
  );
}

/** No server here (browser build, phone apps): keys are pasted in and kept in the app's private storage. */
function LocalKeysBlock({ ai, vars, saved, description }: { ai: AiSettings; vars: { name: string; usedBy: string[] }[]; saved: SettingsResponse; description?: React.ReactNode }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Record<string, boolean>>(saved.keyStatus);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const consent = useAiConsent();
  useEffect(() => setStatus((prev) => ({ ...prev, ...saved.keyStatus })), [saved.keyStatus]);
  useEffect(() => {
    const onKeys = (e: Event) => {
      const detail = (e as CustomEvent<{ name: string; set: boolean }>).detail;
      if (detail?.name) setStatus((s) => ({ ...s, [detail.name]: detail.set }));
    };
    window.addEventListener(AI_KEYS_EVENT, onKeys);
    return () => window.removeEventListener(AI_KEYS_EVENT, onKeys);
  }, []);
  // A new key turns grading on with its provider: in the iPhone app the person agrees to that provider first.
  const saveKey = (name: string, value: string) => consent.confirm(providersForKey(ai, name), () => void save(name, value));
  const save = async (name: string, value: string) => {
    setBusy(name);
    try {
      await saveApiKey(name, value);
      const isSet = !!value.trim();
      setStatus((s) => ({ ...s, [name]: isSet }));
      setValues((v) => ({ ...v, [name]: "" }));
      window.dispatchEvent(new CustomEvent(AI_KEYS_EVENT, { detail: { name, set: isSet } }));
      toast.success(
        isSet
          ? (serverless() ? t("settings.ai.keys.savedOnDevice", { name }) : t("settings.ai.keys.saved", { name }))
          : t("settings.ai.keys.removed", { name }),
      );
    } catch (e) {
      toast.error(t("settings.ai.keys.saveFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Block title={t("settings.ai.keys.title")} description={description ?? t("settings.ai.keys.descriptionDevice")}>
      <ul className="flex flex-col gap-4">
        {vars.map((v) => (
          <li key={v.name} className="flex flex-col gap-2" data-local-key={v.name}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {status[v.name] ? <CircleCheck className="size-4 shrink-0 text-success" /> : <CircleAlert className="size-4 shrink-0 text-warning" />}
              <span className="font-mono text-[13px]">{v.name}</span>
              <span className={cn("text-xs", status[v.name] ? "text-success" : "text-warning")}>{status[v.name] ? t("settings.ai.keys.statusSet") : t("settings.ai.keys.statusMissing")}</span>
              <span className="text-xs text-muted-foreground">· {v.usedBy.map((u) => (USED_BY_KEYS[u] ? t(USED_BY_KEYS[u]) : u)).join(", ")}</span>
            </div>
            <div className="flex gap-2">
              <Input
                type="password"
                aria-label={t("settings.ai.keys.inputAria", { name: v.name })}
                autoComplete="off"
                spellCheck={false}
                placeholder={status[v.name] ? t("settings.ai.keys.placeholderReplace") : t("settings.ai.keys.placeholderPaste")}
                className="phone:h-10 font-mono text-[13px] h-9"
                value={values[v.name] ?? ""}
                onChange={(e) => setValues((x) => ({ ...x, [v.name]: e.target.value }))}
              />
              <Button size="sm" className="phone:h-10 h-9" disabled={busy === v.name || !(values[v.name] ?? "").trim()} onClick={() => saveKey(v.name, values[v.name] ?? "")}>
                {t("settings.common.save")}
              </Button>
              {status[v.name] && (
                <Button size="sm" variant="outline" className="phone:h-10 h-9" disabled={busy === v.name} onClick={() => save(v.name, "")}>
                  {t("settings.common.remove")}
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
  const { t } = useI18n();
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
      title={t("settings.ai.test.title")}
      description={unsaved ? t("settings.ai.test.descriptionUnsaved") : t("settings.ai.test.description")}
      stackAside
      aside={
        <Button size="sm" variant="outline" className="phone:h-10 gap-1.5 h-8" onClick={() => consent.confirm(aiProvidersOf(saved.ai), () => void run())} disabled={running || unsaved}>
          {running ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
          {running ? t("settings.ai.test.testing") : t("settings.ai.test.runButton")}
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
            {/ is not set$/.test(result.verdictError ?? "") && <p className="mt-1 text-xs text-muted-foreground">{t("settings.ai.test.missingKeyHint")}</p>}
          </div>
        </div>
      )}
      {result && !sameError && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TestPart title={t("settings.ai.test.verdictTitle")} error={result.verdictError}>
            {v && (
              <>
                <div className="flex items-baseline gap-2">
                  <span className={cn("text-base font-medium capitalize", v.verdict === "correct" ? "text-success" : v.verdict === "partial" ? "text-warning" : "text-danger")}>
                    {VERDICT_KEYS[v.verdict] ? t(VERDICT_KEYS[v.verdict]) : v.verdict}
                  </span>
                  <span className="tabular text-sm text-muted-foreground">
                    {v.confidence != null
                      ? t("settings.ai.test.scoreConfidence", { score: fmtFixed(v.score, 2), confidence: fmtFixed(v.confidence, 2) })
                      : t("settings.ai.test.score", { score: fmtFixed(v.score, 2) })}
                  </span>
                </div>
                <Meta model={v.model} ms={v.ms} cost={v.cost} credits={v.credits} />
              </>
            )}
          </TestPart>
          <TestPart title={t("settings.ai.feedback.title")} error={result.feedbackError}>
            {f && (
              <>
                <Markdown className="text-sm">{f.feedback}</Markdown>
                <Meta model={f.model} ms={f.ms} cost={f.cost} credits={f.credits} />
              </>
            )}
          </TestPart>
          {hasCredits && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {rich(t("settings.ai.test.totalCredits", { credits: fmtCredits(credits, t) }), {
                v: (c) => <span className="tabular text-foreground/85">{c}</span>,
              })}
            </p>
          )}
          {hasCost && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {rich(t("settings.ai.test.totalCost", { cost: fmtCost(cost) }), {
                v: (c) => <span className="tabular text-foreground/85">{c}</span>,
              })}
            </p>
          )}
        </div>
      )}
    </Block>
  );
}

function TestPart({ title, error, children }: { title: string; error?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-[12px] border border-transparent bg-foreground/[0.04] p-3.5", error && "border-destructive/40")}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {error && <CircleAlert className="size-3.5 text-destructive" />}
        {title}
      </div>
      {error ? <p className="break-words text-sm text-destructive">{error}</p> : children}
    </div>
  );
}

function Meta({ model, ms, cost, credits }: { model: string; ms: number; cost?: number; credits?: number }) {
  const { t } = useI18n();
  return (
    <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t pt-2.5 text-xs">
      <dt className="text-muted-foreground">{t("settings.ai.field.model")}</dt>
      <dd className="min-w-0 break-all font-mono text-foreground/85">{model}</dd>
      <dt className="text-muted-foreground">{t("settings.ai.test.metaTime")}</dt>
      <dd className="tabular text-foreground/85">{fmtMs(ms, t)}</dd>
      {credits != null ? (
        <>
          <dt className="text-muted-foreground">{t("settings.ai.test.metaCost")}</dt>
          <dd className="tabular text-foreground/85">{fmtCredits(credits, t)}</dd>
        </>
      ) : cost != null && (
        <>
          <dt className="text-muted-foreground">{t("settings.ai.test.metaCost")}</dt>
          <dd className="tabular text-foreground/85">{fmtCost(cost)}</dd>
        </>
      )}
    </dl>
  );
}

const fmtCredits = (n: number, t: TranslateFn = translate) => t("settings.ai.test.credits", { count: n, n: fmtNumber(n) });

// Two significant digits, written out: $0.0000057 reads better than 5.7e-6.
const fmtCost = (c: number) => c <= 0 ? fmtUsd(0, 0, "$") : fmtUsd(c, Math.min(10, Math.max(2, 1 - Math.floor(Math.log10(c)))), "$");

const fmtMs = (ms: number, t: TranslateFn = translate) => t("settings.ai.test.seconds", { n: fmtFixed(ms / 1000, ms < 10_000 ? 2 : 1) });
