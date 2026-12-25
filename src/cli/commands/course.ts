import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  checkCourse,
  courseHash,
  coursesFor,
  installCourseDeck,
  isStructuredCourse,
  listCourseDecks,
  loadCourseSource,
  normalizeCourseMedia,
} from "../../core/courses.ts";
import { installAllBundledCourses, installBundledCourse, listBundledCourses } from "../../core/bundled-courses.ts";
import { command, group, CliError } from "../registry.ts";

group({ name: "course", summary: "Courses: interactive courses (course/2 native or course/1 HTML) in your Library", defaultVerb: "list" });

command({
  name: "course list",
  summary: "Installed courses and their progress.",
  examples: ["etude course list"],
  output: "array of installed courses with manifest metadata and progress",
  run: (ctx) => coursesFor(ctx.e).list(),
});

command({
  name: "course bundled",
  summary: "List bundled showcase courses available to install.",
  examples: ["etude course bundled"],
  output: "array of bundled showcase courses with install status",
  run(ctx) {
    const installedIds = new Set(coursesFor(ctx.e).list().map((c) => c.id));
    return listBundledCourses(installedIds);
  },
});

command({
  name: "course install-bundled",
  summary: "Install one or all bundled showcase courses into your Library.",
  args: [{ name: "id", description: "Bundled course id (omit with --all to install every bundled course)." }],
  flags: [{ name: "all", type: "boolean", description: "Install all bundled showcase courses." }],
  writes: true,
  examples: ["etude course install-bundled calculus-1", "etude course install-bundled --all"],
  output: "{ installed: [...] }",
  async run(ctx) {
    if (ctx.flags.all) {
      const installed = await installAllBundledCourses(ctx.e);
      return { installed };
    }
    const id = ctx.args.id?.trim();
    if (!id) throw new CliError("specify a bundled course id or pass --all", "usage");
    const res = await installBundledCourse(ctx.e, id);
    return { installed: [res.course], status: res.status };
  },
});

command({
  name: "course show",
  summary: "Details, outline and progress of one installed course.",
  args: [{ name: "id", description: "Course id.", required: true }],
  examples: ["etude course show calculus-1"],
  output: "installed course metadata, progress, and bundled deck status",
  run(ctx) {
    const c = coursesFor(ctx.e).get(ctx.args.id);
    if (!c) throw new CliError(`unknown course "${ctx.args.id}"`, "not_found");
    if (isStructuredCourse(c.manifest) && c.manifest.decks?.length) {
      return { ...c, decksStatus: listCourseDecks(ctx.e, ctx.args.id) };
    }
    return c;
  },
});

command({
  name: "course decks",
  summary: "List bundled quiz decks for an installed course and their live study counts.",
  args: [{ name: "id", description: "Course id.", required: true }],
  examples: ["etude course decks calculus-1"],
  output: "array of bundled course decks with installed/due counts",
  run: (ctx) => listCourseDecks(ctx.e, ctx.args.id),
});

command({
  name: "course add-deck",
  summary: "Install a course's bundled quiz deck into your Decks library.",
  args: [
    { name: "id", description: "Course id.", required: true },
    { name: "deck", description: "Bundled deck id.", required: true },
  ],
  writes: true,
  examples: ["etude course add-deck calculus-1 unit-1-limits"],
  output: "{ deckName, installed, created, updated, unchanged, totalCards }",
  run: (ctx) => installCourseDeck(ctx.e, ctx.args.id, ctx.args.deck),
});

command({
  name: "course check",
  summary: "Validate a course folder, .html file, or course/1 or course/2 JSON package.",
  args: [{ name: "source", description: "Course folder, .html file, or .json package.", required: true }],
  noDb: true,
  examples: ["etude course check ./my-course", "etude course check ./my-course.html"],
  output: "{ ok, format, id, name, version, lessons, media, hash, errors }",
  run(ctx) {
    const pkg = loadCourseSource(ctx.args.source);
    const errors = checkCourse(pkg);
    return {
      ok: errors.length === 0,
      format: pkg.manifest.etude,
      id: pkg.manifest.id,
      name: pkg.manifest.name,
      version: pkg.manifest.version,
      lessons: pkg.manifest.lessons?.length ?? 0,
      media: normalizeCourseMedia(pkg.media).length,
      hash: errors.length === 0 ? courseHash(pkg) : null,
      errors,
    };
  },
});

command({
  name: "course import",
  summary: "Import a course from a folder (course/2 course.json + media/ or course/1 course.json + index.html), standalone .html, or .json package.",
  args: [{ name: "source", description: "Course folder, .html file, or .json package.", required: true }],
  flags: [
    { name: "id", type: "string", description: "Override the course slug id.", placeholder: "SLUG" },
    { name: "name", type: "string", description: "Override the course title." },
    { name: "subtitle", type: "string", description: "Override the course subtitle." },
    { name: "description", type: "string", description: "Override the course description." },
    { name: "author", type: "string", description: "Override the author name." },
    { name: "version", type: "string", description: "Override the version." },
    { name: "icon", type: "string", description: "Emoji icon shown in Library." },
  ],
  writes: true,
  dryRun: true,
  examples: ["etude course import ./my-course", "etude course import ./intro.html --name 'Intro to DSP'"],
  output: "{ course, status: installed|updated|unchanged }",
  run(ctx) {
    const pkg = loadCourseSource(ctx.args.source, {
      id: ctx.flags.id,
      name: ctx.flags.name,
      subtitle: ctx.flags.subtitle,
      description: ctx.flags.description,
      author: ctx.flags.author,
      version: ctx.flags.version,
      icon: ctx.flags.icon,
    });
    if (ctx.dry) {
      const errors = checkCourse(pkg);
      if (errors.length) throw new CliError(`invalid course: ${errors.join("; ")}`, "usage");
      return {
        dryRun: true,
        format: pkg.manifest.etude,
        id: pkg.manifest.id,
        name: pkg.manifest.name,
        lessons: pkg.manifest.lessons?.length ?? 0,
        media: normalizeCourseMedia(pkg.media).length,
        hash: courseHash(pkg),
      };
    }
    return coursesFor(ctx.e).install(pkg, { source: "local" });
  },
});

command({
  name: "course export",
  summary: "Export an installed course as a course/1 or course/2 JSON package.",
  args: [{ name: "id", description: "Course id.", required: true }],
  flags: [
    { name: "out", type: "string", short: "o", description: "Write the package to this file instead of stdout.", placeholder: "FILE" },
    { name: "force", type: "boolean", description: "Overwrite an existing --out file." },
  ],
  writes: true,
  examples: ["etude course export intro-networking -o intro-networking.course.json"],
  output: "{ manifest, html, media? } or { written, id, bytes } with --out",
  run(ctx) {
    const out = coursesFor(ctx.e).exportPackage(ctx.args.id);
    if (!out) throw new CliError(`unknown course "${ctx.args.id}"`, "not_found");
    if (ctx.flags.out) {
      const dest = resolve(ctx.flags.out);
      if (existsSync(dest) && !ctx.flags.force) throw new CliError(`${dest} exists (use --force)`, "conflict");
      const json = JSON.stringify(out, null, 2) + "\n";
      writeFileSync(dest, json);
      return { written: dest, id: out.manifest.id, bytes: Buffer.byteLength(json, "utf8") };
    }
    return out;
  },
});

command({
  name: "course reset",
  summary: "Reset saved progress for an installed course.",
  args: [{ name: "id", description: "Course id.", required: true }],
  writes: true,
  confirm: true,
  examples: ["etude course reset intro-networking --yes"],
  run: (ctx) => coursesFor(ctx.e).resetProgress(ctx.args.id),
});

command({
  name: "course remove",
  summary: "Remove an installed course and its progress from your Library.",
  args: [{ name: "id", description: "Course id.", required: true }],
  writes: true,
  confirm: true,
  examples: ["etude course remove intro-networking --yes"],
  run: (ctx) => coursesFor(ctx.e).remove(ctx.args.id),
});
