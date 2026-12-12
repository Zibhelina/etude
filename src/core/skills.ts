// Discovery, reading, prompt extraction, and safe local installation of Etude's bundled agent skills.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKILLS_ROOT = join(PACKAGE_ROOT, "skill");
const SAFE_SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const SKILL_INSTALL_TARGETS = ["claude", "codex", "hermes", "antigravity", "agents"] as const;
export type SkillInstallTarget = (typeof SKILL_INSTALL_TARGETS)[number];

export interface BundledSkillMeta {
  name: string;
  description: string;
  /** Path to SKILL.md on disk. */
  path: string;
  /** Directory holding SKILL.md (and optional references/). */
  dir: string;
  hasReferences: boolean;
}

export interface BundledSkill extends BundledSkillMeta {
  /** Full SKILL.md contents including YAML frontmatter. */
  raw: string;
  /** Markdown body with YAML frontmatter stripped. */
  body: string;
}

export interface InstallSkillResult {
  name: string;
  targetDir: string;
  files: string[];
}

/** Parses simple YAML frontmatter (`--- ... ---`) from a SKILL.md document. */
export function parseSkillFrontmatter(raw: string): { name?: string; description?: string; body: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(normalized);
  if (!match) return { body: normalized.trim() };
  const header = match[1];
  const body = match[2].trim();
  const fields: Record<string, string> = {};
  for (const line of header.split("\n")) {
    const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fields[m[1].toLowerCase()] = val;
  }
  return {
    name: fields.name || undefined,
    description: fields.description || undefined,
    body,
  };
}

function loadSkillAt(fallbackName: string, dir: string): BundledSkill | null {
  const skillPath = join(dir, "SKILL.md");
  if (!existsSync(skillPath)) return null;
  const raw = readFileSync(skillPath, "utf8");
  const parsed = parseSkillFrontmatter(raw);
  const name = parsed.name ?? fallbackName;
  const refsDir = join(dir, "references");
  const hasReferences = existsSync(refsDir) && statSync(refsDir).isDirectory();
  return {
    name,
    description: parsed.description ?? "",
    path: skillPath,
    dir,
    hasReferences,
    raw,
    body: parsed.body,
  };
}

/** Lists all bundled skills shipped in `skill/` (`etude` first, then `etude-tutor`, then any others sorted). */
export function listBundledSkills(): BundledSkillMeta[] {
  const found: BundledSkill[] = [];
  const rootSkill = loadSkillAt("etude", SKILLS_ROOT);
  if (rootSkill) found.push(rootSkill);

  if (existsSync(SKILLS_ROOT)) {
    const entries = readdirSync(SKILLS_ROOT, { withFileTypes: true });
    const subSkills: BundledSkill[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === "references" || !SAFE_SKILL_NAME.test(entry.name)) continue;
      const loaded = loadSkillAt(entry.name, join(SKILLS_ROOT, entry.name));
      if (loaded && !found.some((x) => x.name === loaded.name)) subSkills.push(loaded);
    }
    subSkills.sort((a, b) => {
      if (a.name === "etude-tutor") return -1;
      if (b.name === "etude-tutor") return 1;
      return a.name.localeCompare(b.name);
    });
    found.push(...subSkills);
  }

  return found.map(({ name, description, path, dir, hasReferences }) => ({
    name,
    description,
    path,
    dir,
    hasReferences,
  }));
}

/** Loads a bundled skill by name (`etude`, `etude-tutor`, ...), or returns null if unknown. */
export function readBundledSkill(name: string): BundledSkill | null {
  const clean = String(name ?? "").trim().toLowerCase();
  if (!SAFE_SKILL_NAME.test(clean)) return null;
  if (clean === "etude") return loadSkillAt("etude", SKILLS_ROOT);
  return loadSkillAt(clean, join(SKILLS_ROOT, clean));
}

let cachedTutorPrompt: string | null = null;

/** Returns the bundled `etude-tutor` skill body with YAML frontmatter stripped, ready for prompt injection. */
export function tutorPromptText(): string {
  if (cachedTutorPrompt !== null) return cachedTutorPrompt;
  const skill = readBundledSkill("etude-tutor");
  if (!skill) throw new Error("Bundled skill \"etude-tutor\" was not found.");
  cachedTutorPrompt = skill.body;
  return cachedTutorPrompt;
}

/** Resolves a named target (`claude`, `codex`, `hermes`, `antigravity`, `agents`) or custom directory path into a skill install directory. */
export function resolveSkillInstallDir(target: string, skillName: string, home = homedir()): string {
  const cleanName = String(skillName ?? "").trim().toLowerCase();
  if (!SAFE_SKILL_NAME.test(cleanName)) throw new Error(`Invalid skill name "${skillName}"`);
  const t = String(target ?? "agents").trim();
  if (!t) throw new Error("Target path is empty");
  switch (t.toLowerCase()) {
    case "claude":
      return join(home, ".claude", "skills", cleanName);
    case "codex":
      return join(home, ".codex", "skills", cleanName);
    case "hermes":
      return join(home, ".hermes", "skills", cleanName);
    case "antigravity":
      return join(home, ".gemini", "antigravity", "skills", cleanName);
    case "agents":
      return join(home, ".agents", "skills", cleanName);
    default: {
      const expanded = t === "~" ? home : t.startsWith("~/") || t.startsWith("~\\") ? join(home, t.slice(2)) : t;
      const abs = resolve(expanded);
      return basename(abs) === cleanName ? abs : join(abs, cleanName);
    }
  }
}

function lstatIfExists(p: string) {
  try {
    return lstatSync(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw e;
  }
}

function assertNotSymlink(p: string, expectDir = false): void {
  const st = lstatIfExists(p);
  if (!st) return;
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to write through symbolic link: ${p}`);
  }
  if (expectDir && !st.isDirectory()) {
    throw new Error(`Expected directory at ${p}, found a non-directory entry.`);
  }
}

function copyDirRecursive(srcDir: string, destDir: string, prefix = ""): string[] {
  assertNotSymlink(destDir, true);
  mkdirSync(destDir, { recursive: true });
  const copied: string[] = [];
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      copied.push(...copyDirRecursive(srcPath, destPath, rel));
    } else {
      assertNotSymlink(destPath);
      writeFileSync(destPath, readFileSync(srcPath));
      copied.push(rel);
    }
  }
  return copied.sort();
}

/** Copies a bundled skill's `SKILL.md` (and `references/` if present) into `targetDir`. */
export function installBundledSkill(name: string, targetDir: string, opts: { force?: boolean } = {}): InstallSkillResult {
  const skill = readBundledSkill(name);
  if (!skill) throw new Error(`Unknown bundled skill "${name}".`);
  const dest = resolve(targetDir);
  assertNotSymlink(dest, true);
  const destSkillMd = join(dest, "SKILL.md");
  const existingSkillMd = lstatIfExists(destSkillMd);
  if (existingSkillMd?.isSymbolicLink()) {
    throw new Error(`Refusing to write through symbolic link: ${destSkillMd}`);
  }
  if (existingSkillMd && !opts.force) {
    throw new Error(`Skill "${skill.name}" is already installed at ${dest} (pass --force to overwrite).`);
  }
  mkdirSync(dest, { recursive: true });
  writeFileSync(destSkillMd, skill.raw, "utf8");
  const files = ["SKILL.md"];

  if (skill.hasReferences) {
    const srcRefs = join(skill.dir, "references");
    const destRefs = join(dest, "references");
    assertNotSymlink(destRefs, true);
    files.push(...copyDirRecursive(srcRefs, destRefs, "references"));
  }

  return { name: skill.name, targetDir: dest, files };
}
