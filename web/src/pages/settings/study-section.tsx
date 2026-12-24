import { ChoiceContent, ChoiceTrigger } from "@/components/ui/workspace";
import { currentLocale, fmtHour, fmtPercent, t as tr } from "@/lib/i18n";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { StepsInput } from "@/components/deck-steps-input";
import { BigSwitch, Block, Disclosure, Group, NumberField, translateSettingsError } from "@/components/settings-ui";
import type { SettingsDraft } from "@/components/settings-model";
import type { Dispatch, SetStateAction } from "react";
import type { Errors } from "@/components/settings-model";

export const hour12 = (h: number) => h === 0 ? tr("settings.page.midnight") : h === 12 ? tr("settings.page.noon") : currentLocale() === "en" ? `${h < 12 ? h : h - 12} ${h < 12 ? "am" : "pm"}` : fmtHour(h);

interface StudySectionProps {
  draft: SettingsDraft;
  setDraft: Dispatch<SetStateAction<SettingsDraft | null>>;
  shown: Errors;
}

export function StudySection({ draft, setDraft, shown }: StudySectionProps) {
  return (
    <>
      <Group>
        <Block
          title={tr("settings.page.next_day_starts_at_a83643")}
          description={tr("settings.page.dayStartDescription")}
          stackAside
          aside={<NumberField label={tr("settings.page.next_day_starts_at_a83643")} hideLabel className="sm:w-36" suffix="h" value={draft.dayStartHour} error={translateSettingsError(shown.dayStartHour, tr)} onChange={(v) => setDraft({ ...draft, dayStartHour: v })} />}
        />
        <Block
          title={tr("settings.page.learn_ahead_limit_aaed19")}
          description={tr("settings.page.learnAheadDescription")}
          stackAside
          aside={<NumberField label={tr("settings.page.learn_ahead_limit_aaed19")} hideLabel className="sm:w-36" suffix="min" value={draft.learnAheadMinutes} error={translateSettingsError(shown.learnAheadMinutes, tr)} onChange={(v) => setDraft({ ...draft, learnAheadMinutes: v })} />}
        />
      </Group>
      <Group title={tr("settings.page.dailyLimitsGroup")} note={tr("settings.page.dailyLimitsNote")}>
        <Block
          title={tr("settings.page.newPerDayTitle")}
          description={tr("settings.page.newPerDayDescription")}
          stackAside
          aside={
            <NumberField
              label={tr("settings.page.newPerDayTitle")}
              hideLabel
              min={0}
              className="sm:w-36"
              suffix={tr("decks.options.suffixCards", { count: Number.isFinite(draft.newPerDay) ? draft.newPerDay : 0 })}
              value={draft.newPerDay}
              error={translateSettingsError(shown.newPerDay, tr)}
              onChange={(v) => setDraft({ ...draft, newPerDay: v })}
            />
          }
        />
        <Block
          title={tr("settings.page.reviewsPerDayTitle")}
          description={tr("settings.page.reviewsPerDayDescription")}
          stackAside
          aside={
            <NumberField
              label={tr("settings.page.reviewsPerDayTitle")}
              hideLabel
              min={0}
              className="sm:w-36"
              suffix={tr("decks.options.suffixCards", { count: Number.isFinite(draft.reviewsPerDay) ? draft.reviewsPerDay : 0 })}
              value={draft.reviewsPerDay}
              error={translateSettingsError(shown.reviewsPerDay, tr)}
              onChange={(v) => setDraft({ ...draft, reviewsPerDay: v })}
            />
          }
        />
        <Block
          title={tr("settings.page.newCardsIgnoreReviewLimitTitle")}
          description={tr("settings.page.newCardsIgnoreReviewLimitDescription")}
          aside={
            <BigSwitch
              checked={draft.newCardsIgnoreReviewLimit}
              onCheckedChange={(v) => setDraft({ ...draft, newCardsIgnoreReviewLimit: v })}
              aria-label={tr("settings.page.newCardsIgnoreReviewLimitTitle")}
            />
          }
        />
      </Group>
      <Group title={tr("settings.page.reviewScreenGroup")}>
        <Block
          title={tr("settings.page.showButtonIntervalsTitle")}
          description={tr("settings.page.showButtonIntervalsDescription")}
          aside={
            <BigSwitch
              checked={draft.showButtonIntervals}
              onCheckedChange={(v) => setDraft({ ...draft, showButtonIntervals: v })}
              aria-label={tr("settings.page.showButtonIntervalsTitle")}
            />
          }
        />
        <Block
          title={tr("settings.page.showRemainingCountTitle")}
          description={tr("settings.page.showRemainingCountDescription")}
          aside={
            <BigSwitch
              checked={draft.showRemainingCount}
              onCheckedChange={(v) => setDraft({ ...draft, showRemainingCount: v })}
              aria-label={tr("settings.page.showRemainingCountTitle")}
            />
          }
        />
        <Block
          title={tr("settings.page.showCardTimerTitle")}
          description={tr("settings.page.showCardTimerDescription")}
          aside={
            <BigSwitch
              checked={draft.showCardTimer}
              onCheckedChange={(v) => setDraft({ ...draft, showCardTimer: v })}
              aria-label={tr("settings.page.showCardTimerTitle")}
            />
          }
        />
        <Block
          title={tr("settings.page.spaceAnswersCardTitle")}
          description={tr("settings.page.spaceAnswersCardDescription")}
          aside={
            <BigSwitch
              checked={draft.spaceAnswersCard}
              onCheckedChange={(v) => setDraft({ ...draft, spaceAnswersCard: v })}
              aria-label={tr("settings.page.spaceAnswersCardTitle")}
            />
          }
        />
        <Block
          title={tr("settings.page.audioInterruptOnAnswerTitle")}
          description={tr("settings.page.audioInterruptOnAnswerDescription")}
          aside={
            <BigSwitch
              checked={draft.audioInterruptOnAnswer}
              onCheckedChange={(v) => setDraft({ ...draft, audioInterruptOnAnswer: v })}
              aria-label={tr("settings.page.audioInterruptOnAnswerTitle")}
            />
          }
        />
        <Block
          title={tr("settings.page.minimalReviewChromeTitle")}
          description={tr("settings.page.minimalReviewChromeDescription")}
          aside={
            <BigSwitch
              checked={draft.minimalReviewChrome}
              onCheckedChange={(v) => setDraft({ ...draft, minimalReviewChrome: v })}
              aria-label={tr("settings.page.minimalReviewChromeTitle")}
            />
          }
        />
      </Group>
      <Disclosure id="study-defaults" defaultOpen open={!!(shown.desiredRetention || shown.leechThreshold || shown.maxAnswerSeconds)} title={tr("settings.page.studyDefaultsDisclosure")}>
        <Group title={tr("settings.page.studyDefaultsFsrsGroup")} note={tr("settings.page.studyDefaultsNote")}>
          <Block
            title={tr("decks.options.label.desiredRetention")}
            description={tr("settings.page.desiredRetentionDescription")}
            aside={<span className="settings-retention">{fmtPercent(draft.desiredRetention, { maximumFractionDigits: 0 })}</span>}
          >
            <div>
              <Slider
                min={0.7}
                max={0.99}
                step={0.01}
                value={[draft.desiredRetention]}
                onValueChange={([v]) => setDraft({ ...draft, desiredRetention: Math.round(v * 100) / 100 })}
                aria-label={tr("decks.options.label.desiredRetention")}
                aria-valuetext={fmtPercent(draft.desiredRetention, { maximumFractionDigits: 0 })}
                className="py-2"
              />
              <div className="tabular flex justify-between text-xs text-muted-foreground"><span>{fmtPercent(0.7, { maximumFractionDigits: 0 })}</span><span>{fmtPercent(0.99, { maximumFractionDigits: 0 })}</span></div>
              {shown.desiredRetention && <p className="mt-1 text-xs text-destructive">{translateSettingsError(shown.desiredRetention, tr)}</p>}
            </div>
          </Block>
          <Block
            title={tr("decks.options.label.learningSteps")}
            description={tr("settings.page.learningStepsDescription")}
          >
            <StepsInput
              value={draft.learningSteps}
              onChange={(v) => setDraft({ ...draft, learningSteps: v })}
              ariaLabel={tr("decks.options.label.learningSteps")}
            />
          </Block>
          <Block
            title={tr("decks.options.label.relearningSteps")}
            description={tr("settings.page.relearningStepsDescription")}
          >
            <StepsInput
              value={draft.relearningSteps}
              onChange={(v) => setDraft({ ...draft, relearningSteps: v })}
              ariaLabel={tr("decks.options.label.relearningSteps")}
            />
          </Block>
        </Group>
        <Group title={tr("settings.page.studyDefaultsOrderGroup")}>
          <Block
            title={tr("decks.options.label.newOrder")}
            description={tr("settings.page.newOrderDescription")}
            stackAside
            aside={
              <Select value={draft.newOrder} onValueChange={(v) => setDraft({ ...draft, newOrder: v as SettingsDraft["newOrder"] })}>
                <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.newOrder")}><SelectValue /></ChoiceTrigger>
                <ChoiceContent align="end">
                  <SelectItem value="added">{tr("decks.options.newOrderAdded")}</SelectItem>
                  <SelectItem value="added-desc">{tr("decks.options.newOrderNewest")}</SelectItem>
                  <SelectItem value="deck">{tr("decks.options.newOrderDeck")}</SelectItem>
                  <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                </ChoiceContent>
              </Select>
            }
          />
          <Block
            title={tr("decks.options.label.reviewOrder")}
            description={tr("settings.page.reviewOrderDescription")}
            stackAside
            aside={
              <Select value={draft.reviewOrder} onValueChange={(v) => setDraft({ ...draft, reviewOrder: v as SettingsDraft["reviewOrder"] })}>
                <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.reviewOrder")}><SelectValue /></ChoiceTrigger>
                <ChoiceContent align="end">
                  <SelectItem value="due">{tr("decks.options.reviewOrderDue")}</SelectItem>
                  <SelectItem value="retrievability">{tr("decks.options.reviewOrderWeakest")}</SelectItem>
                  <SelectItem value="retrievability-desc">{tr("decks.options.reviewOrderStrongest")}</SelectItem>
                  <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                </ChoiceContent>
              </Select>
            }
          />
          <Block
            title={tr("decks.options.label.newMix")}
            description={tr("settings.page.newMixDescription")}
            stackAside
            aside={
              <Select value={draft.newMix} onValueChange={(v) => setDraft({ ...draft, newMix: v as SettingsDraft["newMix"] })}>
                <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.newMix")}><SelectValue /></ChoiceTrigger>
                <ChoiceContent align="end">
                  <SelectItem value="mix">{tr("decks.options.newMixSpread")}</SelectItem>
                  <SelectItem value="first">{tr("decks.options.newMixFirst")}</SelectItem>
                  <SelectItem value="last">{tr("decks.options.newMixLast")}</SelectItem>
                </ChoiceContent>
              </Select>
            }
          />
          <Block
            title={tr("decks.options.label.burySiblings")}
            description={tr("settings.page.burySiblingsDescription")}
            aside={
              <BigSwitch
                checked={draft.burySiblings}
                onCheckedChange={(v) => setDraft({ ...draft, burySiblings: v })}
                aria-label={tr("decks.options.label.burySiblings")}
              />
            }
          />
          <Block
            title={tr("decks.options.label.buryReviewSiblings")}
            description={tr("settings.page.buryReviewSiblingsDescription")}
            aside={
              <BigSwitch
                checked={draft.buryReviewSiblings}
                onCheckedChange={(v) => setDraft({ ...draft, buryReviewSiblings: v })}
                aria-label={tr("decks.options.label.buryReviewSiblings")}
              />
            }
          />
        </Group>
        <Group title={tr("settings.page.studyDefaultsLeechesAudioGroup")}>
          <Block
            title={tr("decks.options.label.leechThreshold")}
            description={tr("settings.page.leechThresholdDescription")}
            stackAside
            aside={
              <NumberField
                label={tr("decks.options.label.leechThreshold")}
                hideLabel
                min={0}
                className="sm:w-36"
                suffix={tr("decks.options.suffixLapses")}
                value={draft.leechThreshold}
                error={translateSettingsError(shown.leechThreshold, tr)}
                onChange={(v) => setDraft({ ...draft, leechThreshold: v })}
              />
            }
          />
          <Block
            title={tr("decks.options.label.leechAction")}
            description={tr("settings.page.leechActionDescription")}
            stackAside
            aside={
              <Select value={draft.leechAction} onValueChange={(v) => setDraft({ ...draft, leechAction: v as SettingsDraft["leechAction"] })}>
                <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.leechAction")}><SelectValue /></ChoiceTrigger>
                <ChoiceContent align="end">
                  <SelectItem value="tag">{tr("decks.options.leechActionTag")}</SelectItem>
                  <SelectItem value="suspend">{tr("decks.options.leechActionSuspend")}</SelectItem>
                </ChoiceContent>
              </Select>
            }
          />
          <Block
            title={tr("decks.options.label.maxAnswerSeconds")}
            description={tr("settings.page.maxAnswerSecondsDescription")}
            stackAside
            aside={
              <NumberField
                label={tr("decks.options.label.maxAnswerSeconds")}
                hideLabel
                min={0}
                className="sm:w-36"
                suffix="s"
                value={draft.maxAnswerSeconds}
                error={translateSettingsError(shown.maxAnswerSeconds, tr)}
                onChange={(v) => setDraft({ ...draft, maxAnswerSeconds: v })}
              />
            }
          />
          <Block
            title={tr("decks.options.label.audioAutoplay")}
            description={tr("settings.page.audioAutoplayDescription")}
            aside={
              <BigSwitch
                checked={draft.audioAutoplay}
                onCheckedChange={(v) => setDraft({ ...draft, audioAutoplay: v })}
                aria-label={tr("decks.options.label.audioAutoplay")}
              />
            }
          />
        </Group>
      </Disclosure>
    </>
  );
}
