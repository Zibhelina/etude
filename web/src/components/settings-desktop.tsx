// Settings → Desktop app, shown only inside the desktop app: the etude command and the logs. Its
// updates are under About, like everywhere else.
import { useEffect, useState } from "react";
import { Check, Copy, FolderOpen, Loader2, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BigSwitch, Block, Section, rich } from "@/components/settings-ui";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { SEARCH_ENGINES, canWebTabs, linksInTabs, searchEngine, setLinksInTabs, setSearchEngine, useWebSettings, type SearchEngine } from "@/lib/web-tabs";
import { desktopApp, type DesktopCommandState } from "@/lib/platform";

function CommandStatus({ cmd }: { cmd: DesktopCommandState | null }) {
  const { t } = useI18n();
  if (!cmd) return <p className="text-sm text-muted-foreground">{t("settings.common.checking")}</p>;
  if (cmd.path && cmd.ours)
    return (
      <p className="flex items-center gap-1.5 text-sm">
        <Check className="size-3.5 text-muted-foreground" />
        {rich(t("settings.desktop.command.installed", { path: cmd.path }), {
          code: (c) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{c}</code>,
        })}
      </p>
    );
  if (cmd.path)
    return (
      <p className="text-sm text-muted-foreground">
        {rich(t("settings.desktop.command.existing", { path: cmd.path }), {
          code: (c) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground/85">{c}</code>,
        })}
      </p>
    );
  return <p className="text-sm text-muted-foreground">{cmd.note}</p>;
}

function shellPath(path: string, windows: boolean) {
  if (/^[a-zA-Z0-9_./:-]+$/.test(path)) return path;
  return windows ? `'${path.replaceAll("'", "''")}'` : `'${path.replaceAll("'", `'\\''`)}'`;
}

/** How to hand the collection to an AI agent over MCP: one line per agent, ready to paste. */
function AgentSetup({ cmd }: { cmd: DesktopCommandState | null }) {
  const { t } = useI18n();
  const bin = cmd?.path && cmd.ours ? cmd.path : "etude";
  const windows = desktopApp()?.platform === "win32";
  const command = shellPath(bin, windows);
  const install = `${windows && command !== bin ? "& " : ""}${command} skill install etude-tutor --target claude`;
  const json = `{\n  "mcpServers": {\n    "etude": { "command": ${JSON.stringify(bin)}, "args": ["mcp"] }\n  }\n}`;
  const lines: [string, string][] = [
    ["Claude Code", `claude mcp add etude -- ${command} mcp`],
    ["Codex", `codex mcp add etude -- ${command} mcp`],
    [t("settings.desktop.mcp.otherClients"), json],
  ];
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success(t("settings.common.copied")));
  return (
    <div className="flex flex-col gap-3">
      {lines.map(([who, text]) => (
        <div key={who} className="flex flex-col gap-1">
          <span className="text-[12.5px] text-muted-foreground">{who}</span>
          <div className="flex items-start gap-2">
            <pre className="min-w-0 flex-1 overflow-x-auto rounded-[10px] bg-foreground/[0.05] px-2.5 py-1.5 font-mono text-[12px] leading-relaxed">{text}</pre>
            <Button variant="ghost" size="icon" className="phone:size-10 size-8 shrink-0" aria-label={t("settings.desktop.mcp.copyAria", { who })} onClick={() => copy(text)}>
              <Copy className="size-3.5" />
            </Button>
          </div>
        </div>
      ))}
      <p className="text-[12.5px] text-muted-foreground">
        {rich(t("settings.desktop.mcp.readOnlyHint"), {
          c1: (c) => <code className="font-mono">{c}</code>,
          c2: (c) => <code className="font-mono">{c}</code>,
        })}
      </p>
      <div className="flex flex-col gap-1 pt-1">
        <span className="text-[12.5px] text-muted-foreground">{t("settings.desktop.mcp.tutorSkillLabel")}</span>
        <div className="flex items-start gap-2">
          <pre className="min-w-0 flex-1 overflow-x-auto rounded-[10px] bg-foreground/[0.05] px-2.5 py-1.5 font-mono text-[12px] leading-relaxed">{install}</pre>
          <Button
            variant="ghost"
            size="icon"
            className="phone:size-10 size-8 shrink-0"
            aria-label={t("settings.desktop.mcp.copyAria", { who: t("settings.desktop.mcp.tutorSkillLabel") })}
            onClick={() => copy(install)}
          >
            <Copy className="size-3.5" />
          </Button>
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          {rich(t("settings.desktop.mcp.tutorSkillHint"), {
            c1: (c) => <code className="font-mono">{c}</code>,
            c2: (c) => <code className="font-mono">{c}</code>,
            c3: (c) => <code className="font-mono">{c}</code>,
            c4: (c) => <code className="font-mono">{c}</code>,
          })}
        </p>
      </div>
    </div>
  );
}

export function DesktopSection() {
  const { t } = useI18n();
  const app = desktopApp();
  const [cmd, setCmd] = useState<DesktopCommandState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void app?.command.status().then(setCmd);
  }, [app]);
  if (!app) return null;

  const install = async () => {
    setBusy(true);
    try {
      const r = await app.command.install();
      setCmd(r);
      if (r.error) toast.error(t("settings.desktop.command.installFailed"), { description: r.error });
      else toast.success(t("settings.desktop.command.installedToast"), { description: t("settings.desktop.command.installedToastDetail") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="desktop" title={t("settings.desktop.title")}>
      <Block
        title={t("settings.desktop.command.title")}
        description={t("settings.desktop.command.description")}
        stackAside
        aside={
          cmd?.canInstall && !cmd.ours ? (
            <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy} onClick={install}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Terminal className="size-4" />}
              {t("settings.desktop.command.installButton")}
            </Button>
          ) : undefined
        }
      >
        <CommandStatus cmd={cmd} />
      </Block>
      {canWebTabs() && <WebBlocks />}
      <Block title={t("settings.desktop.mcp.title")} description={t("settings.desktop.mcp.description")}>
        <AgentSetup cmd={cmd} />
      </Block>
      <Block
        title={t("settings.desktop.logs.title")}
        description={t("settings.desktop.logs.description")}
        stackAside
        aside={
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => void app.showLogs()}>
            <FolderOpen className="size-4" />
            {t("settings.desktop.logs.showButton")}
          </Button>
        }
      />
    </Section>
  );
}

/** Web pages in Notebook tabs: where links open, and what the address bar searches with. */
function WebBlocks() {
  const { t } = useI18n();
  useWebSettings();
  return (
    <>
      <Block
        title={t("settings.desktop.web.openLinksTitle")}
        description={t("settings.desktop.web.openLinksDescription")}
        aside={<BigSwitch id="web-links" checked={linksInTabs()} onCheckedChange={setLinksInTabs} aria-label={t("settings.desktop.web.openLinksTitle")} />}
      />
      <Block
        title={t("settings.desktop.web.searchWithTitle")}
        description={t("settings.desktop.web.searchWithDescription")}
        stackAside
        aside={
          <Select value={searchEngine()} onValueChange={(v) => setSearchEngine(v as SearchEngine)}>
            <SelectTrigger className="phone:h-10 h-8 w-44" aria-label={t("settings.desktop.web.searchEngineAria")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SEARCH_ENGINES) as SearchEngine[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {SEARCH_ENGINES[k].name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
    </>
  );
}
