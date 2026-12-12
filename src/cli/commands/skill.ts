// `etude skill`: inspect and install Etude's bundled skills (`etude`, `etude-tutor`).
import { homedir } from "node:os";
import { command, group, CliError } from "../registry.ts";
import { installBundledSkill, listBundledSkills, readBundledSkill, resolveSkillInstallDir } from "../../core/skills.ts";

group({
  name: "skill",
  summary: "Bundled Etude skills (etude, etude-tutor): list, read, and install into agent skill directories",
  defaultVerb: "list",
});

command({
  name: "skill list",
  summary: "List bundled skills shipped with Etude.",
  noDb: true,
  examples: ["etude skill", "etude skill list"],
  output: "{ skills: [{ name, description, path, hasReferences }] }",
  run() {
    const skills = listBundledSkills().map(({ name, description, path, hasReferences }) => ({
      name,
      description,
      path,
      hasReferences,
    }));
    return { skills };
  },
});

command({
  name: "skill show",
  summary: "Print a bundled skill's contents (JSON or `--raw` Markdown).",
  args: [{ name: "name", description: "Bundled skill name (e.g. etude, etude-tutor).", required: true }],
  flags: [{ name: "raw", type: "boolean", description: "Print raw SKILL.md Markdown instead of JSON." }],
  noDb: true,
  examples: ["etude skill show etude-tutor", "etude skill show etude-tutor --raw", "etude skill show etude --raw"],
  output: "{ name, description, path, hasReferences, content } (or raw Markdown with --raw)",
  run(ctx) {
    const skill = readBundledSkill(String(ctx.args.name));
    if (!skill) throw new CliError(`unknown skill "${ctx.args.name}" (see \`etude skill list\`)`, "not_found");
    if (ctx.flags.raw) return skill.raw;
    return {
      name: skill.name,
      description: skill.description,
      path: skill.path,
      hasReferences: skill.hasReferences,
      content: skill.raw,
    };
  },
});

command({
  name: "skill install",
  summary: "Install a bundled skill into an agent's skills directory (user-only; blocked for Ask Etude and MCP).",
  description:
    "Copies SKILL.md (and references/ when present) into the target agent's skills folder for a built-in preset (`claude`, `codex`, `hermes`, `antigravity`, `agents`) or any custom directory path.",
  args: [{ name: "name", description: "Bundled skill name to install (e.g. etude-tutor, etude).", required: true }],
  flags: [
    {
      name: "target",
      type: "string",
      description: "Target agent (`claude`, `codex`, `hermes`, `antigravity`, `agents`) or a custom directory path.",
      default: "agents",
      placeholder: "TARGET",
    },
    { name: "force", type: "boolean", description: "Overwrite an existing installed skill in the target folder." },
  ],
  noDb: true,
  writes: true,
  examples: [
    "etude skill install etude-tutor --target claude",
    "etude skill install etude-tutor --target codex",
    "etude skill install etude --target ~/.my-agent/skills --force",
  ],
  output: "{ installed, name, target, dir, files }",
  run(ctx) {
    if (ctx.agent || ctx.mcp) {
      throw new CliError("the assistant can't install skills on this computer (`etude skill install`). Ask the user to run it themselves if they want it.", "validation");
    }
    const name = String(ctx.args.name).trim();
    const skill = readBundledSkill(name);
    if (!skill) throw new CliError(`unknown skill "${name}" (see \`etude skill list\`)`, "not_found");
    const target = String(ctx.flags.target ?? "agents");
    const home = ctx.env.HOME || ctx.env.USERPROFILE || homedir();
    const targetDir = resolveSkillInstallDir(target, skill.name, home);
    try {
      const res = installBundledSkill(skill.name, targetDir, { force: !!ctx.flags.force });
      return {
        installed: true,
        name: res.name,
        target,
        dir: res.targetDir,
        files: res.files,
      };
    } catch (e) {
      const msg = (e as Error).message;
      throw new CliError(msg, /already installed/i.test(msg) ? "conflict" : "validation");
    }
  },
});
