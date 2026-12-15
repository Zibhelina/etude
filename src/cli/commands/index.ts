import type { CommandAdapter } from "../../core/agent-command-adapter.ts";
import { COMMANDS, GROUPS, flagsOf } from "../registry.ts";

// Registration order is the order in help and docs.
import "./deck.ts";
import "./preset.ts";
import "./item.ts";
import "./occlusion.ts";
import "./card.ts";
import "./tag.ts";
import "./note.ts";
import "./folder.ts";
import "./view.ts";
import "./terminal.ts";
import "./type.ts";
import "./scheduler.ts";
import "./study.ts";
import "./home.ts";
import "./stats.ts";
import "./agenda.ts";
import "./calendar.ts";
import "./notify.ts";
import "./activity.ts";
import "./settings.ts";
import "./sync.ts";
import "./share.ts";
import "./account.ts";
import "./theme.ts";
import "./pack.ts";
import "./anki.ts";
import "./media.ts";
import "./market.ts";
import "./course.ts";
import "./plugin.ts";
import "./agent.ts";
import "./agents.ts";
import "./etudim.ts";
import "./skill.ts";
import "./mcp.ts";
import "./db.ts";
import "./feedback.ts";
import "./misc.ts";

export async function commandAdapter(): Promise<CommandAdapter> {
  const { parseInvocation, resolveCommand, run, wantsHelp } = await import("../run.ts");
  return {
    catalog() {
      const commands = COMMANDS.map((command) => {
        const { run: _run, ...description } = command;
        return { ...description, flags: flagsOf(command) };
      });
      return { commands, groups: GROUPS };
    },
    resolveCommand, parseInvocation, wantsHelp,
    async execute(argv, stdin, etude, attachmentDir) {
      let out = "", err = "";
      const code = await run(argv, {
        stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => stdin, isTTY: false, env: process.env,
      }, { etude, agent: true, attachmentDir });
      return { code, out, err };
    },
  };
}
