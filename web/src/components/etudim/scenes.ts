

export const ETUDIM_SCENES = [
  "linalg-svd",
  "linalg-eigen",
  "algo-dijkstra",
  "network-wave",
  "em-dipole",
  "music-overtone",
  "music-fifths",
  "chem-orbital",
  "bio-branching",
  "geo-geodesic",
  "chess-tactics",
  "signal-morse",
  "lang-script",
  "oru-golden",
] as const;

export type EtudimScene = (typeof ETUDIM_SCENES)[number];

const SCENE_RULES: readonly { scene: EtudimScene; pattern: RegExp }[] = [
  { scene: "linalg-svd", pattern: /\b(linear|algebra|matrix|matrices|svd|tensor|graphics|vision|geometry|math|mathematics|361)\b/i },
  { scene: "linalg-eigen", pattern: /\b(eigen|calc|calculus|stat|stats|statistics|prob|probability|vector|diff|differential|integral)\b/i },
  { scene: "algo-dijkstra", pattern: /\b(algo|algorithm|algorithms|graph|graphs|tree|trees|sort|sorting|struct|structures|cs|307)\b/i },
  { scene: "network-wave", pattern: /\b(network|networking|networks|http|https|tcp|udp|dns|socket|sockets|web|protocol|routing|371)\b/i },
  { scene: "music-fifths", pattern: /\b(hero|fifth|fifths|scale|scales|theory|rhythm|tempo|melody|guitar|violin|interval)\b/i },
  { scene: "music-overtone", pattern: /\b(piano|music|chord|chords|harmony|audio|acoustic|sound)\b/i },
  { scene: "em-dipole", pattern: /\b(physics|electro|electromagnetism|magnet|magnetism|circuit|circuits|eng|engineering|optic|optics|quantum|mechanics)\b/i },
  { scene: "chem-orbital", pattern: /\b(chem|chemistry|molec|molecule|molecules|atom|atomic|organic|periodic|element|elements)\b/i },
  { scene: "bio-branching", pattern: /\b(anatomy|bio|biology|med|medicine|neuro|physiology|organ|organs|muscle|muscles|bone|bones|heart|botany|cell|cells)\b/i },
  { scene: "geo-geodesic", pattern: /\b(geo|geography|world|countr\w*|capital\w*|map|maps|earth|history|icbc|road|drive|driving|flag|flags)\b/i },
  { scene: "chess-tactics", pattern: /\b(chess|tactic|tactics|strategy|opening|endgame|game|games)\b/i },
  { scene: "signal-morse", pattern: /\b(morse|binary|bit|bits|flippy|code|coding|signal|signals|logic)\b/i },
  { scene: "lang-script", pattern: /\b(vocab|vocabulary|german|english|ingl[eê]s|hanzi|kanji|chinese|japanese|spanish|french|korean|portuguese|language|languages|conversa|hsk)\b/i },
  { scene: "oru-golden", pattern: /\b(notes|showcase|etude|origami|design|art|architecture)\b/i },
  { scene: "linalg-svd", pattern: /\buniversity\b/i },
];

export const SCENE_FORMULA: Record<EtudimScene, string> = {
  "linalg-svd": "A = U Σ Vᵀ",
  "linalg-eigen": "A v = λ v",
  "algo-dijkstra": "d(s, t) = min Σ w(e)",
  "network-wave": "RTT = 2 d / c",
  "em-dipole": "∇ · E = ρ / ε₀",
  "music-overtone": "fₙ = (n / 2L) √(T / μ)",
  "music-fifths": "fₖ = f₀ · (3 / 2)ᵏ",
  "chem-orbital": "Ĥ ψ = E ψ",
  "bio-branching": "r₀³ = r₁³ + r₂³",
  "geo-geodesic": "cos θ = u · v",
  "chess-tactics": "Δr² + Δc² = 5",
  "signal-morse": "H(X) = −Σ p log₂ p",
  "lang-script": "f(r) ∝ 1 / r",
  "oru-golden": "φ = (1 + √5) / 2",
};

/** Deterministic 32-bit FNV-1a hash for stable subject-scene fallback on arbitrary deck names. */
function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Picks one of 14 curated Etudim mathematical/subject plates, checking the leaf deck name first
 *  so subdecks like "University::Algorithms" match their own discipline before ancestor context. */
export function pickEtudimScene(deckName: string): EtudimScene {
  const parts = deckName.split("::");
  const leaf = (parts[parts.length - 1] ?? deckName).replace(/[_/-]+/g, " ").trim();
  for (const rule of SCENE_RULES) {
    if (rule.pattern.test(leaf)) return rule.scene;
  }
  const full = deckName.replace(/::|[_/-]+/g, " ").trim();
  for (const rule of SCENE_RULES) {
    if (rule.pattern.test(full)) return rule.scene;
  }
  return ETUDIM_SCENES[fnv1a(full.toLowerCase()) % ETUDIM_SCENES.length];
}
