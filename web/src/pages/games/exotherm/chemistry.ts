// Species table, verified reaction set, and contact-cluster stoichiometry for EXOTHERM.
// Energies are standard reaction enthalpies at 298 K for each equation as written, sign-flipped so
// that released heat is positive. They are rounded to the nearest kJ.

import type { Reaction, ReactionId, Species, SpeciesCounts, SpeciesId } from "./types.ts";

type SpeciesRow = Omit<Species, "id">;

const ROWS: Record<SpeciesId, SpeciesRow> = {
  H2: { formula: "H₂", phase: "gas", material: "gas", radius: 35, valence: 1, charge: 0, core: "#ff9478", glow: "#ff6a45", atoms: { H: 2 } },
  O2: { formula: "O₂", phase: "gas", material: "gas", radius: 42, valence: 2, charge: 0, core: "#22aee0", glow: "#19c3ff", atoms: { O: 2 } },
  N2: { formula: "N₂", phase: "gas", material: "gas", radius: 41, valence: 3, charge: 0, core: "#5a68e8", glow: "#7484ff", atoms: { N: 2 } },
  CH4: { formula: "CH₄", phase: "gas", material: "gas", radius: 45, valence: 4, charge: 0, core: "#f08a10", glow: "#ffae2a", atoms: { C: 1, H: 4 } },
  CO2: { formula: "CO₂", phase: "gas", material: "gas", radius: 41, valence: 0, charge: 0, core: "#7c8c96", glow: "#a8c0cc", atoms: { C: 1, O: 2 } },
  CO: { formula: "CO", phase: "gas", material: "gas", radius: 38, valence: 2, charge: 0, core: "#8a4f3c", glow: "#d0704a", atoms: { C: 1, O: 1 } },
  NH3: { formula: "NH₃", phase: "gas", material: "gas", radius: 39, valence: 1, charge: 0, core: "#9055e8", glow: "#b585ff", atoms: { N: 1, H: 3 } },
  Cl2: { formula: "Cl₂", phase: "gas", material: "gas", radius: 44, valence: 1, charge: -1, core: "#a3c414", glow: "#cdea3c", atoms: { Cl: 2 } },
  H2O: { formula: "H₂O", phase: "liquid", material: "liquid", radius: 37, valence: 0, charge: 0, core: "#1766d8", glow: "#3fa4ff", atoms: { H: 2, O: 1 } },
  HCl: { formula: "HCl", phase: "liquid", material: "liquid", radius: 39, valence: 1, charge: 1, core: "#0fa878", glow: "#2ff0b0", atoms: { H: 1, Cl: 1 } },
  Na: { formula: "Na", phase: "solid", material: "metal", radius: 39, valence: 1, charge: 1, core: "#cfc6b6", glow: "#ffb04a", atoms: { Na: 1 } },
  NaOH: { formula: "NaOH", phase: "solid", material: "crystal", radius: 41, valence: 1, charge: -1, core: "#c9a0ea", glow: "#d8a8ff", atoms: { Na: 1, O: 1, H: 1 } },
  NaCl: { formula: "NaCl", phase: "solid", material: "crystal", radius: 39, valence: 0, charge: 0, core: "#f3eee4", glow: "#ffe9c4", atoms: { Na: 1, Cl: 1 } },
  C: { formula: "C", phase: "solid", material: "soot", radius: 44, valence: 4, charge: 0, core: "#2b2725", glow: "#ff6a2a", atoms: { C: 1 } },
  NH4NO3: { formula: "NH₄NO₃", phase: "solid", material: "crystal", radius: 45, valence: 0, charge: 0, core: "#74d4f2", glow: "#8fe8ff", atoms: { N: 2, H: 4, O: 3 } },
  NH4Cl: { formula: "NH₄Cl", phase: "solid", material: "crystal", radius: 41, valence: 0, charge: 0, core: "#b9d4a0", glow: "#cdf0a8", atoms: { N: 1, H: 4, Cl: 1 } },
  NaHCO3: { formula: "NaHCO₃", phase: "solid", material: "crystal", radius: 43, valence: 0, charge: 0, core: "#efb890", glow: "#ffb27a", atoms: { Na: 1, H: 1, C: 1, O: 3 } },
};

export const SPECIES_IDS = Object.keys(ROWS) as SpeciesId[];

export const SPECIES = Object.fromEntries(
  SPECIES_IDS.map((id) => [id, { id, ...ROWS[id] }]),
) as Record<SpeciesId, Species>;

export const REACTIONS: readonly Reaction[] = [
  { id: "sodium-water", reactants: { Na: 2, H2O: 2 }, products: { NaOH: 2, H2: 1 }, kJ: 368, fuse: 0.22, tags: ["sodium"], blast: 1, equation: "2Na + 2H₂O → 2NaOH + H₂" },
  { id: "sodium-acid", reactants: { Na: 2, HCl: 2 }, products: { NaCl: 2, H2: 1 }, kJ: 480, fuse: 0.2, tags: ["sodium"], blast: 0.8, equation: "2Na + 2HCl → 2NaCl + H₂" },
  { id: "sodium-chlorine", reactants: { Na: 2, Cl2: 1 }, products: { NaCl: 2 }, kJ: 822, fuse: 0.4, tags: ["sodium", "photo"], blast: 0.55, equation: "2Na + Cl₂ → 2NaCl" },
  { id: "hydrogen-burn", reactants: { O2: 1, H2: 2 }, products: { H2O: 2 }, kJ: 572, fuse: 0.42, tags: ["combustion", "gas"], blast: 0.5, equation: "2H₂ + O₂ → 2H₂O" },
  { id: "methane-complete", reactants: { CH4: 1, O2: 2 }, products: { CO2: 1, H2O: 2 }, kJ: 890, fuse: 0.45, tags: ["combustion", "gas"], blast: 0.6, equation: "CH₄ + 2O₂ → CO₂ + 2H₂O" },
  { id: "methane-co", reactants: { CH4: 2, O2: 3 }, products: { CO: 2, H2O: 4 }, kJ: 1215, fuse: 2.6, tags: ["combustion", "incomplete", "gas"], blast: 0.4, equation: "2CH₄ + 3O₂ → 2CO + 4H₂O" },
  { id: "methane-soot", reactants: { CH4: 1, O2: 1 }, products: { C: 1, H2O: 2 }, kJ: 497, fuse: 3.2, tags: ["combustion", "incomplete", "gas"], blast: 0.2, equation: "CH₄ + O₂ → C + 2H₂O" },
  { id: "hydrogen-chlorine", reactants: { Cl2: 1, H2: 1 }, products: { HCl: 2 }, kJ: 185, fuse: 0.6, tags: ["gas", "photo"], blast: 0.4, equation: "H₂ + Cl₂ → 2HCl" },
  { id: "neutralize", reactants: { HCl: 1, NaOH: 1 }, products: { NaCl: 1, H2O: 1 }, kJ: 57, fuse: 0.18, tags: [], blast: 0.12, equation: "HCl + NaOH → NaCl + H₂O" },
  { id: "haber", reactants: { N2: 1, H2: 3 }, products: { NH3: 2 }, kJ: 92, fuse: 1.1, tags: ["gas", "haber"], blast: 0.2, equation: "N₂ + 3H₂ → 2NH₃" },
  { id: "ammonium-chloride", reactants: { NH3: 1, HCl: 1 }, products: { NH4Cl: 1 }, kJ: 176, fuse: 0.25, tags: [], blast: 0.15, equation: "NH₃ + HCl → NH₄Cl" },
  { id: "carbon-methane", reactants: { C: 1, H2: 2 }, products: { CH4: 1 }, kJ: 75, fuse: 0.5, relic: "stoich-purifier", tags: ["carbon"], blast: 0.15, equation: "C + 2H₂ → CH₄" },
  { id: "carbon-burn", reactants: { C: 1, O2: 1 }, products: { CO2: 1 }, kJ: 394, fuse: 0.9, tags: ["combustion", "carbon"], blast: 0.4, equation: "C + O₂ → CO₂" },
  { id: "co-burn", reactants: { O2: 1, CO: 2 }, products: { CO2: 2 }, kJ: 566, fuse: 0.45, tags: ["combustion", "gas"], blast: 0.45, equation: "2CO + O₂ → 2CO₂" },
  { id: "scrub-co2", reactants: { CO2: 1, NaOH: 1 }, products: { NaHCO3: 1 }, kJ: 132, fuse: 0.35, tags: [], blast: 0.1, equation: "CO₂ + NaOH → NaHCO₃" },
  { id: "bicarb-fizz", reactants: { NaHCO3: 1, HCl: 1 }, products: { NaCl: 1, H2O: 1, CO2: 1 }, kJ: -31, fuse: 0.25, tags: ["cooling"], blast: 0.35, cool: 16, equation: "NaHCO₃ + HCl → NaCl + H₂O + CO₂" },
  { id: "nitrate-dissolve", reactants: { NH4NO3: 1, H2O: 1 }, products: { H2O: 1 }, dissolved: { NH4NO3: 1 }, kJ: -26, fuse: 0.3, tags: ["cooling", "dissolve"], blast: 0, cool: 30, equation: "NH₄NO₃ → NH₄⁺ + NO₃⁻" },
  { id: "salammoniac-dissolve", reactants: { NH4Cl: 1, H2O: 1 }, products: { H2O: 1 }, dissolved: { NH4Cl: 1 }, kJ: -15, fuse: 1.2, tags: ["cooling", "dissolve"], blast: 0, cool: 12, equation: "NH₄Cl → NH₄⁺ + Cl⁻" },
  { id: "salt-dissolve", reactants: { NaCl: 1, H2O: 1 }, products: { H2O: 1 }, dissolved: { NaCl: 1 }, kJ: -4, fuse: 2.2, tags: ["dissolve"], blast: 0, cool: 1, equation: "NaCl → Na⁺ + Cl⁻" },
  { id: "water-gas", reactants: { C: 1, H2O: 1 }, products: { CO: 1, H2: 1 }, kJ: -131, fuse: 0.9, minHeat: 58, tags: ["cooling", "carbon"], blast: 0.1, cool: 18, equation: "C + H₂O → CO + H₂" },
  { id: "boudouard", reactants: { C: 1, CO2: 1 }, products: { CO: 2 }, kJ: -172, fuse: 1, minHeat: 70, tags: ["cooling", "carbon"], blast: 0.1, cool: 22, equation: "C + CO₂ → 2CO" },
  { id: "water-boil", reactants: { H2O: 1 }, products: {}, dissolved: { H2O: 1 }, kJ: -44, fuse: 2.4, minHeat: 62, tags: ["dissolve"], blast: 0, cool: 3, equation: "H₂O(l) → H₂O(g)" },
];

export const REACTION_BY_ID = Object.fromEntries(REACTIONS.map((r) => [r.id, r])) as Record<ReactionId, Reaction>;

export function countEntries(counts: SpeciesCounts): [SpeciesId, number][] {
  return Object.entries(counts) as [SpeciesId, number][];
}

/** Total atoms per element for one side of an equation. */
export function countAtoms(...sides: readonly (SpeciesCounts | undefined)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const side of sides) {
    if (!side) continue;
    for (const [id, n] of countEntries(side)) {
      for (const [el, k] of Object.entries(SPECIES[id].atoms)) out[el] = (out[el] ?? 0) + k * n;
    }
  }
  return out;
}

const LEADS = new Map<SpeciesId, readonly Reaction[]>();
for (const id of SPECIES_IDS) {
  LEADS.set(id, REACTIONS.filter((r) => countEntries(r.reactants)[0][0] === id));
}

const PARTNERS = new Set<string>();
for (const r of REACTIONS) {
  if (r.minHeat !== undefined || r.relic || r.id === "salt-dissolve") continue;
  const ids = countEntries(r.reactants).map(([id]) => id);
  for (const a of ids) for (const b of ids) if (a !== b) PARTNERS.add(`${a}|${b}`);
}

/** True when two species attract each other because they share a ready reaction. */
export function arePartners(a: SpeciesId, b: SpeciesId): boolean {
  return PARTNERS.has(`${a}|${b}`);
}

/**
 * Limiting-reagent rule for methane: two O₂ per CH₄ burn cleanly, 1.5 leave carbon monoxide,
 * and anything leaner drops soot.
 */
export function resolveMethaneBurn(ch4: number, o2: number): ReactionId | null {
  if (ch4 < 1 || o2 < 1) return null;
  if (o2 >= ch4 * 2) return "methane-complete";
  if (ch4 >= 2 && o2 >= 3 && o2 >= ch4 * 1.5) return "methane-co";
  return "methane-soot";
}

export interface ClusterNode {
  readonly species: SpeciesId;
  /** Indices of nodes in bonding contact with this one. */
  readonly links: readonly number[];
}

const MAX_CLUSTER_DEPTH = 3;

/** Breadth-first walk through touching nodes of the allowed species, nearest contacts first. */
function reachable(nodes: readonly ClusterNode[], seed: number, allowed: SpeciesCounts, blocked: ReadonlySet<number>): number[] {
  const seen = new Set([seed]);
  const order = [seed];
  let frontier = [seed];
  for (let depth = 0; depth < MAX_CLUSTER_DEPTH && frontier.length > 0; depth++) {
    const next: number[] = [];
    for (const i of frontier) {
      for (const j of nodes[i].links) {
        if (seen.has(j) || blocked.has(j) || allowed[nodes[j].species] === undefined) continue;
        seen.add(j);
        order.push(j);
        next.push(j);
      }
    }
    frontier = next;
  }
  return order;
}

export function countSpecies(nodes: readonly ClusterNode[], indices: readonly number[], id: SpeciesId): number {
  let n = 0;
  for (const i of indices) if (nodes[i].species === id) n++;
  return n;
}

/** Exact stoichiometric member set for `reaction` around `seed`, or null when a reagent is short. */
export function findCluster(
  nodes: readonly ClusterNode[], seed: number, reaction: Reaction, blocked: ReadonlySet<number> = new Set(),
): number[] | null {
  const need: SpeciesCounts = { ...reaction.reactants };
  const members: number[] = [];
  for (const i of reachable(nodes, seed, reaction.reactants, blocked)) {
    const id = nodes[i].species;
    const left = need[id] ?? 0;
    if (left <= 0) continue;
    need[id] = left - 1;
    members.push(i);
  }
  return countEntries(need).every(([, n]) => n <= 0) ? members : null;
}

export interface ReactionMatch {
  readonly reaction: Reaction;
  readonly seed: number;
  readonly members: readonly number[];
}

export interface MatchContext {
  readonly heat: number;
  readonly hasRelic: (id: NonNullable<Reaction["relic"]>) => boolean;
}

/** All reactions currently satisfied by touching orbs, in priority order without shared members. */
export function matchReactions(nodes: readonly ClusterNode[], ctx: MatchContext): ReactionMatch[] {
  const found: ReactionMatch[] = [];
  const used = new Set<number>();
  for (const reaction of REACTIONS) {
    if (reaction.minHeat !== undefined && ctx.heat < reaction.minHeat) continue;
    if (reaction.relic && !ctx.hasRelic(reaction.relic)) continue;
    for (let i = 0; i < nodes.length; i++) {
      if (used.has(i) || !LEADS.get(nodes[i].species)?.includes(reaction)) continue;
      const members = findCluster(nodes, i, reaction, used);
      if (!members) continue;
      if (nodes[i].species === "CH4") {
        const pool = reachable(nodes, i, reaction.reactants, used);
        const verdict = resolveMethaneBurn(countSpecies(nodes, pool, "CH4"), countSpecies(nodes, pool, "O2"));
        if (verdict !== reaction.id) continue;
      }
      for (const m of members) used.add(m);
      found.push({ reaction, seed: i, members });
    }
  }
  return found;
}

const MULTI_BODY_REACTIONS = REACTIONS.filter(
  (r) =>
    !r.tags.includes("incomplete") &&
    countEntries(r.reactants).length >= 2 &&
    countEntries(r.reactants).reduce((sum, [, n]) => sum + n, 0) >= 3,
);

export function formatMissing(missing: SpeciesCounts): string {
  return countEntries(missing)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `+${n > 1 ? n : ""}${SPECIES[id].formula}`)
    .join(" ");
}

export interface PartialMatch {
  readonly reaction: Reaction;
  readonly members: readonly number[];
  readonly missing: SpeciesCounts;
  readonly missingCount: number;
  readonly primaryMissing: SpeciesId;
  readonly label: string;
}

/**
 * Touching partner clusters that belong to a 3- or 4-body reaction but still lack one or more
 * reagent orbs (e.g. H₂ + O₂ needing +H₂, 2Na + H₂O needing +H₂O, N₂ + H₂ needing +2H₂).
 */
export function findPartialMatches(
  nodes: readonly ClusterNode[],
  ctx: MatchContext,
  used: ReadonlySet<number> = new Set(),
): PartialMatch[] {
  const candidates: (PartialMatch & { readonly order: number })[] = [];
  for (let order = 0; order < MULTI_BODY_REACTIONS.length; order++) {
    const reaction = MULTI_BODY_REACTIONS[order];
    if (reaction.minHeat !== undefined && ctx.heat < reaction.minHeat) continue;
    if (reaction.relic && !ctx.hasRelic(reaction.relic)) continue;
    const leadSpecies = countEntries(reaction.reactants)[0][0];
    for (let i = 0; i < nodes.length; i++) {
      if (used.has(i) || nodes[i].species !== leadSpecies) continue;
      // Anchor on a lead orb touching a partner species so `members` always spans a live tether.
      const hasPartnerLink = nodes[i].links.some(
        (j) => !used.has(j) && nodes[j].species !== leadSpecies && reaction.reactants[nodes[j].species] !== undefined,
      );
      if (!hasPartnerLink) continue;
      const pool = reachable(nodes, i, reaction.reactants, used);
      const need: SpeciesCounts = { ...reaction.reactants };
      const members: number[] = [];
      const present = new Set<SpeciesId>();
      for (const idx of pool) {
        const id = nodes[idx].species;
        const left = need[id] ?? 0;
        if (left <= 0) continue;
        need[id] = left - 1;
        members.push(idx);
        present.add(id);
      }
      if (present.size < 2) continue;
      const missingEntries = countEntries(need).filter(([, n]) => n > 0);
      if (missingEntries.length === 0) continue;
      const missing = Object.fromEntries(missingEntries) as SpeciesCounts;
      const missingCount = missingEntries.reduce((sum, [, n]) => sum + n, 0);
      candidates.push({
        reaction,
        members,
        missing,
        missingCount,
        primaryMissing: missingEntries[0][0],
        label: formatMissing(missing),
        order,
      });
    }
  }
  candidates.sort((a, b) => a.missingCount - b.missingCount || a.order - b.order);
  const claimed = new Set<number>(used);
  const found: PartialMatch[] = [];
  for (const c of candidates) {
    if (c.members.some((m) => claimed.has(m))) continue;
    for (const m of c.members) claimed.add(m);
    found.push({
      reaction: c.reaction,
      members: c.members,
      missing: c.missing,
      missingCount: c.missingCount,
      primaryMissing: c.primaryMissing,
      label: c.label,
    });
  }
  return found;
}
