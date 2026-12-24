import { buildAgenda, type Agenda } from "./agenda.ts";
import type { Db, Row } from "./db.ts";
import { EtudeError, deckIcon } from "./errors.ts";
import type { CardRow, CardTypeDef, Deck, DeckSkinBundle, DeckSkinSlot, PresetConfig, Template } from "./model.ts";
import * as sched from "./scheduler.ts";
import { deckParts, parse } from "./util.ts";
import { itemTitle } from "./engine-labels.ts";
import type { DeckCapabilities, ResolvedHome } from "./engine-contracts.ts";
import { deckAncestors, type QueueSource } from "./queue-source.ts";
import { normDeck, type DeckRead } from "./engine-config.ts";
import { optionalType } from "./engine-types.ts";

export interface DeckHost {
  engine: DeckCapabilities;
  deckRead(): DeckRead | undefined;
  deckRow(nameOrId: string | number): Row;
  deckFromRow(r: Row): Deck;
  typeSchedulerLayer(typeId: string): Partial<PresetConfig> | null;
  checkSchedulerRef(config: Partial<PresetConfig> | undefined): void;
  tx: Db["tx"];
  orderedDecks(includeArchived?: boolean): Row[];
  homeForRow(row: Row, directTypes?: string[]): ResolvedHome;
  queueSource(): QueueSource;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

// ----------------------------------------------------------- decks/presets

/** A picker selection identifies a deck, not permission to merge by name. null stages a new path. */
export function checkDestination(host: DeckHost, name: string, expected: number | null, retry?: string) {
  const parts = deckParts(name);
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join("::");
    const row = host.engine.db.get("SELECT id, archived FROM decks WHERE name = ? COLLATE NOCASE", path);
    if (row?.archived) throw new EtudeError("Deck is archived", 409);
    if (i < parts.length || (row?.id ?? null) === expected) continue;
    // An acknowledged or retried first item is allowed to find its own newly-created deck.
    if (row && expected === null && retry && host.engine.db.get("SELECT 1 FROM items WHERE id = ? AND deck_id = ?", retry, row.id)) continue;
    throw new EtudeError("Deck changed. Choose the destination again.", 409);
  }
}

export function ensureDeck(host: DeckHost, name: string): number {
  if (String(name ?? "").includes("\u0000")) throw new EtudeError("deck name cannot contain NUL bytes");
  const parts = deckParts(name);
  if (!parts.length) throw new EtudeError("deck name is empty");
  if (parts.join("::").length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
  let id = 0;
  let prefix = "";
  for (let i = 0; i < parts.length; i++) {
    const path = prefix ? `${prefix}::${parts[i]}` : parts[i];
    const row = host.engine.db.get<{ id: number; name: string }>(
      "SELECT id, name FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
      path,
      path,
    );
    if (row) {
      id = row.id;
      prefix = row.name;
    } else {
      id = Number(host.engine.db.run("INSERT INTO decks (name) VALUES (?)", path).lastInsertRowid);
      prefix = path;
    }
  }
  return id;
}

export function deckRow(host: DeckHost, nameOrId: string | number): Row {
  const read = host.deckRead();
  const norm = typeof nameOrId === "number" ? null : normDeck(nameOrId);
  const exact = norm && read?.decks?.get(norm);
  if (exact) return exact;
  const row =
    typeof nameOrId === "number"
      ? host.engine.db.get("SELECT * FROM decks WHERE id = ?", nameOrId)
      : host.engine.db.get("SELECT * FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1", norm, norm);
  if (!row) throw new EtudeError(`unknown deck "${nameOrId}"`, 404);
  return row;
}

export function deck(host: DeckHost, nameOrId: string | number): Deck & { resolved: PresetConfig; inherited: PresetConfig; presetBase: PresetConfig } {
  const r = host.deckRow(nameOrId);
  return {
    ...host.deckFromRow(r),
    resolved: host.engine.configFor(r.name),
    /** What applies before this deck's own overrides (parents and its preset). */
    inherited: host.engine.configFor(r.name, { excludeOwn: true }),
    /** What applies before this deck's preset (parents only). */
    presetBase: host.engine.configFor(r.name, { excludeOwn: true, excludePreset: true }),
  };
}

/** Card types in a deck (subdecks too) that pick their own scheduler, used while no deck layer sets one. */
export function typeSchedulers(host: DeckHost, nameOrId: string | number): { type: string; name: string; scheduler: string; cards: number }[] {
  const deckName = host.deckRow(nameOrId).name;
  const prefix = deckName + "::";
  return host.engine.db
    .all<{ type: string; cards: number }>(
      "SELECT i.type, COUNT(c.id) AS cards FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?) GROUP BY i.type ORDER BY i.type",
      deckName,
      prefix,
      prefix,
    )
    .flatMap((r) => {
      const scheduler = host.typeSchedulerLayer(r.type)?.scheduler;
      return scheduler ? [{ type: r.type, name: host.engine.type(r.type).name, scheduler, cards: r.cards }] : [];
    });
}

export function deckFromRow(r: Row): Deck {
  return { id: r.id, name: r.name, presetId: r.preset_id, config: parse(r.config, {}), description: r.description, instructions: r.instructions, archived: !!r.archived, position: r.position ?? null, icon: r.icon ?? null };
}

const SKIN_REF_RE = /^(?:skin:[a-z0-9][a-z0-9-]{0,39}|media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp))$/;
const SKIN_SLOTS = new Set<DeckSkinSlot>(["card", "square", "banner"]);

function validateSkinRef(value: unknown): string {
  if (typeof value !== "string" || !SKIN_REF_RE.test(value)) {
    throw new EtudeError("deck skin must be skin:<id>, media:files/<image> or null");
  }
  return value;
}

function validateSkinBundle(value: unknown): DeckSkinBundle | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new EtudeError("deck skinBundle must be an object with card, square, or banner image refs, or null");
  }
  const out: DeckSkinBundle = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!SKIN_SLOTS.has(k as DeckSkinSlot)) {
      throw new EtudeError(`unknown deck skinBundle slot "${k}" (expected card, square, or banner)`);
    }
    if (v == null || v === "") continue;
    out[k as DeckSkinSlot] = validateSkinRef(v);
  }
  if (!Object.keys(out).length) {
    throw new EtudeError("deck skinBundle must include at least one of card, square, or banner");
  }
  return out;
}

export function updateDeck(host: DeckHost, nameOrId: string | number, patch: Partial<Pick<Deck, "presetId" | "config" | "description" | "instructions" | "archived" | "icon">> & { name?: string; skin?: string | null; skinBundle?: DeckSkinBundle | null }) {
  const r = host.deckRow(nameOrId);
  if (patch.config) {
    const e = sched.validateConfig(patch.config);
    if (e.length) throw new EtudeError(e.join("; "));
    host.checkSchedulerRef(patch.config);
  }
  if (patch.presetId) host.engine.preset(patch.presetId);
  const validatedIcon = patch.icon !== undefined ? deckIcon(patch.icon) : undefined;
  // Skin-only writes must not replace scheduling overrides (and vice versa).
  const rawSkin = patch.skin !== undefined ? patch.skin : patch.config?.skin;
  const rawBundle = patch.skinBundle !== undefined ? patch.skinBundle : patch.config?.skinBundle;
  const skin = rawSkin === undefined ? undefined : rawSkin === null ? null : validateSkinRef(rawSkin);
  const skinBundle = rawBundle === undefined ? undefined : validateSkinBundle(rawBundle);
  let targetId: number = r.id;
  host.tx(() => {
    if (patch.name !== undefined && (String(patch.name).includes("\u0000") || normDeck(patch.name) !== r.name)) {
      targetId = host.engine.renameDeck(r.name, patch.name);
    }
    const target = targetId === r.id ? r : host.deckRow(targetId);
    const icon = validatedIcon !== undefined ? validatedIcon : target.icon ?? null;
    let config = target.config;
    if (patch.config !== undefined || skin !== undefined || skinBundle !== undefined) {
      const current = parse<Deck["config"]>(target.config, {});
      const next = { ...(patch.config ?? current) };
      let nextSkin = skin === undefined ? current.skin : skin;
      let nextBundle = skinBundle === undefined ? current.skinBundle : skinBundle;
      if (skinBundle !== undefined) {
        if (skinBundle === null) {
          nextBundle = undefined;
          if (skin === undefined) nextSkin = undefined;
        } else {
          nextBundle = skinBundle;
          if (skin === undefined) nextSkin = skinBundle.card ?? skinBundle.square ?? skinBundle.banner;
        }
      } else if (skin !== undefined) {
        // Explicit single-skin write (built-in skin:<id>, single media:..., or null) supersedes any previous custom bundle.
        nextBundle = undefined;
      }
      if (nextSkin == null) delete next.skin;
      else next.skin = nextSkin;
      if (nextBundle == null) delete next.skinBundle;
      else next.skinBundle = nextBundle;
      config = json(next);
    }
    host.engine.db.run(
      "UPDATE decks SET preset_id = ?, config = ?, description = ?, instructions = ?, archived = ?, icon = ? WHERE id = ?",
      patch.presetId !== undefined ? patch.presetId : target.preset_id,
      config,
      patch.description !== undefined ? patch.description : target.description,
      patch.instructions !== undefined ? patch.instructions : target.instructions,
      patch.archived !== undefined ? Number(patch.archived) : target.archived,
      icon,
      targetId,
    );
  });
  return host.engine.deck(targetId);
}

export function renameDeck(host: DeckHost, from: string, to: string): number {
  if (String(to ?? "").includes("\u0000")) throw new EtudeError("deck name cannot contain NUL bytes");
  const srcRow = host.deckRow(from);
  const src = srcRow.name as string;
  const dstParts = deckParts(to);
  if (!dstParts.length) throw new EtudeError("deck name is empty");
  let dst = dstParts.join("::");
  if (dst.length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
  if (dst === src) return srcRow.id;
  if (dst.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
  const srcPrefix = src + "::";
  return host.tx(() => {
    const parentRaw = dstParts.slice(0, -1).join("::");
    if (parentRaw) {
      const parentId = host.engine.ensureDeck(parentRaw);
      const parentName = host.engine.db.get<{ name: string }>("SELECT name FROM decks WHERE id = ?", parentId)!.name;
      dst = `${parentName}::${dstParts.at(-1)!}`;
      if (dst === src) return srcRow.id;
      if (dst.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
    }
    const rows = host.engine.db.all<{ id: number; name: string; archived: number }>(
      "SELECT id, name, archived FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ? ORDER BY length(name), id",
      src,
      srcPrefix,
      srcPrefix,
    );
    let targetId: number = srcRow.id;
    const destinations = new Map<string, string>();
    for (const r of rows) {
      const split = r.name.lastIndexOf("::");
      const parent = destinations.get(r.name.slice(0, split));
      const name = parent ? parent + r.name.slice(split) : dst + r.name.slice(src.length);
      if (name.length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
      const clash = host.engine.db.get<{ id: number; name: string; archived: number }>(
        "SELECT id, name, archived FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
        name,
        name,
      );
      if (clash && clash.id !== r.id) {
        if (!r.archived && clash.archived) throw new EtudeError("Destination deck is archived", 409);
        // Merge into the existing deck.
        destinations.set(r.name, clash.name);
        host.engine.db.run("UPDATE items SET deck_id = ? WHERE deck_id = ?", clash.id, r.id);
        host.engine.db.run("DELETE FROM decks WHERE id = ?", r.id);
        if (r.id === srcRow.id) targetId = clash.id;
      } else {
        destinations.set(r.name, name);
        host.engine.db.run("UPDATE decks SET name = ? WHERE id = ?", name, r.id);
        if (r.id === srcRow.id) targetId = r.id;
      }
    }
    return targetId;
  });
}

/**
 * Moves a deck, with its subdecks, under `parent` ("" for the top level), keeping its own name,
 * and puts it at `index` among its new siblings (the end when left out). Refuses to merge: if
 * the new parent already has a deck of that name, rename one of them first.
 */
export function moveDeck(host: DeckHost, name: string, parent: string, index?: number) {
  const src = host.deckRow(name).name;
  const p = normDeck(parent) ? host.deckRow(parent).name : "";
  if (p === src || p.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
  const leaf = deckParts(src).at(-1)!;
  const dst = p ? `${p}::${leaf}` : leaf;
  return host.tx(() => {
    if (dst !== src) {
      if (host.engine.db.get("SELECT 1 FROM decks WHERE name = ? COLLATE NOCASE", dst)) throw new EtudeError(`${p ? `"${p}"` : "The top level"} already has a deck called "${leaf}"`, 409);
      host.engine.renameDeck(src, dst);
    }
    const depth = deckParts(dst).length;
    const siblings = host.orderedDecks()
      .map((r) => r.name as string)
      .filter((n) => n !== dst && deckParts(n).length === depth && (!p || n.startsWith(p + "::")));
    const at = index === undefined || !Number.isFinite(index) ? siblings.length : Math.max(0, Math.min(siblings.length, Math.trunc(index)));
    siblings.splice(at, 0, dst);
    host.engine.reorderDecks(p, siblings);
    return host.engine.deck(dst);
  });
}

export function setDeckArchived(host: DeckHost, name: string, archived: boolean, opts: { subdecks?: boolean } = {}) {
  const src = host.deckRow(name).name;
  const prefix = src + "::";
  const names = host.engine.db
    .all<{ name: string }>(
      "SELECT name FROM decks WHERE name = ? OR (? AND substr(name, 1, length(?)) = ?) ORDER BY name",
      src,
      Number(!!opts.subdecks),
      prefix,
      prefix,
    )
    .map((r) => r.name);
  host.tx(() => {
    for (const n of names) host.engine.db.run("UPDATE decks SET archived = ? WHERE name = ?", Number(archived), n);
  });
  return { decks: names, archived };
}

/** All content a deck deletion would remove, including archived items and subdecks. */
export function deckUsage(host: DeckHost, name: string): { items: number; cards: number } {
  const src = host.deckRow(name).name;
  const prefix = src + "::";
  const r = host.engine.db.get<{ items: number; cards: number }>(
    "SELECT COUNT(DISTINCT i.id) AS items, COUNT(c.id) AS cards FROM items i JOIN decks d ON d.id = i.deck_id LEFT JOIN cards c ON c.item_id = i.id WHERE d.name = ? OR substr(d.name, 1, length(?)) = ?",
    src,
    prefix,
    prefix,
  )!;
  return { items: r.items, cards: r.cards };
}

/** Deleting content requires an explicit opt-in; cards and history go with their items. */
export function deleteDeck(host: DeckHost, name: string, opts: { items?: boolean } = {}) {
  const src = host.deckRow(name).name;
  const prefix = src + "::";
  host.tx(() => {
    const n = host.engine.deckUsage(src).items;
    if (n && !opts.items) throw new EtudeError(`deck "${src}" holds ${n} item(s); use --items to delete them too`);
    if (opts.items) host.engine.db.run("DELETE FROM items WHERE deck_id IN (SELECT id FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ?)", src, prefix, prefix);
    host.engine.db.run("DELETE FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ?", src, prefix, prefix);
  });
}

/**
 * Resolves a deck's own Deck Home (never inherited from parent decks so recursion stays clean).
 * Explicit deck config wins; otherwise a single card type in the deck that declares `home` provides the default.
 */
export function resolveDeckHome(host: DeckHost, deckName: string): ResolvedHome {
  return host.homeForRow(host.deckRow(deckName));
}

export function homeForRow(host: DeckHost, row: Row, directTypes?: string[]): ResolvedHome {
  const own = parse<Partial<PresetConfig>>(row.config, {}).home;
  if (own !== undefined) {
    if (own === "queue") return { kind: "queue", spec: "queue", typeId: null, source: "deck" };
    if (own === "catalog") return { kind: "catalog", spec: "catalog", typeId: null, source: "deck" };
    if ("type" in own) {
      const def = optionalType(host.engine, own.type);
      if (def?.home === "catalog") return { kind: "catalog", spec: "catalog", typeId: def.id, source: "deck" };
      if (def?.home && typeof def.home === "object") return { kind: "custom", spec: { type: def.id }, typeId: def.id, source: "deck" };
      return { kind: "queue", spec: "queue", typeId: null, source: "deck" };
    }
    return { kind: "custom", spec: own, typeId: null, source: "deck" };
  }
  const types = directTypes ?? host.engine.db
    .all<{ type: string }>("SELECT DISTINCT type FROM items WHERE deck_id = ? AND archived = 0", row.id)
    .map((r) => r.type);
  if (types.length === 1) {
    const def = optionalType(host.engine, types[0]);
    if (def?.home === "catalog") return { kind: "catalog", spec: "catalog", typeId: def.id, source: "type" };
    if (def?.home && typeof def.home === "object") return { kind: "custom", spec: { type: def.id }, typeId: def.id, source: "type" };
  }
  return { kind: "queue", spec: "queue", typeId: null, source: "default" };
}

/** Returns the custom home template and optional type assets for a deck, or null if not custom. */
export function deckHomeTemplate(host: DeckHost, deckName: string): { template: Template; typeId: string | null } | null {
  const res = host.engine.resolveDeckHome(deckName);
  if (res.kind !== "custom") return null;
  if (typeof res.spec === "object" && "html" in res.spec) return { template: res.spec, typeId: null };
  if (typeof res.spec === "object" && "type" in res.spec) {
    const def = host.engine.type(res.spec.type);
    if (def.home && typeof def.home === "object") return { template: def.home, typeId: def.id };
  }
  return null;
}

/**
 * Read-only Deck Home data for a deck or subdeck: its direct subdecks (with counts and home kind),
 * its direct cards (public fields only, never private fields) with replayable `progress` (`sched_state`),
 * and summary stats.
 */
export function deckHome(host: DeckHost, deckName: string) {
  const row = host.deckRow(deckName);
  const d = host.deckFromRow(row);
  const resolved = host.engine.resolveDeckHome(d.name);
  const cfg = host.engine.configFor(d.name);
  const tree = host.engine.deckTree({ archived: d.archived });
  const selfNode = tree.find((n) => n.name === d.name);
  const prefix = d.name + "::";
  const subdecks = tree
    .filter((n) => n.name.startsWith(prefix) && !n.name.slice(prefix.length).includes("::"))
    .map((n) => ({
      name: n.name,
      title: deckParts(n.name).pop()!,
      icon: n.icon,
      description: n.description,
      home: n.home,
      mode: n.mode,
      cards: n.cards,
      unseen: n.unseen,
      new: n.new,
      learning: n.learning,
      learningSoon: n.learningSoon,
      review: n.review,
      doneToday: n.doneToday,
    }));
  const nowIso = iso(now());
  const cardRows = host.engine.db.all<CardRow & { type: string; fields: string; tags: string }>(
    "SELECT c.*, i.type, i.fields, i.tags FROM cards c JOIN items i ON i.id = c.item_id WHERE i.deck_id = ? AND i.archived = 0 ORDER BY i.ord, c.id",
    row.id,
  );
  const typeCache = new Map<string, { def: CardTypeDef | null; priv: Set<string> }>();
  const cards = cardRows.map((c) => {
    if (!typeCache.has(c.type)) {
      const def = optionalType(host.engine, c.type);
      const priv = new Set(["generator", "demo", "demoGrade"]);
      for (const f of def?.fields ?? []) if (f.private) priv.add(f.name);
      typeCache.set(c.type, { def, priv });
    }
    const { def, priv } = typeCache.get(c.type)!;
    const raw = def ? parse<Record<string, unknown>>(c.fields, {}) : {};
    const pub: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) if (!priv.has(k)) pub[k] = v;
    return {
      cardId: c.id,
      itemId: c.item_id,
      face: c.face,
      type: c.type,
      // The Browse index can use private answers in its cached title.
      title: itemTitle(def, pub, false),
      fields: pub,
      tags: parse<string[]>(c.tags, []),
      state: c.state,
      due: c.due,
      reps: c.reps,
      lapses: c.lapses,
      lastReview: c.last_review,
      progress: parse(c.sched_state ?? null, null),
      suspended: !!c.suspended,
      buried: !!(c.buried_until && c.buried_until > nowIso),
    };
  });
  const parts = deckParts(d.name);
  return {
    deck: {
      name: d.name,
      title: parts.pop()!,
      parent: parts.length ? parts.join("::") : null,
      description: d.description,
      icon: d.icon,
      mode: cfg.mode,
      home: resolved.kind,
      homeSource: resolved.source,
      typeId: resolved.typeId,
    },
    subdecks,
    cards,
    stats: {
      totalCards: selfNode?.cards ?? cards.length,
      dueCount: (selfNode?.new ?? 0) + Math.max(selfNode?.learning ?? 0, selfNode?.learningSoon ?? 0) + (selfNode?.review ?? 0),
      newCount: selfNode?.new ?? 0,
      learningCount: Math.max(selfNode?.learning ?? 0, selfNode?.learningSoon ?? 0),
      reviewCount: selfNode?.review ?? 0,
      doneToday: selfNode?.doneToday ?? 0,
      totalReps: cards.reduce((n, c) => n + c.reps, 0),
    },
  };
}

// ------------------------------------------------------------- overview

/** Decks in tree order: parents before children, siblings by position, then name. */
export function orderedDecks(host: DeckHost, includeArchived = false): Row[] {
  const read = host.deckRead();
  const rows = read?.decks
    ? [...read.decks.values()].filter((r) => includeArchived || !r.archived)
    : host.engine.db.all(includeArchived ? "SELECT * FROM decks" : "SELECT * FROM decks WHERE archived = 0");
  const byName = new Map(rows.map((r) => [r.name as string, r]));
  const key = (name: string) => {
    const parts = deckParts(name);
    return parts.map((leaf, i) => {
      const pos = byName.get(parts.slice(0, i + 1).join("::"))?.position;
      return { pos: pos == null ? Infinity : Number(pos), leaf: leaf.toLowerCase() };
    });
  };
  const keys = new Map(rows.map((r) => [r.name as string, key(r.name)]));
  return rows.sort((a, b) => {
    const ka = keys.get(a.name)!, kb = keys.get(b.name)!;
    for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
      if (ka[i].pos !== kb[i].pos) return ka[i].pos < kb[i].pos ? -1 : 1;
      if (ka[i].leaf !== kb[i].leaf) return ka[i].leaf < kb[i].leaf ? -1 : 1;
    }
    return ka.length - kb.length;
  });
}

/**
 * Puts the subdecks of `parent` ("" for top level) in the given order. `order` holds full deck
 * names; siblings left out keep their current relative order after the listed ones.
 */
export function reorderDecks(host: DeckHost, parent: string, order: string[]): string[] {
  return host.tx(() => {
    const p: string = normDeck(parent) ? host.deckRow(parent).name : "";
    const depth = p ? deckParts(p).length + 1 : 1;
    const isChild = (n: string) => deckParts(n).length === depth && (!p || n.startsWith(p + "::"));
    const current = host.engine.db
      .all("SELECT id, name, position FROM decks")
      .filter((r) => isChild(r.name))
      .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.name.localeCompare(b.name));
    // Match SQLite NOCASE, which folds ASCII only.
    const key = (name: string) => name.replace(/[A-Z]/g, (c) => c.toLowerCase());
    const ids = new Map(current.map((r) => [key(r.name), r]));
    const listed: Row[] = [];
    const seen = new Set<string>();
    for (const raw of order) {
      const r = ids.get(key(normDeck(raw)));
      if (!r) throw new EtudeError(`"${raw}" isn't a subdeck of ${p ? `"${p}"` : "the top level"}`);
      if (seen.has(r.name)) continue;
      seen.add(r.name);
      listed.push(r);
    }
    const final = [...listed, ...current.filter((r) => !seen.has(r.name))];
    final.forEach((r, i) => {
      if (r.position !== i) host.engine.db.run("UPDATE decks SET position = ? WHERE id = ?", i, r.id);
    });
    return final.map((r) => r.name);
  });
}

function subtreeTotals(decks: Row[], totals: Map<number, Row>) {
  const byName = new Map(decks.map((d) => [d.name as string, { archived: d.archived, cards: 0, unseen: 0 }]));
  for (const deck of decks) {
    const direct = totals.get(deck.id);
    if (!direct) continue;
    const add = (name: string) => {
      const parent = byName.get(name);
      if (parent && (!deck.archived || parent.archived)) {
        parent.cards += Number(direct.cards ?? 0);
        parent.unseen += Number(direct.new ?? 0);
      }
    };
    add(deck.name);
    for (const name of deckAncestors(deck.name)) add(name);
  }
  return byName;
}

export function buildDeckTree(host: DeckHost, archived: boolean) {
  const decks = host.orderedDecks(archived);
  const t = now();
  // Recognize bundled cards by provenance, including after a deck rename. Names alone are user data.
  const examples = host.engine.db.all<{ name: string }>(`SELECT DISTINCT d.name FROM items i JOIN decks d ON i.deck_id = d.id
    WHERE i.id GLOB 'notes-tutorial.*' AND i.source GLOB 'note:*'`);
  // Read once on the first deck with cards: every deck's counts come from it.
  let src: QueueSource | undefined;
  const totals = new Map(
    host.engine.db
      .all(`SELECT i.deck_id, COUNT(c.id) AS cards, SUM(c.state = 0) AS new,
                   CASE WHEN MIN(i.type) = MAX(i.type) THEN MIN(i.type) END AS soleType
            FROM items i LEFT JOIN cards c ON c.item_id = i.id WHERE i.archived = 0 GROUP BY i.deck_id`)
      .map((r) => [r.deck_id, r]),
  );
  const subtrees = subtreeTotals(decks, totals);
  const bundledNames = new Set<string>();
  for (const { name } of examples) {
    bundledNames.add(name);
    for (const parent of deckAncestors(name)) bundledNames.add(parent);
  }
  return decks.map((d) => {
    const { cards, unseen } = subtrees.get(d.name)!;
    const counts = cards ? host.engine.counts({ deck: d.name }, (src ??= host.queueSource())) : { new: 0, learning: 0, learningSoon: 0, review: 0, doneToday: 0, nextDue: null, locked: 0, credited: 0 };
    const cfg = host.engine.configFor(d.name);
    const bundled = bundledNames.has(d.name);
    const soleType = totals.get(d.id)?.soleType;
    const home = host.homeForRow(d, soleType == null ? [] : [soleType]).kind;
    return { ...host.deckFromRow(d), ...(bundled ? { examples: true } : {}), depth: deckParts(d.name).length - 1, cards, unseen, ...counts, deadline: cfg.deadline ?? null, mode: cfg.mode, home, at: iso(t) };
  });
}

export function buildDeckAgenda(host: DeckHost, opts: { past?: boolean; now?: Date }): Agenda {
  const decks = host.orderedDecks();
  const totals = new Map(
    host.engine.db
      .all("SELECT i.deck_id, COUNT(*) AS cards, SUM(c.state = 0) AS new FROM cards c JOIN items i ON i.id = c.item_id WHERE i.archived = 0 GROUP BY i.deck_id")
      .map((r) => [r.deck_id, r]),
  );
  const subtrees = subtreeTotals(decks, totals);
  return buildAgenda({
    now: opts.now ?? now(),
    past: opts.past,
    boards: host.engine.notes.liveBoards(),
    localTasks: host.engine.folders.databaseTasks(),
    decks: decks.map((d) => {
      const { cards, unseen } = subtrees.get(d.name)!;
      const deadline = host.engine.configFor(d.name).deadline;
      const own = parse<Partial<PresetConfig>>(d.config, {}).deadline !== undefined || deadline !== host.engine.configFor(d.name, { excludeOwn: true, excludePreset: true }).deadline;
      return { name: d.name as string, cards, unseen, deadline, own };
    }),
  });
}
