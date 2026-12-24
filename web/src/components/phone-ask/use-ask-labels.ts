import { useMemo } from "react";
import { displayProfileName } from "@/components/agent-avatar";
import { shortModelName } from "../phone-ask-starters";
import type { AssistantContent, ChatControl } from "@/lib/agent";
import { isGenericModelName } from "./model";
import type { Message, ModelGroup } from "@/lib/agent";
import type { ProfileView } from "@/lib/agent-profiles";

interface AskLabelsInput {
  models: { configured: boolean; default: string | null; groups: ModelGroup[]; } | null;
  model: string | null;
  profile: ProfileView;
  messages: Message[];
  controls: ChatControl[];
}

export function useAskLabels({ models, model, profile, messages, controls }: AskLabelsInput) {
  // Real controls offered by the active agent/harness
  const external = profile.brain.kind === "external";
  const harnessControl = controls.find((c) => c.category === "harness");
  const modelControl = controls.find((c) => c.category === "model");
  const effortControl = controls.find((c) => c.category === "thought_level");
  const isMainControl = (c: ChatControl) => c.category === "harness" || c.category === "model" || c.category === "thought_level";
  const extraControls = useMemo(() => (external ? controls.filter((c) => !isMainControl(c)) : []), [external, controls]);

  const activeHarnessLabel = useMemo(() => {
    if (!harnessControl) return null;
    const cur = harnessControl.options.find((o) => o.value === harnessControl.currentValue);
    return cur?.name || harnessControl.currentValue || null;
  }, [harnessControl]);

  const profileName = displayProfileName(profile);

  // Last served model name (fallback when model control doesn't expose a concrete label)
  const lastServedModel = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant") {
        const served = (m.content as AssistantContent).model;
        if (served) return served;
      }
    }
    return "";
  }, [messages]);

  const activeModelInfo = useMemo(() => {
    if (modelControl) {
      const cur = modelControl.options.find((o) => o.value === modelControl.currentValue);
      const rawName = cur?.name || modelControl.currentValue;
      if (!isGenericModelName(rawName)) {
        const sep = rawName.indexOf(" · ");
        return {
          label: shortModelName(rawName),
          provider: sep >= 0 ? rawName.slice(0, sep) : activeHarnessLabel || profileName,
        };
      }
      if (!isGenericModelName(lastServedModel)) {
        return { label: shortModelName(lastServedModel), provider: activeHarnessLabel || profileName };
      }
      const firstReal = modelControl.options.find((o) => !isGenericModelName(o.name) && !isGenericModelName(o.value));
      if (firstReal) {
        const sep = firstReal.name.indexOf(" · ");
        return {
          label: shortModelName(firstReal.name),
          provider: sep >= 0 ? firstReal.name.slice(0, sep) : activeHarnessLabel || profileName,
        };
      }
    }
    const target = model ?? models?.default;
    if (target && models) {
      for (const g of models.groups) {
        const hit = g.models.find((m) => m.ref === target);
        if (hit && !isGenericModelName(hit.name || hit.ref)) {
          return { label: shortModelName(hit.name || hit.ref), provider: g.label };
        }
      }
    }
    if (!isGenericModelName(target)) return { label: shortModelName(target), provider: profileName };
    if (!isGenericModelName(lastServedModel)) return { label: shortModelName(lastServedModel), provider: activeHarnessLabel || profileName };
    const firstGroup = models?.groups.find((g) => g.models.length > 0);
    if (firstGroup) {
      const first = firstGroup.models[0];
      return { label: shortModelName(first.name || first.ref), provider: firstGroup.label };
    }
    return {
      label: "Select model",
      provider: external ? activeHarnessLabel || "External agent" : models?.configured ? "Built-in" : "No provider connected",
    };
  }, [modelControl, external, activeHarnessLabel, model, models, profileName, lastServedModel]);
  const activeModelLabel = activeModelInfo.label;

  const activeEffortLabel = useMemo(() => {
    if (!effortControl) return null;
    const cur = effortControl.options.find((o) => o.value === effortControl.currentValue);
    return cur?.name || effortControl.currentValue || null;
  }, [effortControl]);
  return { activeEffortLabel, activeModelLabel, profileName, activeModelInfo, harnessControl, effortControl, modelControl, extraControls, external };
}
