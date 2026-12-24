import { Action } from "@/components/ui/workspace";
import { t as tr } from "@/lib/i18n";
import { Bug, Lightbulb, Mail } from "lucide-react";
import { UpdateSettingsRow } from "@/components/update-bar";
import { Logo, Wordmark } from "@/components/logo";
import { serverless } from "@/lib/native";
import { DesktopSection } from "@/components/settings-desktop";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { openMail } from "@/lib/account";
import { CONTACT_EMAIL, contactMail } from "@/lib/contact";
import { openFeedback } from "@/components/feedback-dialog";
import { Block, Group, PhoneRow, rich } from "@/components/settings-ui";
import type { SettingsResponse } from "@/components/settings-model";
import { ABOUT_LINKS } from "./about-section";

interface PhoneAboutProps {
  saved: SettingsResponse;
}

export function PhoneAbout({ saved }: PhoneAboutProps) {
  return (
    <>
      <Group note={rich(tr("settings.page.contactDescription", { email: CONTACT_EMAIL }), { email: (v) => <span className="text-foreground/90">{v}</span> })}>
        <Block>
          <div className="flex items-center gap-3.5">
            <Logo className="size-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <span data-settings-title className="sr-only">{tr("settings.page.etude_6ae937")}</span>
              <Wordmark className="text-[1.35rem] leading-none" />
              <div className="mt-1 text-[13px] text-muted-foreground">
                {rich(tr("settings.page.aboutVersion", { version: saved.version ?? tr("settings.page.unknown") }), { version: (v) => <span className="tabular text-foreground/90">{v}</span> })}
              </div>
            </div>
          </div>
          <UpdateSettingsRow />
        </Block>
        <PhoneRow icon={<Mail />} title={tr("settings.page.contactUs")} data={{ "data-contact": "" }} onClick={() => openMail(contactMail())} />
      </Group>
      <Group title={tr("feedback.settingsTitle")} note={tr("feedback.settingsDescription")}>
        <PhoneRow icon={<Bug />} title={tr("feedback.reportBug")} onClick={() => openFeedback({ kind: "bug", screen: "settings" })} />
        <PhoneRow icon={<Lightbulb />} title={tr("feedback.suggestIdea")} onClick={() => openFeedback({ kind: "idea", screen: "settings" })} />
      </Group>
      <Group title={tr("settings.phone.group.resources")}>
        {/* The website sells Sync and paid decks, so the store apps don't link to it. */}
        {ABOUT_LINKS.filter((l) => canShowPurchases() || l.label !== "Website").map((l) => (
          <PhoneRow
            key={l.href}
            icon={<l.icon />}
            title={l.label === "Website" ? tr("settings.page.website") : l.label === "Docs" ? tr("settings.page.docs") : l.label}
            href={l.href}
            external
          />
        ))}
      </Group>
    </>
  );
}

interface AboutSectionProps {
  saved: SettingsResponse;
}

export function AboutSection({ saved }: AboutSectionProps) {
  return (
    <>
      <Group>
        <Block>
          <div className="flex items-center gap-3.5">
            <Logo className="size-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <span data-settings-title className="sr-only">{tr("settings.page.etude_6ae937")}</span>
              <Wordmark className="text-[1.35rem] leading-none" />
              <div className="mt-1 text-[13px] text-muted-foreground">
                {rich(tr("settings.page.aboutVersion", { version: saved.version ?? tr("settings.page.unknown") }), { version: (v) => <span className="font-mono text-[12px] text-foreground/90">{v}</span> })}
              </div>
            </div>
          </div>
          <UpdateSettingsRow />
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm" data-about-links>
            {/* The website sells Sync and paid decks, so the store apps don't link to it. */}
            {ABOUT_LINKS.filter((l) => canShowPurchases() || l.label !== "Website").map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground">
                <l.icon className="size-3.5" />
                {l.label === "Website" ? tr("settings.page.website") : l.label === "Docs" ? tr("settings.page.docs") : l.label}
              </a>
            ))}
            <a href={contactMail()} onClick={(e) => (e.preventDefault(), openMail(contactMail()))} className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground" data-contact>
              <Mail className="size-3.5" />
              {tr("settings.page.contactUs")}
            </a>
          </div>
          <p className="text-[13px] text-muted-foreground">
            {rich(tr("settings.page.contactDescription", { email: CONTACT_EMAIL }), { email: (v) => <span className="text-foreground/90">{v}</span> })}
          </p>
          {!serverless() && !isNativeApp() && (
            <p className="text-[13px] text-muted-foreground">
              {rich(tr("settings.page.updateCommand"), { code: (v) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11.5px] text-foreground/85">{v}</code> })}
            </p>
          )}
        </Block>
        <Block
          title={tr("feedback.settingsTitle")}
          description={tr("feedback.settingsDescription")}
          stackAside
          aside={
            <div className="flex gap-2" data-feedback-buttons>
              <Action variant="outline" onClick={() => openFeedback({ kind: "bug", screen: "settings" })}>
                <Bug className="size-4" />
                {tr("feedback.reportBug")}
              </Action>
              <Action variant="outline" onClick={() => openFeedback({ kind: "idea", screen: "settings" })}>
                <Lightbulb className="size-4" />
                {tr("feedback.suggestIdea")}
              </Action>
            </div>
          }
        />

      </Group>
      <DesktopSection />
    </>
  );
}
