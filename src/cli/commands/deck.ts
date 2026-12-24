import { normDeck } from "../../core/engine.ts";
import { resolveConfig } from "../../core/scheduler.ts";
import { command, group, CliError } from "../registry.ts";
import { looseValue, splitPair, textInput } from "../input.ts";
import { applyConfigPairs, configSources, diffConfig, needsReschedule, optimizeCommand, unsetConfigKeys, CONFIG_KEYS, OPTIMIZE_DESCRIPTION, OPTIMIZE_FLAGS, OPTIMIZE_OUTPUT } from "../common.ts";

group({ name: "deck", summary: "Decks: the tree, settings inheritance, presets, description and grading instructions", defaultVerb: "list" });

command({
  name: "deck list",
  summary: "The deck tree with due counts.",
  description: "Each row has the deck's name, depth, card totals and today's queue (new, learning, review). Archived decks are hidden unless --archived.",
  flags: [{ name: "archived", type: "boolean", description: "Include archived decks." }],
  examples: ["etude deck list", "etude deck list --format table"],
  output: "array of decks: { name, depth, presetId, cards, unseen, new, learning, review, doneToday, nextDue, deadline, archived }",
  run(ctx) {
    return ctx.e.deckTree({ archived: !!ctx.flags.archived }).map(({ at, config, description, instructions, ...d }) => ({ ...d, overrides: Object.keys(config).filter((k) => k !== "skin" && k !== "skinBundle") }));
  },
});

command({
  name: "deck faces",
  summary: "The faces of the cards in a deck and its subdecks, with the types that make each and how many are new: what `newPerFace` can limit.",
  args: [{ name: "deck", description: "Deck name.", required: true }],
  examples: ['etude deck faces "German"', 'etude deck set "German" newPerFace.t1=5'],
  output: "array of { face, types: [{ id, name }], cards, new }",
  run: (ctx) => ctx.e.deckFaces(ctx.args.deck),
});

command({
  name: "deck show",
  summary: "A deck with its effective settings and where each one comes from.",
  description:
    "`resolved` is what applies to the deck's cards. `config` is the deck's own overrides, `inherited` what applies without them (parents and preset), `presetBase` what applies without the preset. `sources` names, per setting, the layer it comes from: default, parent-preset, parent, preset or deck. `typeSchedulers` lists the card types here that pick their own scheduler: their cards use it while `sources.scheduler` is default.",
  args: [{ name: "deck", description: "Deck name; `::` separates levels.", required: true }],
  examples: ['etude deck show "Networks::Week 1"'],
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    const node = e.deckTree({ archived: true }).find((x) => x.id === d.id);
    const children = e.db.all("SELECT name FROM decks WHERE name LIKE ? ESCAPE '\\' ORDER BY name", d.name.replace(/[\\%_]/g, "\\$&") + "::%").map((r) => r.name);
    return {
      ...d,
      sources: configSources(e, d.name),
      typeSchedulers: e.typeSchedulers(d.name),
      counts: node ? { cards: node.cards, unseen: node.unseen, new: node.new, learning: node.learning, review: node.review, doneToday: node.doneToday, nextDue: node.nextDue } : null,
      usage: e.deckUsage(d.name),
      subdecks: children,
    };
  },
});

command({
  name: "deck create",
  summary: "Create a deck (and any missing parents).",
  args: [{ name: "deck", description: "Full deck path, e.g. `Course::Unit 1`.", required: true }],
  flags: [
    { name: "create-only", type: "boolean", description: "Reject an existing deck or an archived parent instead of merging." },
    { name: "preset", type: "string", description: "Use this preset." },
    { name: "description", type: "string", description: "Markdown description (`-` reads stdin)." },
    { name: "description-file", type: "string", description: "Read the description from a file (`-` for stdin).", placeholder: "PATH" },
    { name: "instructions", type: "string", description: "AI grading instructions for every card in the deck (`-` reads stdin)." },
    { name: "instructions-file", type: "string", description: "Read the instructions from a file.", placeholder: "PATH" },
    { name: "set", type: "string", multiple: true, description: "Own setting override, key=value (see `deck set`).", placeholder: "KEY=VALUE" },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck create "Physics::Waves" --preset exam --instructions "Units must be right."'],
  output: "{ created: bool, deck } with the deck as `deck show` returns it",
  run(ctx) {
    const e = ctx.e;
    const name = normDeck(ctx.args.deck);
    if (!name) throw new CliError("deck name is empty");
    const existed = !!e.db.get("SELECT 1 FROM decks WHERE name = ? COLLATE NOCASE", name);
    if (ctx.flags["create-only"]) e.createDeck(name);
    else e.ensureDeck(name);
    const patch: Record<string, unknown> = {};
    if (ctx.flags.preset) patch.presetId = ctx.flags.preset;
    const desc = textInput(ctx, ctx.flags.description, ctx.flags["description-file"]);
    const instr = textInput(ctx, ctx.flags.instructions, ctx.flags["instructions-file"]);
    if (desc !== undefined) patch.description = desc;
    if (instr !== undefined) patch.instructions = instr;
    if (ctx.flags.set.length) patch.config = applyConfigPairs(e.deck(name).config, ctx.flags.set, e.configFor(name, { excludeOwn: true }));
    const d = Object.keys(patch).length ? e.updateDeck(name, patch) : e.deck(name);
    return { created: !existed, deck: d };
  },
});

command({
  name: "deck rename",
  summary: "Rename or move a deck, with its subdecks. Merges into an existing deck of the same name.",
  args: [
    { name: "from", description: "Current deck name.", required: true },
    { name: "to", description: "New full path. `A::B` → `C::B` moves it under C.", required: true },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck rename "Physics::Waves" "Physics::Oscillations and waves"', 'etude deck rename "Inbox::Networking" "Networks::Transport"'],
  output: "{ from, to, decks: [{ from, to }] }",
  run(ctx) {
    const e = ctx.e;
    const src = e.deck(ctx.args.from).name;
    const before = e.db.all("SELECT id, name FROM decks WHERE name = ? OR name LIKE ? ESCAPE '\\'", src, src.replace(/[\\%_]/g, "\\$&") + "::%");
    e.renameDeck(src, ctx.args.to);
    const dst = normDeck(ctx.args.to);
    return { from: src, to: dst, decks: before.map((r) => ({ from: r.name, to: dst + r.name.slice(src.length) })) };
  },
});

command({
  name: "deck move",
  summary: "Move a deck, with its subdecks, under another deck or out to the top level. Keeps its name.",
  description:
    "The deck keeps its own name and goes under `parent`, or becomes a deck of its own with `--top`. `--index` puts it at that place among its new siblings (0 is first); without it, it goes last. Refuses when the new parent already has a deck of that name. To move and rename at once, use `deck rename` with a full path.",
  args: [
    { name: "deck", description: "Deck to move.", required: true },
    { name: "parent", description: "New parent deck. Leave out with --top." },
  ],
  flags: [
    { name: "top", type: "boolean", description: "Make it a top-level deck." },
    { name: "index", type: "number", description: "Place among the new siblings, 0 first. Default: last." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck move "Inbox::Networking" "Networks"', 'etude deck move "Networks::Week 1" --top', 'etude deck move "Chess" "Games" --index 0'],
  output: "the moved deck, as `deck show` returns it (without counts)",
  run(ctx) {
    const e = ctx.e;
    if (!ctx.flags.top && !ctx.args.parent) throw new CliError("give a parent deck, or --top to make it a deck of its own");
    if (ctx.flags.top && ctx.args.parent) throw new CliError("give a parent or --top, not both");
    return e.moveDeck(ctx.args.deck, ctx.flags.top ? "" : ctx.args.parent!, ctx.flags.index ?? undefined);
  },
});

command({
  name: "deck reorder",
  summary: "Set the order of sibling decks in the deck list.",
  description:
    "Give two or more decks under the same parent (or all top level) in the order you want. Siblings you leave out keep their order after the listed ones. Subdecks move with their deck. Without an order, decks sort by name.",
  args: [{ name: "decks", description: "Full deck names, in the new order.", required: true, variadic: true }],
  writes: true,
  dryRun: true,
  examples: ['etude deck reorder "Morse code" "Networks"', 'etude deck reorder "Networks::Week 2" "Networks::Week 1"'],
  output: "{ parent, order: [full names of every sibling, in the new order] }",
  run(ctx) {
    const e = ctx.e;
    const names = (ctx.args.decks as string[]).map((n) => e.deck(n).name);
    const parents = new Set(names.map((n) => n.split("::").slice(0, -1).join("::")));
    if (parents.size > 1) throw new CliError("decks to reorder must share a parent");
    const parent = [...parents][0] ?? "";
    return { parent, order: e.reorderDecks(parent, names) };
  },
});

for (const archived of [true, false]) {
  command({
    name: archived ? "deck archive" : "deck unarchive",
    summary: archived ? "Hide a deck from the deck list and study. Cards and history are kept." : "Bring an archived deck back.",
    args: [{ name: "deck", description: "Deck name.", required: true }],
    flags: [{ name: "subdecks", type: "boolean", description: `Also ${archived ? "archive" : "unarchive"} every deck below it.` }],
    writes: true,
    dryRun: true,
    examples: [`etude deck ${archived ? "archive" : "unarchive"} "Old course" --subdecks`],
    output: "{ decks: [names changed], archived }",
    run(ctx) {
      return ctx.e.setDeckArchived(ctx.args.deck, archived, { subdecks: !!ctx.flags.subdecks });
    },
  });
}

command({
  name: "deck archived",
  summary: "The archive: each archived deck with how much of it is still remembered.",
  description:
    "One entry per archived deck whose parent isn't archived, subdecks folded in. `recall` is FSRS's predicted recall right now, averaged over the studied cards (null when none were studied or they use a script scheduler). `due` is how many cards would be due if it came back today. `curve` is predicted recall from the last review to a few weeks ahead, as { days, recall } with days relative to now (negative in the past).",
  examples: ["etude deck archived", "etude deck unarchive \"Old course\" --subdecks"],
  output: "array of { name, icon, cards, studied, recall, lastReview, due, subdecks: [{ name, cards }], curve: [{ days, recall }] }",
  run(ctx) {
    return ctx.e.archiveSummary().map(({ at, config, description, instructions, ...d }) => d);
  },
});

command({
  name: "deck icon",
  summary: "Get or set the picture a deck shows in the Library.",
  description:
    "`default` shows the count rings (new, learning, due), `none` shows no picture at all, `art:<id>` picks one of the built-in illustrations (the ids are listed in the app's Change icon picker, e.g. art:world, art:chess, art:piano), `emoji:<emoji>` uses one emoji, and `media:files/<file>` uses an image already in the collection's media (store one with `etude media add`).",
  args: [
    { name: "deck", description: "Deck name.", required: true },
    { name: "icon", description: "default, none, art:<id>, emoji:<emoji> or media:files/<file>. Omit to print the current one." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck icon "Geography" art:world', 'etude deck icon "Japanese" "emoji:🗾"', 'etude deck icon "Geography" none', 'etude deck icon "Geography" default'],
  output: "{ deck, icon, changed? }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    if (ctx.args.icon === undefined) return { deck: d.name, icon: d.icon };
    const icon = e.updateDeck(d.name, { icon: ctx.args.icon }).icon;
    return { deck: d.name, icon, changed: icon !== d.icon };
  },
});

command({
  name: "deck skin",
  summary: "Get or set a deck’s cover bundle on its page and Home, independently of its Library icon.",
  args: [
    { name: "deck", description: "Deck name.", required: true },
    { name: "skin", description: "skin:<id>, media:files/<image> (from media add), or default to remove. Omit to read." },
  ],
  flags: [
    { name: "card", type: "string", description: "Custom 3:4 portrait card cover (skin:<id> or media:files/<image>)." },
    { name: "square", type: "string", description: "Custom 1:1 square cover (skin:<id> or media:files/<image>)." },
    { name: "banner", type: "string", description: "Custom wide banner cover for Poster view (skin:<id> or media:files/<image>)." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck skin "Science" skin:physics', 'etude deck skin "Science" --card media:files/<hash>.webp --banner media:files/<hash>.webp', 'etude deck skin "Science" default'],
  output: "{ deck, skin, skinBundle?, changed? }",
  run(ctx) {
    const d = ctx.e.deck(ctx.args.deck);
    const beforeSkin = d.config.skin ?? null;
    const beforeBundle = d.config.skinBundle ?? null;
    const bundleFlags = {
      ...(ctx.flags.card ? { card: String(ctx.flags.card) } : {}),
      ...(ctx.flags.square ? { square: String(ctx.flags.square) } : {}),
      ...(ctx.flags.banner ? { banner: String(ctx.flags.banner) } : {}),
    };
    const hasBundleFlags = Object.keys(bundleFlags).length > 0;
    if (ctx.args.skin === undefined && !hasBundleFlags) {
      return { deck: d.name, skin: beforeSkin, ...(beforeBundle ? { skinBundle: beforeBundle } : {}) };
    }
    if (hasBundleFlags) {
      const updated = ctx.e.updateDeck(d.name, { skinBundle: bundleFlags });
      const nextSkin = updated.config.skin ?? null;
      const nextBundle = updated.config.skinBundle ?? null;
      return {
        deck: d.name,
        skin: nextSkin,
        skinBundle: nextBundle,
        changed: nextSkin !== beforeSkin || JSON.stringify(nextBundle) !== JSON.stringify(beforeBundle),
      };
    }
    const skin = ctx.args.skin === "default" ? null : ctx.args.skin;
    const updated = ctx.e.updateDeck(d.name, { skin });
    return {
      deck: d.name,
      skin: updated.config.skin ?? null,
      changed: (updated.config.skin ?? null) !== beforeSkin || beforeBundle !== null,
    };
  },
});

command({
  name: "deck delete",
  summary: "Delete a deck and its subdecks. Use --items to also delete their items, cards and review history.",
  args: [{ name: "deck", description: "Deck name.", required: true }],
  flags: [{ name: "items", type: "boolean", description: "Permanently delete all items, cards and history in this deck and its subdecks, including archived content." }],
  writes: true,
  dryRun: true,
  confirm: true,
  examples: ['etude deck delete "Scratch" --yes', 'etude deck delete "Old course" --items --yes'],
  output: "{ deleted: [names] }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    const names = e.db.all("SELECT name FROM decks WHERE name = ? OR name LIKE ? ESCAPE '\\' ORDER BY name", d.name, d.name.replace(/[\\%_]/g, "\\$&") + "::%").map((r) => r.name);
    e.deleteDeck(d.name, { items: !!ctx.flags.items });
    return { deleted: names };
  },
});

for (const field of ["description", "instructions"] as const) {
  command({
    name: `deck ${field}`,
    summary: field === "description" ? "Get or set a deck's markdown description." : "Get or set a deck's AI grading instructions (they apply to its subdecks too).",
    description:
      field === "instructions"
        ? "The AI grader reads instructions from most to least specific: the item's rubric, its tags (deepest first), the deck and each parent deck, then the card type."
        : undefined,
    args: [
      { name: "deck", description: "Deck name.", required: true },
      { name: "text", description: "New text; `-` reads stdin. Omit to print the current value." },
    ],
    flags: [
      { name: "file", type: "string", description: "Read the new text from a file.", placeholder: "PATH" },
      { name: "clear", type: "boolean", description: "Set it to empty." },
    ],
    writes: true,
    dryRun: true,
    examples: [`etude deck ${field} "Networks"`, `etude deck ${field} "Networks" --file notes.md`],
    output: `{ deck, ${field} }`,
    run(ctx) {
      const e = ctx.e;
      const d = e.deck(ctx.args.deck);
      let text = ctx.flags.clear ? "" : textInput(ctx, ctx.args.text, ctx.flags.file);
      if (text === undefined) return { deck: d.name, [field]: d[field] };
      e.updateDeck(d.name, { [field]: text });
      return { deck: d.name, [field]: e.deck(d.name)[field], changed: d[field] !== text };
    },
  });
}

const RESCHEDULE_FLAG = { name: "reschedule", type: "boolean", description: "Replay the deck's review history with the new settings afterwards (what the app offers after changing retention, steps or a deadline)." } as const;

command({
  name: "deck set",
  summary: "Override settings on this deck (they win over its preset and parents).",
  description: `Values are JSON when they parse, text otherwise. Steps accept "1m 10m" or '["1m","10m"]'. Dates accept anything Date can read. Keys: ${CONFIG_KEYS.join(", ")}; also autoRate.good and autoRate.hard, and newPerFace.<face>=N for a face's own new-card limit (null drops an inherited one; see \`etude deck faces\`).`,
  args: [
    { name: "deck", description: "Deck name.", required: true },
    { name: "pairs", description: "key=value pairs.", required: true, variadic: true },
  ],
  flags: [
    { name: "to-preset", type: "boolean", description: "Write the values into the deck's preset instead (every deck using it changes) and drop this deck's own overrides of those keys, like “Save to preset” in the app." },
    { name: "today", type: "boolean", description: "Set temporary daily limits for today's study day only (newPerDay and/or reviewsPerDay; never inherited by subdecks)." },
    RESCHEDULE_FLAG,
  ],
  writes: true,
  dryRun: true,
  examples: [
    'etude deck set "Networks" deadline=2026-10-23T16:30:00-07:00 desiredRetention=0.92 --reschedule',
    'etude deck set "Spanish" newPerDay=30 learningSteps="1m 10m 1h"',
    'etude deck set "Spanish" --today newPerDay=40 reviewsPerDay=300',
    'etude deck set "Networks" newPerDay=40 --to-preset',
    'etude deck set "Typing" scheduler=drill schedulerOptions.perDay=3',
    'etude deck set "German" newPerFace.t1=5 newPerFace.t3=2',
  ],
  output: "{ deck, config (own overrides), changed: { key: { from, to } } (effective values), rescheduled? }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    let after;
    const out: Record<string, unknown> = { deck: d.name };
    if (ctx.flags.today && ctx.flags["to-preset"]) {
      throw new CliError("--today cannot be combined with --to-preset (today's limits belong only to this deck)", "validation");
    }
    if (ctx.flags.today) {
      const todayStr = e.studyDay();
      const nextToday = d.config.todayLimits?.day === todayStr ? { ...d.config.todayLimits } : { day: todayStr };
      for (const p of ctx.args.pairs) {
        const [k, raw] = splitPair(p, "key=value");
        if (k !== "newPerDay" && k !== "reviewsPerDay") {
          throw new CliError(`--today only accepts newPerDay and reviewsPerDay (got "${k}")`, "validation");
        }
        const v = looseValue(raw);
        nextToday[k] = v === null || raw.trim() === "" || /^(none|null)$/i.test(raw.trim()) ? null : (v as number);
      }
      after = e.updateDeck(d.name, { config: { ...d.config, todayLimits: nextToday } });
    } else if (ctx.flags["to-preset"]) {
      if (!d.presetId) {
        const parts = d.name.split("::");
        const owner = parts.slice(0, -1).map((_, i) => parts.slice(0, parts.length - 1 - i).join("::")).map((n) => e.deck(n)).find((p) => p.presetId);
        const hint = owner ? ` (its settings come from "${owner.name}", which uses preset "${owner.presetId}": run this on that deck, or \`etude preset set ${owner.presetId} ...\`)` : "; attach one with `etude deck preset` or create one with `etude preset create <id> --from-deck`";
        throw new CliError(`deck "${d.name}" has no preset of its own${hint}`, "validation");
      }
      const p = e.preset(d.presetId);
      const pconfig = applyConfigPairs(p.config, ctx.args.pairs, resolveConfig(p.config));
      e.savePreset({ ...p, config: pconfig });
      const keys = ctx.args.pairs.map((x: string) => x.split("=")[0].split(".")[0]);
      const { config, removed } = unsetConfigKeys(d.config, keys.filter((k: string) => k in d.config));
      after = e.updateDeck(d.name, { config });
      Object.assign(out, { preset: d.presetId, presetConfig: pconfig, removedOverrides: removed });
    } else after = e.updateDeck(d.name, { config: applyConfigPairs(d.config, ctx.args.pairs, d.inherited) });
    const changed = diffConfig(d.resolved, after.resolved);
    Object.assign(out, { config: after.config, changed });
    if (ctx.flags.reschedule) out.rescheduled = e.reschedule({ deck: d.name }).rescheduled;
    else if (needsReschedule(changed)) out.hint = `scheduling settings changed; run \`etude card reschedule --deck "${d.name}"\` to apply them to cards already studied`;
    return out;
  },
});

command({
  name: "deck unset",
  summary: "Remove this deck's own overrides so the values are inherited again.",
  args: [
    { name: "deck", description: "Deck name.", required: true },
    { name: "keys", description: "Setting names. Omit with --all or --today.", variadic: true },
  ],
  flags: [
    { name: "all", type: "boolean", description: "Remove every override." },
    { name: "today", type: "boolean", description: "Clear temporary today-only daily limits (todayLimits)." },
    RESCHEDULE_FLAG,
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck unset "Networks" deadline', 'etude deck unset "Spanish" --today', 'etude deck unset "Networks" --all'],
  output: "{ deck, removed, config, changed }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    const keys: string[] = ctx.flags.all
      ? Object.keys(d.config).filter((k) => k !== "skin" && k !== "skinBundle")
      : [...ctx.args.keys, ...(ctx.flags.today ? ["todayLimits"] : [])];
    if (!keys.length && !ctx.flags.all) throw new CliError("name the settings to reset, --today, or --all");
    const { config, removed } = unsetConfigKeys(d.config, keys);
    const after = e.updateDeck(d.name, { config });
    const changed = diffConfig(d.resolved, after.resolved);
    const out: Record<string, unknown> = { deck: d.name, removed, config: after.config, changed };
    if (ctx.flags.reschedule) out.rescheduled = e.reschedule({ deck: d.name }).rescheduled;
    else if (needsReschedule(changed)) out.hint = `run \`etude card reschedule --deck "${d.name}"\` to apply the change to studied cards`;
    return out;
  },
});

command({
  name: "deck optimize",
  summary: "Fit the FSRS weights this deck uses to the history of every deck sharing them (Anki's Optimize).",
  description: `The weights belong to the deck's preset, or to the deck itself when it overrides them, and --apply saves them there. ${OPTIMIZE_DESCRIPTION}`,
  args: [{ name: "deck", description: "Deck name.", required: true }],
  flags: OPTIMIZE_FLAGS,
  writes: true,
  dryRun: "self",
  examples: ['etude deck optimize "Networks"', 'etude deck optimize "Networks" --apply --reschedule'],
  output: OPTIMIZE_OUTPUT,
  run: (ctx) => optimizeCommand(ctx, { deck: ctx.args.deck }),
});

command({
  name: "deck preset",
  summary: "Attach a preset to a deck, or detach it with `none`.",
  args: [
    { name: "deck", description: "Deck name.", required: true },
    { name: "preset", description: "Preset id, or `none`.", required: true },
  ],
  flags: [{ name: "clear-overrides", type: "boolean", description: "Also drop the deck's own overrides so the preset fully applies." }, RESCHEDULE_FLAG],
  writes: true,
  dryRun: true,
  examples: ['etude deck preset "Networks" exam', 'etude deck preset "Networks" none'],
  output: "{ deck, presetId, changed }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    const id = /^(none|null|-)$/i.test(ctx.args.preset) ? null : ctx.args.preset;
    const after = e.updateDeck(d.name, { presetId: id, ...(ctx.flags["clear-overrides"] ? { config: {} } : {}) });
    const changed = diffConfig(d.resolved, after.resolved);
    const out: Record<string, unknown> = { deck: d.name, presetId: after.presetId, changed };
    if (ctx.flags.reschedule) out.rescheduled = e.reschedule({ deck: d.name }).rescheduled;
    else if (needsReschedule(changed)) out.hint = `run \`etude card reschedule --deck "${d.name}"\` to apply the change to studied cards`;
    return out;
  },
});

command({
  name: "deck home",
  summary: "Show or set a deck's recursive Deck Home (queue, catalog, a card type's home, or custom HTML/CSS/JS).",
  description: "Each deck or subdeck chooses its own home (never inherited from parent decks). Without flags, prints the deck's resolved home, direct subdecks and cards.",
  args: [{ name: "deck", description: "Deck name.", required: true }],
  flags: [
    { name: "mode", type: "string", description: 'Built-in mode: "queue" (default) or "catalog".' },
    { name: "type", type: "string", description: "Use this card type's custom home view." },
    { name: "html", type: "string", description: "Custom home HTML (`-` reads stdin)." },
    { name: "html-file", type: "string", description: "Read custom home HTML from a file.", placeholder: "PATH" },
    { name: "css-file", type: "string", description: "Read custom home CSS from a file.", placeholder: "PATH" },
    { name: "js-file", type: "string", description: "Read custom home JS from a file.", placeholder: "PATH" },
    { name: "clear", type: "boolean", description: "Remove the deck's own home override (falls back to its card type or queue)." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude deck home "Piano Hero"', 'etude deck home "Piano Hero" --mode catalog', 'etude deck home "Piano Hero::Rock" --type piano-hero'],
  output: "{ deck, subdecks, cards, stats }",
  run(ctx) {
    const e = ctx.e;
    const d = e.deck(ctx.args.deck);
    const html = textInput(ctx, ctx.flags.html, ctx.flags["html-file"]);
    const css = textInput(ctx, undefined, ctx.flags["css-file"]);
    const js = textInput(ctx, undefined, ctx.flags["js-file"]);
    const mutating = !!(ctx.flags.clear || ctx.flags.mode || ctx.flags.type || html !== undefined || css !== undefined || js !== undefined);
    if (!mutating) return e.deckHome(d.name);
    const next = { ...d.config };
    if (ctx.flags.clear) delete next.home;
    else if (ctx.flags.mode) {
      if (ctx.flags.mode !== "queue" && ctx.flags.mode !== "catalog") throw new CliError('--mode must be "queue" or "catalog"', "usage");
      next.home = ctx.flags.mode;
    } else if (ctx.flags.type) {
      e.type(ctx.flags.type);
      next.home = { type: ctx.flags.type };
    } else if (html !== undefined) {
      next.home = { html, ...(css ? { css } : {}), ...(js ? { js } : {}) };
    } else {
      throw new CliError("custom home needs --html or --html-file", "usage");
    }
    e.updateDeck(d.name, { config: next });
    return e.deckHome(d.name);
  },
});
