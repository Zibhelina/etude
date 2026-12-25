// Etude Explain — Visual STEM lectures (Open University), E3 Shorts & Product Films.
// Static HTML is emitted for instant first paint, SEO & Markdown mirrors; explain.js
// also hydrates live from https://sync.etude.study/explain-media/manifest.json so newly
// rendered episodes go live immediately without waiting for a site rebuild.

export const EXPLAIN_MEDIA_ORIGIN = "https://sync.etude.study/explain-media";

export interface ExplainEpisode {
  id: string;
  epNum: number;
  title: string;
  unitTitle: string;
  summary: string;
  ready: boolean;
  video?: string;
  thumb?: string;
  duration?: number;
  size?: number;
  aspect: "16:9";
}

export interface ExplainCourse {
  id: string;
  title: string;
  titlePt: string;
  subtitle: string;
  subtitlePt: string;
  accent: string;
  appCourse: string;
  guide?: string;
  cover: string;
  episodes: ExplainEpisode[];
}

export interface ExplainShort {
  id: string;
  epNum: number;
  season: number;
  title: string;
  titlePt: string;
  summary: string;
  summaryPt: string;
  video: string;
  thumb: string;
  aspect: "9:16";
}

export interface ExplainPromo {
  id: string;
  title: string;
  titlePt: string;
  summary: string;
  summaryPt: string;
  video: string;
  thumb: string;
  aspect: "16:9" | "9:16";
}

export const EXPLAIN_COURSES: ExplainCourse[] = [
  {
    id: "calculus-1",
    title: "Calculus 1",
    titlePt: "Cálculo 1",
    subtitle: "Complete 7-episode visual university & AP Calculus 1 course — intuition, proofs, worked problems & exam-trap inoculations.",
    subtitlePt: "Curso completo visual de Cálculo 1 em 7 episódios — intuição geométrica, demonstrações, exercícios resolvidos e armadilhas de prova.",
    accent: "#7DB0B3",
    appCourse: "calculus-1",
    guide: "guides/calculus-1-course-guide.pdf",
    cover: "thumbs/playlist-calculus-1.webp",
    episodes: [
      {
        id: "calc1-ep01",
        epNum: 1,
        title: "Why Calculus Works: Slicing Circles & Speedometers",
        unitTitle: "Paradoxes, Covariation & Geometric Slicing",
        summary: "How unrolling concentric rings turns a circle into a triangle, and how collapsing secants solve the frozen speedometer paradox.",
        ready: true,
        video: "videos/calc1-ep01.mp4",
        thumb: "thumbs/calc1-ep01.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep02",
        epNum: 2,
        title: "Limits, 0/0 Traps, Squeeze Theorem & Continuity",
        unitTitle: "Limits, ε–δ Tolerance & Continuity",
        summary: "Conjugate rationalization, the negative-infinity square-root sign trap, Squeeze Theorem jaws, and the wobbly-table IVT proof.",
        ready: true,
        video: "videos/calc1-ep02.mp4",
        thumb: "thumbs/calc1-ep02.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep03",
        epNum: 3,
        title: "Derivatives Explained: First Principles & Smoothness",
        unitTitle: "The Derivative & Geometric Meaning",
        summary: "Why tangent lines are local linear mirrors, where sharp corners break differentiability, and peeling volume off an expanding cube.",
        ready: true,
        video: "videos/calc1-ep03.mp4",
        thumb: "thumbs/calc1-ep03.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep04",
        epNum: 4,
        title: "Product, Quotient, Chain Rule & Related Rates",
        unitTitle: "Differentiation Machinery & Dynamic Modeling",
        summary: "Chain-rule gear ratios, implicit contours, logarithmic differentiation of x^x, and why you differentiate the movie, not the snapshot.",
        ready: true,
        video: "videos/calc1-ep04.mp4",
        thumb: "thumbs/calc1-ep04.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep05",
        epNum: 5,
        title: "Mean Value Theorem, L'Hôpital & Optimization",
        unitTitle: "Global Shape, Mean Value & Optimization",
        summary: "The three-bin extrema audit, f / f' / f'' sign-change flight deck, L'Hôpital gatekeepers, and Snell's Law optimization.",
        ready: true,
        video: "videos/calc1-ep05.mp4",
        thumb: "thumbs/calc1-ep05.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep06",
        epNum: 6,
        title: "Integrals & Fundamental Theorem of Calculus",
        unitTitle: "Accumulation & The Fundamental Theorem",
        summary: "Riemann sums, signed vs. unsigned area, Leibniz moving bounds, and the FTC pole trap that breaks naive antiderivatives.",
        ready: true,
        video: "videos/calc1-ep06.mp4",
        thumb: "thumbs/calc1-ep06.webp",
        aspect: "16:9",
      },
      {
        id: "calc1-ep07",
        epNum: 7,
        title: "u-Substitution, Integration by Parts & 3D Volumes",
        unitTitle: "Core Integration Techniques & 3D Applications",
        summary: "Bound-warping u-substitution, integration by parts, strategic dx vs. dy slicing, washers vs. cylindrical shells, and lifting work.",
        ready: true,
        video: "videos/calc1-ep07.mp4",
        thumb: "thumbs/calc1-ep07.webp",
        aspect: "16:9",
      },
    ],
  },
  {
    id: "algorithms",
    title: "Algorithms & Data Structures",
    titlePt: "Algoritmos e Estruturas de Dados",
    subtitle: "Full 6-episode CS2 semester — amortized arrays, sorting lower bounds, Red-Black trees, graphs, strings, DP & NP-completeness.",
    subtitlePt: "Semestre completo em 6 episódios — arrays amortizados, ordenação, árvores rubro-negras, grafos, strings, DP e NP-completude.",
    accent: "#FAB387",
    appCourse: "algorithms",
    guide: "guides/algorithms-course-guide.pdf",
    cover: "thumbs/playlist-algorithms.webp",
    episodes: [
      {
        id: "algo-ep01",
        epNum: 1,
        title: "Big-O, Amortized Arrays, Master Theorem & Union-Find",
        unitTitle: "Data Abstraction, Asymptotics & Union-Find",
        summary: "Banker's coin-pot doubling, why shrinking at 50% causes quadratic thrashing, Master Theorem tug-of-war, and path compression.",
        ready: true,
        video: "videos/algo-ep01.mp4",
        thumb: "thumbs/algo-ep01.webp",
        aspect: "16:9",
      },
      {
        id: "algo-ep02",
        epNum: 2,
        title: "Sorting Algorithms, Quicksort & Binary Heaps",
        unitTitle: "Sorting & Priority Queues",
        summary: "The Ω(N log N) decision-tree speed limit, 3-way Quicksort on duplicate keys, and Floyd's O(N) bottom-up heapify.",
        ready: true,
        video: "videos/algo-ep02.mp4",
        thumb: "thumbs/algo-ep02.webp",
        aspect: "16:9",
      },
      {
        id: "algo-ep03",
        epNum: 3,
        title: "BSTs, Red-Black Trees, B-Trees & Hash Tables",
        unitTitle: "Symbol Tables, Balanced Trees & Hashing",
        summary: "Viewing Left-Leaning Red-Black trees as 2-3 trees, B+ tree disk pages, and why null-deletion breaks linear probing.",
        ready: true,
        video: "videos/algo-ep03.mp4",
        thumb: "thumbs/algo-ep03.webp",
        aspect: "16:9",
      },
      {
        id: "algo-ep04",
        epNum: 4,
        title: "Graphs, BFS/DFS, MST, Dijkstra & Bellman-Ford",
        unitTitle: "Graph Search, Spanning Trees & Shortest Paths",
        summary: "3-color DFS cycles, topological sort, Cut Property for Kruskal & Prim MST, and why negative edges break Dijkstra.",
        ready: true,
        video: "videos/algo-ep04.mp4",
        thumb: "thumbs/algo-ep04.webp",
        aspect: "16:9",
      },
      {
        id: "algo-ep05",
        epNum: 5,
        title: "Radix Sort, Tries, KMP Search & Huffman Coding",
        unitTitle: "Strings, Tries, Pattern Matching & Compression",
        summary: "Linear-time LSD/MSD radix sorting, zero-backup KMP prefix tables, Rabin-Karp rolling hashes, and optimal Huffman trees.",
        ready: false,
        thumb: "thumbs/algo-ep05.webp",
        aspect: "16:9",
      },
      {
        id: "algo-ep06",
        epNum: 6,
        title: "Dynamic Programming, Max-Flow & NP-Completeness",
        unitTitle: "Dynamic Programming, Network Flow & Intractability",
        summary: "DP as shortest paths on DAGs, residual networks & Max-Flow Min-Cut, and polynomial reduction direction for NP-completeness.",
        ready: false,
        thumb: "thumbs/algo-ep06.webp",
        aspect: "16:9",
      },
    ],
  },
  {
    id: "chemistry",
    title: "General & AP Chemistry",
    titlePt: "Química Geral",
    subtitle: "8-episode first-principles molecular series — atoms, photons, quantum orbitals, 3D VSEPR geometry, thermodynamics & equilibrium.",
    subtitlePt: "Série visual em 8 episódios — átomos, fótons, orbitais quânticos, geometria 3D VSEPR, termodinâmica e equilíbrio químico.",
    accent: "#6BB9A1",
    appCourse: "high-school-chemistry",
    guide: "guides/chemistry-course-guide.pdf",
    cover: "thumbs/playlist-chemistry.webp",
    episodes: [
      {
        id: "chem-ep01",
        epNum: 1,
        title: "Atoms, Isotopes, Mass Spec & Photons Explained",
        unitTitle: "Matter, Measurement & Atomic Architecture",
        summary: "Magnetic isotope mass spectra, cubed dimensional analysis traps, Bohr's quantized staircase, and why one violet photon beats ten red beams.",
        ready: true,
        video: "videos/chem-ep01.mp4",
        thumb: "thumbs/chem-ep01.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep02",
        epNum: 2,
        title: "Quantum Orbitals, Electron Config & Periodic Trends",
        unitTitle: "Quantum Orbitals & the Periodic Landscape",
        summary: "3D standing-wave s/p/d orbitals, decoding PES peaks, transition-metal 4s-first ionization, and Coulombic radius trends.",
        ready: false,
        thumb: "thumbs/chem-ep02.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep03",
        epNum: 3,
        title: "Bonding, Lewis Structures, VSEPR Shapes & IMFs",
        unitTitle: "Chemical Bonding, Molecular Shape & Intermolecular Forces",
        summary: "Formal charge selection, equatorial-first lone pairs in 5-domain SF4, polarity, and intermolecular forces vs. covalent bonds.",
        ready: false,
        thumb: "thumbs/chem-ep03.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep04",
        epNum: 4,
        title: "Moles, Stoichiometry, Limiting Reactants & Net Ionic",
        unitTitle: "Chemical Reactions, Moles & Stoichiometry",
        summary: "Empirical formulas, BCA limiting-reactant tables, molarity dilutions, and net ionic precipitation equations.",
        ready: false,
        thumb: "thumbs/chem-ep04.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep05",
        epNum: 5,
        title: "Ideal Gas Law, Kinetic Theory & Real Gases",
        unitTitle: "Gases & Kinetic Molecular Theory",
        summary: "PV = nRT, Maxwell-Boltzmann speeds, Graham's effusion, and van der Waals corrections for real gas molecules.",
        ready: false,
        thumb: "thumbs/chem-ep05.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep06",
        epNum: 6,
        title: "Enthalpy, Hess's Law, Entropy & Gibbs Energy",
        unitTitle: "Thermochemistry, Entropy & Gibbs Free Energy",
        summary: "Calorimetry, Hess's Law path independence, Boltzmann microstate entropy, and spontaneous reaction sign flips.",
        ready: false,
        thumb: "thumbs/chem-ep06.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep07",
        epNum: 7,
        title: "Kinetics, Rate Laws, Arrhenius & Equilibrium ICE",
        unitTitle: "Chemical Kinetics & Dynamic Equilibrium",
        summary: "Integrated rate laws, Arrhenius activation barriers, elementary mechanisms, ICE tables, and Le Chatelier shifts.",
        ready: false,
        thumb: "thumbs/chem-ep07.webp",
        aspect: "16:9",
      },
      {
        id: "chem-ep08",
        epNum: 8,
        title: "Acids, Bases, Buffers, Titrations & Electrochemistry",
        unitTitle: "Acids, Bases, Buffers, Titrations & Electrochemistry",
        summary: "Weak-acid equilibria, Henderson-Hasselbalch buffers, 4-zone titration curves, galvanic cells, and Nernst potentials.",
        ready: false,
        thumb: "thumbs/chem-ep08.webp",
        aspect: "16:9",
      },
    ],
  },
];

export const EXPLAIN_SHORTS: ExplainShort[] = [
  {
    id: "ep09-birthday-paradox",
    epNum: 9,
    season: 2,
    title: "The Birthday Paradox",
    titlePt: "O Paradoxo do Aniversário",
    summary: "Why 23 people in a room already pass a 50% chance of sharing a birthday — counting pairs instead of people.",
    summaryPt: "Por que 23 pessoas numa sala já passam de 50% de chance de fazer aniversário no mesmo dia.",
    video: "videos/ep09-birthday-paradox.mp4",
    thumb: "thumbs/ep09-birthday-paradox.webp",
    aspect: "9:16",
  },
  {
    id: "ep10-coastline-paradox",
    epNum: 10,
    season: 2,
    title: "The Coastline Paradox",
    titlePt: "O Paradoxo da Linha Costeira",
    summary: "Shrink your ruler and a coastline grows without bound — why fractals break ordinary length.",
    summaryPt: "Diminua a régua e o litoral cresce sem limite — por que fractais quebram o conceito comum de comprimento.",
    video: "videos/ep10-coastline-paradox.mp4",
    thumb: "thumbs/ep10-coastline-paradox.webp",
    aspect: "9:16",
  },
  {
    id: "ep11-monty-hall-100-doors",
    epNum: 11,
    season: 2,
    title: "Monty Hall (100 Doors)",
    titlePt: "Monty Hall (100 Portas)",
    summary: "Scale the classic 3-door puzzle to 100 doors and switching jumps from confusing to crystal clear.",
    summaryPt: "Amplie o puzzle das 3 portas para 100 portas e trocar deixa de ser confuso na hora.",
    video: "videos/ep11-monty-hall-100-doors.mp4",
    thumb: "thumbs/ep11-monty-hall-100-doors.webp",
    aspect: "9:16",
  },
  {
    id: "ep12-benfords-law-fraud",
    epNum: 12,
    season: 2,
    title: "Benford's Law & Fraud",
    titlePt: "Lei de Benford e Fraude",
    summary: "Why real-world numbers start with 1 over 30% of the time — and how forensic accountants catch fake data.",
    summaryPt: "Por que números reais começam com 1 mais de 30% das vezes — e como isso denuncia dados forjados.",
    video: "videos/ep12-benfords-law-fraud.mp4",
    thumb: "thumbs/ep12-benfords-law-fraud.webp",
    aspect: "9:16",
  },
  {
    id: "ep13-braess-paradox-traffic",
    epNum: 13,
    season: 2,
    title: "Braess's Paradox",
    titlePt: "O Paradoxo de Braess",
    summary: "How adding a brand-new highway shortcut can make everyone's commute slower.",
    summaryPt: "Como construir uma nova rodovia de atalho pode deixar o trânsito mais lento para todo mundo.",
    video: "videos/ep13-braess-paradox-traffic.mp4",
    thumb: "thumbs/ep13-braess-paradox-traffic.webp",
    aspect: "9:16",
  },
  {
    id: "ep14-friendship-paradox",
    epNum: 14,
    season: 2,
    title: "The Friendship Paradox",
    titlePt: "O Paradoxo da Amizade",
    summary: "Why your friends have more friends than you do — and how networks bias who you sample.",
    summaryPt: "Por que seus amigos têm mais amigos que você — e como redes distorcem quem você observa.",
    video: "videos/ep14-friendship-paradox.mp4",
    thumb: "thumbs/ep14-friendship-paradox.webp",
    aspect: "9:16",
  },
  {
    id: "ep15-polya-random-walk",
    epNum: 15,
    season: 2,
    title: "Pólya's Random Walk",
    titlePt: "Passeio Aleatório de Pólya",
    summary: "A drunk cat in 2D always finds its way home; a drunk bird in 3D can get lost forever.",
    summaryPt: "Um gato perdido em 2D sempre volta para casa; um pássaro em 3D pode se perder para sempre.",
    video: "videos/ep15-polya-random-walk.mp4",
    thumb: "thumbs/ep15-polya-random-walk.webp",
    aspect: "9:16",
  },
  {
    id: "ep16-simpsons-paradox",
    epNum: 16,
    season: 2,
    title: "Simpson's Paradox",
    titlePt: "O Paradoxo de Simpson",
    summary: "How Treatment A can beat Treatment B in every single group yet lose overall.",
    summaryPt: "Como um tratamento pode vencer em todos os grupos isolados e perder no resultado agregado.",
    video: "videos/ep16-simpsons-paradox.mp4",
    thumb: "thumbs/ep16-simpsons-paradox.webp",
    aspect: "9:16",
  },
  {
    id: "ep06-eratosthenes-cat",
    epNum: 6,
    season: 1,
    title: "How Eratosthenes Measured Earth",
    titlePt: "Como Eratóstenes Mediu a Terra",
    summary: "Two sticks, one noon shadow, and a clever Greek cat measure the circumference of our planet.",
    summaryPt: "Duas varetas, uma sombra ao meio-dia e um gato grego medindo a circunferência da Terra.",
    video: "videos/ep06-eratosthenes-cat.mp4",
    thumb: "thumbs/ep06-eratosthenes-cat.webp",
    aspect: "9:16",
  },
  {
    id: "ep07-no-yellow-pixels",
    epNum: 7,
    season: 1,
    title: "There Are No Yellow Pixels",
    titlePt: "Não Existem Pixels Amarelos",
    summary: "Your screen has zero yellow LEDs — here is how red and green trick your retinas into seeing yellow.",
    summaryPt: "Sua tela não tem nenhum LED amarelo — veja como vermelho e verde enganam seus olhos.",
    video: "videos/ep07-no-yellow-pixels.mp4",
    thumb: "thumbs/ep07-no-yellow-pixels.webp",
    aspect: "9:16",
  },
  {
    id: "ep08-recorded-voice",
    epNum: 8,
    season: 1,
    title: "Why Your Recorded Voice Sounds Weird",
    titlePt: "Por Que Sua Voz Gravada Parece Estranha",
    summary: "Bone conduction adds warm bass inside your skull that microphones never hear.",
    summaryPt: "A condução óssea adiciona graves dentro do crânio que o microfone nunca capta.",
    video: "videos/ep08-recorded-voice.mp4",
    thumb: "thumbs/ep08-recorded-voice.webp",
    aspect: "9:16",
  },
];

export const EXPLAIN_PROMOS: ExplainPromo[] = [
  {
    id: "gen3-promo-v4",
    title: "Etude — Product Film (98s)",
    titlePt: "Etude — Filme de Produto (98s)",
    summary: "Interactive flashcards, living notes, 3D courses, and local-first AI tutors in one workspace.",
    summaryPt: "Flashcards interativos, notas vivas, cursos 3D e tutores de IA locais num só lugar.",
    video: "videos/gen3-promo-v4.mp4",
    thumb: "thumbs/gen3-promo-v4.webp",
    aspect: "16:9",
  },
  {
    id: "gen3-promo-short",
    title: "Etude — Vertical Teaser (56s)",
    titlePt: "Etude — Teaser Vertical (56s)",
    summary: "Fast mobile-first tour of Etude's study cards, games, and interactive notebooks.",
    summaryPt: "Tour rápido vertical pelos flashcards, jogos e cadernos interativos do Etude.",
    video: "videos/gen3-promo-short.mp4",
    thumb: "thumbs/gen3-promo-short.webp",
    aspect: "9:16",
  },
];

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const PLAY_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.8-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z"/></svg>`;
const DL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;

export function explainPage(lang: string, siteOrigin: string) {
  const pt = lang === "pt-BR";
  const title = pt ? "Explain — Aulas visuais e Shorts" : "Explain — Visual Lectures & Shorts";
  const description = pt
    ? "Assista às aulas completas da Etude Open University (Cálculo 1, Algoritmos e Química), aos Shorts de paradoxos e aos filmes do Etude — grátis para ver no celular ou baixar."
    : "Watch full Etude Open University STEM lectures (Calculus 1, Algorithms, Chemistry), 60fps paradox Shorts, and Etude films — free to stream or download anywhere.";

  const readyLectures = EXPLAIN_COURSES.reduce((n, c) => n + c.episodes.filter((e) => e.ready).length, 0);
  const totalReady = readyLectures + EXPLAIN_SHORTS.length + EXPLAIN_PROMOS.length;

  const mediaUrl = (rel: string) => `${EXPLAIN_MEDIA_ORIGIN}/${rel}`;

  const renderCourseSection = (c: ExplainCourse) => {
    const readyCount = c.episodes.filter((e) => e.ready).length;
    const totalCount = c.episodes.length;
    const cTitle = pt ? c.titlePt : c.title;
    const cSub = pt ? c.subtitlePt : c.subtitle;
    const badge = readyCount === totalCount
      ? (pt ? `${totalCount}/${totalCount} completo` : `${totalCount}/${totalCount} complete`)
      : (pt ? `${readyCount} de ${totalCount} no ar` : `${readyCount} of ${totalCount} live`);

    const cards = c.episodes.map((ep) => {
      const thumb = ep.thumb ? mediaUrl(ep.thumb) : "";
      const video = ep.video ? mediaUrl(ep.video) : "";
      const epTag = `EP ${String(ep.epNum).padStart(2, "0")}`;
      if (!ep.ready) {
        return `<article class="ex-card ex-card-pending" data-video-id="${esc(ep.id)}" data-course="${esc(c.id)}">
          <div class="ex-thumb ex-thumb-169">
            ${thumb ? `<img src="${esc(thumb)}" alt="${esc(ep.title)}" width="960" height="540" decoding="async">` : ""}
            <span class="ex-badge ex-badge-pending">${pt ? "Renderizando" : "Rendering"}</span>
          </div>
          <div class="ex-meta">
            <div class="ex-meta-row"><span class="ex-ep-num">${epTag}</span></div>
            <h3>${esc(ep.title)}</h3>
            <p>${esc(ep.summary)}</p>
          </div>
        </article>`;
      }
      return `<article class="ex-card" data-video-id="${esc(ep.id)}" data-course="${esc(c.id)}" data-kind="lecture" data-aspect="16:9" data-src="${esc(video)}" data-poster="${esc(thumb)}" data-title="${esc(ep.title)}" data-subtitle="${esc(cTitle + " · " + epTag)}" data-summary="${esc(ep.summary)}" data-app-course="${esc(c.appCourse)}">
        <button type="button" class="ex-thumb ex-thumb-169 ex-play-trigger" aria-label="${esc((pt ? "Assistir " : "Watch ") + ep.title)}">
          ${thumb ? `<img src="${esc(thumb)}" alt="${esc(ep.title)}" width="960" height="540" decoding="async">` : ""}
          <span class="ex-play-pill">${PLAY_SVG}</span>
          <span class="ex-dur" data-dur-for="${esc(ep.id)}"></span>
        </button>
        <div class="ex-meta">
          <div class="ex-meta-row">
            <span class="ex-ep-num">${epTag}</span>
            <a class="ex-dl-link" href="${esc(video)}" download="${esc(ep.id)}.mp4" title="${pt ? "Baixar MP4" : "Download MP4"}">${DL_SVG}<span>MP4</span></a>
          </div>
          <h3><button type="button" class="ex-title-btn ex-play-trigger">${esc(ep.title)}</button></h3>
          <p>${esc(ep.summary)}</p>
        </div>
      </article>`;
    }).join("\n");

    return `<section class="ex-course" data-course-block="${esc(c.id)}" data-section="courses">
      <div class="ex-course-head">
        <div class="ex-course-title-wrap">
          <div class="ex-course-eyebrow">
            <span class="ex-dot" style="background:${esc(c.accent)}" aria-hidden="true"></span>
            <span class="ex-course-status" data-course-status="${esc(c.id)}">${esc(badge)}</span>
          </div>
          <h2>${esc(cTitle)}</h2>
          <p class="ex-course-sub">${esc(cSub)}</p>
        </div>
        <div class="ex-course-actions">
          ${c.guide ? `<a class="btn btn-ghost btn-sm" href="${esc(mediaUrl(c.guide))}" target="_blank" rel="noopener">${DL_SVG}<span>${pt ? "Guia PDF" : "Course Guide PDF"}</span></a>` : ""}
          <a class="btn btn-ghost btn-sm" href="app/">${pt ? "Praticar no Etude" : "Practice in Etude"} →</a>
        </div>
      </div>
      <div class="ex-grid ex-grid-169" data-course-grid="${esc(c.id)}">
        ${cards}
      </div>
    </section>`;
  };

  const renderShorts = () => {
    const cards = EXPLAIN_SHORTS.map((s) => {
      const sTitle = pt ? s.titlePt : s.title;
      const sSum = pt ? s.summaryPt : s.summary;
      const video = mediaUrl(s.video);
      const thumb = mediaUrl(s.thumb);
      const epTag = `EP ${String(s.epNum).padStart(2, "0")}`;
      const seasonTag = s.season === 2 ? (pt ? "T2 · Novo" : "S2 · New") : (pt ? "T1" : "S1");
      return `<article class="ex-card ex-short-card" data-video-id="${esc(s.id)}" data-kind="short" data-aspect="9:16" data-src="${esc(video)}" data-poster="${esc(thumb)}" data-title="${esc(sTitle)}" data-subtitle="${esc("Shorts · " + epTag)}" data-summary="${esc(sSum)}">
        <button type="button" class="ex-thumb ex-thumb-916 ex-play-trigger" aria-label="${esc((pt ? "Assistir " : "Watch ") + sTitle)}">
          <img src="${esc(thumb)}" alt="${esc(sTitle)}" width="540" height="960" decoding="async">
          <span class="ex-badge ex-badge-season">${esc(seasonTag)}</span>
          <span class="ex-play-pill">${PLAY_SVG}</span>
          <span class="ex-dur" data-dur-for="${esc(s.id)}"></span>
        </button>
        <div class="ex-meta">
          <div class="ex-meta-row">
            <span class="ex-ep-num">${epTag}</span>
            <a class="ex-dl-link" href="${esc(video)}" download="${esc(s.id)}.mp4" title="${pt ? "Baixar MP4" : "Download MP4"}">${DL_SVG}<span>MP4</span></a>
          </div>
          <h3><button type="button" class="ex-title-btn ex-play-trigger">${esc(sTitle)}</button></h3>
          <p>${esc(sSum)}</p>
        </div>
      </article>`;
    }).join("\n");

    return `<section class="ex-band" id="shorts" data-section="shorts">
      <div class="ex-course-head">
        <div class="ex-course-title-wrap">
          <div class="ex-course-eyebrow">
            <span class="ex-dot" style="background:var(--brand)" aria-hidden="true"></span>
            <span>${pt ? `${EXPLAIN_SHORTS.length} Shorts em 60fps · 9:16` : `${EXPLAIN_SHORTS.length} 60fps Shorts · 9:16`}</span>
          </div>
          <h2>${pt ? "Shorts — Paradoxos em 60 segundos" : "Shorts — 60-Second Paradoxes"}</h2>
          <p class="ex-course-sub">${pt ? "Explicações visuais rápidas em 9:16 pensadas para assistir direto no celular." : "Fast 9:16 visual paradox explainers built to watch natively on your phone."}</p>
        </div>
      </div>
      <div class="ex-grid ex-grid-916">
        ${cards}
      </div>
    </section>`;
  };

  const renderPromos = () => {
    const cards = EXPLAIN_PROMOS.map((p) => {
      const pTitle = pt ? p.titlePt : p.title;
      const pSum = pt ? p.summaryPt : p.summary;
      const video = mediaUrl(p.video);
      const thumb = mediaUrl(p.thumb);
      const isVert = p.aspect === "9:16";
      return `<article class="ex-card" data-video-id="${esc(p.id)}" data-kind="promo" data-aspect="${p.aspect}" data-src="${esc(video)}" data-poster="${esc(thumb)}" data-title="${esc(pTitle)}" data-subtitle="${pt ? "Filme do Etude" : "Etude Film"}" data-summary="${esc(pSum)}">
        <button type="button" class="ex-thumb ${isVert ? "ex-thumb-promo-vert" : "ex-thumb-169"} ex-play-trigger" aria-label="${esc((pt ? "Assistir " : "Watch ") + pTitle)}">
          <img src="${esc(thumb)}" alt="${esc(pTitle)}" width="${isVert ? "540" : "960"}" height="${isVert ? "960" : "540"}" decoding="async">
          <span class="ex-play-pill">${PLAY_SVG}</span>
          <span class="ex-dur" data-dur-for="${esc(p.id)}"></span>
        </button>
        <div class="ex-meta">
          <div class="ex-meta-row">
            <span class="ex-ep-num">${p.aspect}</span>
            <a class="ex-dl-link" href="${esc(video)}" download="${esc(p.id)}.mp4" title="${pt ? "Baixar MP4" : "Download MP4"}">${DL_SVG}<span>MP4</span></a>
          </div>
          <h3><button type="button" class="ex-title-btn ex-play-trigger">${esc(pTitle)}</button></h3>
          <p>${esc(pSum)}</p>
        </div>
      </article>`;
    }).join("\n");

    return `<section class="ex-band" id="promos" data-section="promos">
      <div class="ex-course-head">
        <div class="ex-course-title-wrap">
          <div class="ex-course-eyebrow">
            <span class="ex-dot" style="background:var(--foreground)" aria-hidden="true"></span>
            <span>${pt ? "Filmes de produto" : "Product Films"}</span>
          </div>
          <h2>${pt ? "Conheça o Etude" : "Meet Etude"}</h2>
          <p class="ex-course-sub">${pt ? "Tour completo de 98 segundos e versão vertical rápida." : "Full 98-second product film and fast mobile vertical cut."}</p>
        </div>
      </div>
      <div class="ex-grid ex-grid-promos">
        ${cards}
      </div>
    </section>`;
  };

  const body = `<link rel="stylesheet" href="assets/explain.css">
<div class="ex-root" data-explain-root data-media-origin="${EXPLAIN_MEDIA_ORIGIN}">
  <section class="pg-hero ex-hero">
    <div class="wrap">
      <p class="eyebrow">Etude Explain</p>
      <h1>${pt ? "Aulas visuais e <em>paradoxos curtos.</em>" : "Visual lectures &amp; <em>short paradoxes.</em>"}</h1>
      <p class="lede">${pt
        ? "Todos os vídeos produzidos pelo estúdio do Etude num só lugar — para assistir direto no celular ou baixar em MP4 para ver offline."
        : "Every video from the Etude studio in one place — stream smoothly on your phone or download MP4s for offline viewing."}</p>
      <div class="ex-tabs" role="tablist" aria-label="${pt ? "Filtrar vídeos" : "Filter videos"}">
        <button type="button" class="ex-tab is-active" role="tab" aria-selected="true" data-filter="all">${pt ? "Tudo" : "All"} <span class="ex-tab-count" data-count="all">${totalReady}</span></button>
        <button type="button" class="ex-tab" role="tab" aria-selected="false" data-filter="shorts">Shorts <span class="ex-tab-count" data-count="shorts">${EXPLAIN_SHORTS.length}</span></button>
        <button type="button" class="ex-tab" role="tab" aria-selected="false" data-filter="courses">Open University <span class="ex-tab-count" data-count="courses">${readyLectures}</span></button>
        <button type="button" class="ex-tab" role="tab" aria-selected="false" data-filter="promos">${pt ? "Filmes" : "Films"} <span class="ex-tab-count" data-count="promos">${EXPLAIN_PROMOS.length}</span></button>
      </div>
    </div>
  </section>

  <div class="wrap ex-catalog">
    ${renderShorts()}
    <div class="ex-courses-wrap" id="open-university" data-section="courses">
      ${EXPLAIN_COURSES.map(renderCourseSection).join("\n")}
    </div>
    ${renderPromos()}
  </div>

  <div class="ex-modal" id="ex-modal" hidden role="dialog" aria-modal="true" aria-labelledby="ex-modal-title">
    <div class="ex-modal-backdrop" data-ex-close></div>
    <div class="ex-modal-sheet">
      <div class="ex-modal-top">
        <div class="ex-modal-head">
          <span class="ex-modal-sub" id="ex-modal-sub"></span>
          <h2 class="ex-modal-title" id="ex-modal-title"></h2>
        </div>
        <button type="button" class="ex-modal-close" data-ex-close aria-label="${pt ? "Fechar vídeo" : "Close video"}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="ex-stage" id="ex-stage">
        <video id="ex-player" controls playsinline preload="auto"></video>
      </div>
      <div class="ex-modal-foot">
        <p class="ex-modal-desc" id="ex-modal-desc"></p>
        <div class="ex-modal-actions">
          <div class="ex-modal-nav">
            <button type="button" class="btn btn-ghost btn-sm" id="ex-prev">← ${pt ? "Anterior" : "Prev"}</button>
            <button type="button" class="btn btn-ghost btn-sm" id="ex-next">${pt ? "Próximo" : "Next"} →</button>
          </div>
          <div class="ex-modal-links">
            <a class="btn btn-ghost btn-sm" id="ex-download" href="#" download>${DL_SVG}<span>${pt ? "Baixar MP4" : "Download MP4"}</span></a>
            <a class="btn btn-primary btn-sm" id="ex-practice" href="app/" hidden>${pt ? "Abrir curso no Etude" : "Open course in Etude"}</a>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
<script type="module" src="assets/explain.js"></script>`;

  const markdown = [
    `# ${title}`,
    "",
    description,
    "",
    `Watch online: ${siteOrigin}${pt ? "/pt-BR/explain" : "/explain"}`,
    "",
    "## Shorts (9:16)",
    ...EXPLAIN_SHORTS.map((s) => `- **EP ${String(s.epNum).padStart(2, "0")} — ${pt ? s.titlePt : s.title}**: ${pt ? s.summaryPt : s.summary} ([MP4](${mediaUrl(s.video)}))`),
    "",
    "## Etude Open University",
    ...EXPLAIN_COURSES.flatMap((c) => [
      `### ${pt ? c.titlePt : c.title}`,
      pt ? c.subtitlePt : c.subtitle,
      ...c.episodes.map((ep) => `- **EP ${String(ep.epNum).padStart(2, "0")} — ${ep.title}**${ep.ready && ep.video ? ` ([MP4](${mediaUrl(ep.video)}))` : " *(rendering)*"}: ${ep.summary}`),
      "",
    ]),
    "## Films & Promos",
    ...EXPLAIN_PROMOS.map((p) => `- **${pt ? p.titlePt : p.title}**: ${pt ? p.summaryPt : p.summary} ([MP4](${mediaUrl(p.video)}))`),
    "",
  ].join("\n");

  return { title, description, body, markdown };
}
