// Official current screenshots catalog for Etude.
// Single source of truth used by:
//   - /gallery and /pt-BR/gallery (+ Markdown mirrors)
//   - /screenshots.json (machine-readable AI & press manifest)
//   - Schema.org SoftwareApplication.screenshot & ImageGallery JSON-LD (site/seo.ts)
//   - Google/Bing Image Sitemap entries in /sitemap.xml (site/seo.ts)

export interface ScreenshotItem {
  id: string;
  file: string;
  category: "workspace" | "minigames" | "cards" | "website";
  featured?: boolean;
  width: number;
  height: number;
  title: { en: string; "pt-BR": string };
  alt: { en: string; "pt-BR": string };
  caption: { en: string; "pt-BR": string };
}

export const SCREENSHOTS: readonly ScreenshotItem[] = [
  {
    id: "home-morning-desk-dark",
    file: "assets/screenshots/etude-home-morning-desk-dark.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Morning Desk Home (Midnight dark theme)", "pt-BR": "Início Morning Desk (tema escuro Midnight)" },
    alt: {
      en: "Etude Morning Desk home screen in dark Midnight theme showing four fanned engraved deck cards, daily concentric activity rings, due card count, MiniMonth calendar, Today agenda, and pinned Notebook pages",
      "pt-BR": "Tela inicial Morning Desk do Etude no tema escuro Midnight com quatro cartas gravadas em leque, anéis diários de atividade, contagem de revisões, calendário mensal, agenda do dia e notas fixadas",
    },
    caption: {
      en: "Calm daily start screen with fanned engraved deck covers, concentric progress rings, today's schedule, and pinned notes.",
      "pt-BR": "Tela inicial calma com capas gravadas em leque, anéis concêntricos de progresso, agenda do dia e notas fixadas.",
    },
  },
  {
    id: "home-morning-desk-light",
    file: "assets/screenshots/etude-home-morning-desk-light.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Morning Desk Home (Warm Paper light theme)", "pt-BR": "Início Morning Desk (tema claro Paper)" },
    alt: {
      en: "Etude Morning Desk home screen in warm Paper light theme showing engraved flashcards fan, daily due count, MiniMonth calendar, and pinned Notebook cards",
      "pt-BR": "Tela inicial Morning Desk do Etude no tema claro Paper com leque de capas gravadas, revisões do dia, calendário mensal e cartões do Notebook",
    },
    caption: {
      en: "One of 9 built-in themes: warm Paper light mode with the exact same zero-clutter layout and engraved deck art.",
      "pt-BR": "Um dos 9 temas nativos: modo claro Paper com o mesmo visual limpo e capas gravadas.",
    },
  },
  {
    id: "decks-library-rings",
    file: "assets/screenshots/etude-decks-library-rings.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Decks Library & Today's Session", "pt-BR": "Biblioteca de Baralhos e Sessão de Hoje" },
    alt: {
      en: "Etude Decks Library showing Today's Session card with fanned engraved deck covers, new, learning, and due counts, progress bar, nested subdecks, and interactive tour decks",
      "pt-BR": "Biblioteca de Baralhos do Etude mostrando o card da sessão de hoje com capas gravadas em leque, contagens de novos, aprendendo e revisões, barra de progresso, sub-baralhos e baralhos de demonstração",
    },
    caption: {
      en: "Clean deck library with Today's Session summary, fanned deck covers, progress bar, nested subdecks, and one-click tour decks.",
      "pt-BR": "Biblioteca de baralhos limpa com resumo da sessão de hoje, capas em leque, barra de progresso, sub-baralhos e baralhos de demonstração.",
    },
  },
  {
    id: "notebook-math-notes",
    file: "assets/screenshots/etude-notebook-math-notes.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Local-First Notebook with KaTeX Math & Blocks", "pt-BR": "Notebook Local-First com Matemática KaTeX e Blocos" },
    alt: {
      en: "Etude local-first Notebook editor showing a Physics note on energy and pendulums with rendered KaTeX equations, callout block, and practice checklist",
      "pt-BR": "Editor Notebook local-first do Etude com nota de Física sobre energia e pêndulos, equações KaTeX renderizadas, bloco callout e lista de prática",
    },
    caption: {
      en: "Notion-style block notes stored locally in SQLite or plain Markdown folders alongside canvases, Kanban boards, databases, and PDFs.",
      "pt-BR": "Notas em blocos estilo Notion salvas localmente em SQLite ou pastas Markdown puras, junto de canvas, Kanban, bancos de dados e PDFs.",
    },
  },
  {
    id: "calendar-study-schedule",
    file: "assets/screenshots/etude-calendar-study-schedule.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Local Study Calendar & Exam Overlays", "pt-BR": "Calendário Local de Estudos e Datas de Prova" },
    alt: {
      en: "Etude local SQLite Calendar week view displaying study blocks, Exams overlay, Board tasks overlay, FSRS daily due card forecasts, and .ics import/export",
      "pt-BR": "Calendário local SQLite do Etude na visão semanal com blocos de estudo, sobreposição de provas, tarefas de quadros, previsão diária do FSRS e importação/exportação .ics",
    },
    caption: {
      en: "Offline SQLite calendar that unifies recurring classes, exam deadlines, Kanban due dates, and daily FSRS review forecasts.",
      "pt-BR": "Calendário offline em SQLite que reúne aulas recorrentes, datas de prova, prazos do Kanban e previsão diária de revisões FSRS.",
    },
  },
  {
    id: "ask-ai-study-guide",
    file: "assets/screenshots/etude-ask-ai-study-guide.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Ask Etude — Built-in AI Guide & Organizer", "pt-BR": "Ask Etude — IA Guia e Organizadora no App" },
    alt: {
      en: "Ask Etude built-in AI assistant workspace featuring the metallic origami crane Oru logo, prompt bar with model and permission controls, and quick actions to make cards, quiz, or draw a diagram",
      "pt-BR": "Espaço do assistente de IA embutido Ask Etude com a logo metálica do tsuru Oru, barra de prompt com seletor de modelo e permissões, e atalhos para criar cards, revisar ou desenhar diagramas",
    },
    caption: {
      en: "Optional AI assistant right inside Etude that explains features, turns PDFs into decks or mini-games, and organizes your workspace.",
      "pt-BR": "Assistente de IA opcional dentro do Etude que explica recursos, transforma PDFs em baralhos ou mini-games e organiza seu espaço.",
    },
  },
  {
    id: "stats-fsrs-readiness",
    file: "assets/screenshots/etude-stats-fsrs-readiness.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "FSRS-6 Stats, Streaks & Review Forecast", "pt-BR": "Estatísticas FSRS-6, Sequência e Previsão" },
    alt: {
      en: "Etude Stats dashboard showing 96% recall readiness against a 90% goal, 12-day study streak, consistency heatmap, and 14-day review forecast bar chart",
      "pt-BR": "Painel de Estatísticas do Etude mostrando 96% de retenção frente à meta de 90%, sequência de 12 dias, mapa de consistência e previsão de revisões para 14 dias",
    },
    caption: {
      en: "Clear FSRS-6 recall readiness, streaks, consistency heatmap, and upcoming review load built in with zero add-ons.",
      "pt-BR": "Prontidão de memória FSRS-6, sequências, mapa de consistência e carga futura de revisões já embutidos sem add-ons.",
    },
  },
  {
    id: "kanban-exam-board",
    file: "assets/screenshots/etude-kanban-exam-board.webp",
    category: "workspace",
    width: 1600,
    height: 978,
    title: { en: "Exam Prep Kanban Board in Notebook", "pt-BR": "Quadro Kanban de Provas no Notebook" },
    alt: {
      en: "Etude Notebook Kanban board for exam preparation showing Backlog, This week, In review, and Done columns with colored labels, due dates, and checklists",
      "pt-BR": "Quadro Kanban de preparação para provas no Notebook do Etude com colunas Backlog, Esta semana, Em revisão e Concluído, etiquetas coloridas, datas de entrega e checklists",
    },
    caption: {
      en: "Native Kanban boards and databases inside Notebook, synced straight into your Agenda and Calendar.",
      "pt-BR": "Quadros Kanban e bancos de dados nativos no Notebook, integrados direto na sua Agenda e Calendário.",
    },
  },
  {
    id: "market-3d-anatomy",
    file: "assets/screenshots/etude-market-3d-anatomy.webp",
    category: "workspace",
    featured: true,
    width: 1600,
    height: 978,
    title: { en: "Etude Market & Interactive 3D Anatomy", "pt-BR": "Etude Market e Anatomia 3D Interativa" },
    alt: {
      en: "Etude Market showcase featuring the rotatable 3D Human Anatomy skull flashcard deck alongside Piano Hero, Flippy Bit, Geography, Periodic Table, Morse Code, and Chess decks",
      "pt-BR": "Vitrine do Etude Market destacando o baralho 3D rotacionável de Anatomia Humana junto com Piano Hero, Flippy Bit, Geografia, Tabela Periódica, Código Morse e Xadrez",
    },
    caption: {
      en: "Growing community library of interactive decks, courses, card types, plugins, and themes installable in one click.",
      "pt-BR": "Biblioteca crescente da comunidade com baralhos interativos, cursos, tipos de card, plugins e temas instaláveis em um clique.",
    },
  },
  {
    id: "minigame-piano-hero",
    file: "assets/screenshots/etude-minigame-piano-hero.webp",
    category: "minigames",
    featured: true,
    width: 1432,
    height: 1046,
    title: { en: "Piano Hero — Falling-Notes Interactive Flashcard", "pt-BR": "Piano Hero — Flashcard Interativo de Piano" },
    alt: {
      en: "Etude Piano Hero interactive study mini-game playing Für Elise with falling golden notes, sheet music staff indicator, glowing piano keyboard, Learn and Rhythm modes, and Web MIDI support",
      "pt-BR": "Mini-game interativo Piano Hero no Etude tocando Für Elise com notas caindo, partitura indicando a próxima nota, teclado iluminado, modos Aprender e Ritmo e suporte a Web MIDI",
    },
    caption: {
      en: "A playable piano trainer running right inside a flashcard — with Wait-for-Note Learn mode, Rhythm tempo, and Web MIDI.",
      "pt-BR": "Um treinador jogável de piano rodando dentro do flashcard — com modo Aprender que espera cada tecla, ritmo e Web MIDI.",
    },
  },
  {
    id: "minigame-algorithm-boss-arena",
    file: "assets/screenshots/etude-minigame-algorithm-boss-arena.webp",
    category: "minigames",
    featured: true,
    width: 1432,
    height: 1162,
    title: { en: "Algorithm Boss Arena — Exam Proof RPG Mini-Game", "pt-BR": "Arena de Algoritmos — RPG de Prova Passo a Passo" },
    alt: {
      en: "Etude Algorithm Boss Arena pixel-art study RPG where solving modular arithmetic steps attacks The Cycle Wraith while filling in an exam proof sheet below",
      "pt-BR": "RPG de estudo em pixel-art Arena de Algoritmos no Etude onde resolver passos de aritmética modular ataca o chefe enquanto preenche a folha de prova abaixo",
    },
    caption: {
      en: "Turn dense computer science or math PDFs into playable step-by-step boss fights that fill in your exam proof sheet.",
      "pt-BR": "Transforme PDFs densos de computação ou matemática em lutas de boss passo a passo que preenchem sua folha de prova.",
    },
  },
  {
    id: "minigame-kanji-mage",
    file: "assets/screenshots/etude-minigame-kanji-mage.webp",
    category: "minigames",
    featured: true,
    width: 1432,
    height: 1198,
    title: { en: "Kanji Mage — Stroke-Order Spellcaster Mini-Game", "pt-BR": "Kanji Mage — Jogo de Ordem de Traços de Kanji" },
    alt: {
      en: "Etude Kanji Mage first-person pixel-art shrine battle mini-game teaching Japanese kanji stroke order with a glowing interactive tracing circle",
      "pt-BR": "Mini-game Kanji Mage em primeira pessoa no Etude ensinando ordem de traços de kanji japonês com círculo luminoso interativo em uma batalha de templo",
    },
    caption: {
      en: "Practice Japanese kanji stroke order in a first-person pixel-art shrine battle built as a programmable Etude card.",
      "pt-BR": "Pratique a ordem de traços de kanjis japoneses numa batalha em primeira pessoa feita como um card programável do Etude.",
    },
  },
  {
    id: "card-ai-proof-grading",
    file: "assets/screenshots/etude-card-ai-proof-grading.webp",
    category: "cards",
    featured: true,
    width: 1600,
    height: 1067,
    title: { en: "AI-Graded Proof by Induction with Live KaTeX", "pt-BR": "Demonstração por Indução Corrigida por IA com KaTeX" },
    alt: {
      en: "Etude free-answer math flashcard showing a student's live-rendered LaTeX proof by induction, reference solution, AI verdict, and concise feedback explaining how to make it exam-perfect",
      "pt-BR": "Flashcard de resposta aberta no Etude mostrando uma demonstração por indução em LaTeX ao vivo, solução de referência, veredito da IA e feedback direto sobre o que melhorar",
    },
    caption: {
      en: "Write real math derivations or open-ended explanations and get an AI verdict plus concise feedback on what was missing.",
      "pt-BR": "Escreva demonstrações matemáticas ou explicações abertas e receba veredito da IA com feedback direto sobre o que faltou.",
    },
  },
  {
    id: "card-chess-puzzle",
    file: "assets/screenshots/etude-card-chess-puzzle.webp",
    category: "cards",
    width: 900,
    height: 873,
    title: { en: "Interactive Chess Tactics Flashcard", "pt-BR": "Flashcard Interativo de Tática de Xadrez" },
    alt: {
      en: "Etude interactive chess flashcard showing a solved smothered checkmate Nf7# on a playable chessboard with explanation and FSRS rating suggestions",
      "pt-BR": "Flashcard interativo de xadrez no Etude mostrando um mate abafado Nf7# resolvido no tabuleiro jogável com explicação e sugestão de nota FSRS",
    },
    caption: {
      en: "Drag pieces on a real chessboard — checked automatically against engine-verified mating moves.",
      "pt-BR": "Arraste peças num tabuleiro real — conferido automaticamente contra a lista de mates verificada por motor.",
    },
  },
  {
    id: "card-piano-chord",
    file: "assets/screenshots/etude-card-piano-chord.webp",
    category: "cards",
    width: 900,
    height: 1082,
    title: { en: "Interactive Piano Chord Builder Card", "pt-BR": "Card Interativo de Acordes no Piano" },
    alt: {
      en: "Etude interactive piano chord flashcard asking to build a B diminished triad on a playable keyboard with audio playback and instant pitch-class grading",
      "pt-BR": "Flashcard interativo de acordes no Etude pedindo para montar a tríade de Si diminuto num teclado tocável com áudio e correção instantânea",
    },
    caption: {
      en: "Generates a new root and chord quality every review; any voicing or inversion counts, with audio playback.",
      "pt-BR": "Gera uma nova fundamental e qualidade a cada revisão; vale qualquer inversão, com reprodução em áudio.",
    },
  },
  {
    id: "card-world-map-geography",
    file: "assets/screenshots/etude-card-world-map-geography.webp",
    category: "cards",
    width: 900,
    height: 943,
    title: { en: "Interactive World Geography Map Card", "pt-BR": "Card Interativo de Mapa-Múndi e Geografia" },
    alt: {
      en: "Etude interactive geography flashcard highlighting Brazil in green on a zoomable South America map with capital and continent details",
      "pt-BR": "Flashcard interativo de geografia no Etude destacando o Brasil em verde num mapa ampliável da América do Sul com capital e continente",
    },
    caption: {
      en: "All 197 countries on a zoomable, clickable map supporting names in multiple languages and typo tolerance.",
      "pt-BR": "Todos os 197 países num mapa clicável e ampliável com suporte a vários idiomas e tolerância a erros de digitação.",
    },
  },
  {
    id: "card-periodic-table",
    file: "assets/screenshots/etude-card-periodic-table.webp",
    category: "cards",
    width: 900,
    height: 912,
    title: { en: "Interactive Periodic Table Chemistry Card", "pt-BR": "Card Interativo da Tabela Periódica" },
    alt: {
      en: "Etude interactive periodic table flashcard highlighting Iron (Fe) with atomic number 26, transition metal classification, and electron configuration",
      "pt-BR": "Flashcard interativo da tabela periódica no Etude destacando o Ferro (Fe) com número atômico 26, família e configuração eletrônica",
    },
    caption: {
      en: "Practice all 118 elements across 8 modes: find on the table, symbol, mass, family, block, and electron configuration.",
      "pt-BR": "Pratique todos os 118 elementos em 8 modos: localizar na tabela, símbolo, massa, família, bloco e configuração eletrônica.",
    },
  },
  {
    id: "card-handwritten-kanji-ai",
    file: "assets/screenshots/etude-card-handwritten-kanji-ai.webp",
    category: "cards",
    width: 900,
    height: 1249,
    title: { en: "Handwritten Kanji Drawing Graded by Vision AI", "pt-BR": "Kanji Escrito à Mão Corrigido por IA de Visão" },
    alt: {
      en: "Etude handwriting drawing flashcard showing the hand-drawn Japanese kanji for water beside the reference character with AI vision feedback on stroke placement",
      "pt-BR": "Flashcard de desenho à mão no Etude mostrando o kanji de água escrito pelo estudante ao lado da referência com feedback de IA de visão sobre os traços",
    },
    caption: {
      en: "Draw kanji, circuits, molecules, or diagrams with mouse, pen, or finger and get stroke-level vision feedback.",
      "pt-BR": "Desenhe kanjis, circuitos, moléculas ou diagramas com mouse, caneta ou dedo e receba feedback detalhado por visão.",
    },
  },
  {
    id: "card-flippy-bit-arcade",
    file: "assets/screenshots/etude-card-flippy-bit-arcade.webp",
    category: "cards",
    width: 900,
    height: 563,
    title: { en: "Flippy Bit — Hex-to-Binary Arcade Card", "pt-BR": "Flippy Bit — Card Arcade de Hexadecimal para Binário" },
    alt: {
      en: "Etude Flippy Bit arcade flashcard game showing falling hexadecimal invaders above eight toggleable binary bit switches",
      "pt-BR": "Jogo arcade Flippy Bit no Etude mostrando invasores hexadecimais caindo sobre oito interruptores de bits binários",
    },
    caption: {
      en: "One flashcard that runs a full arcade drill: flip 8 binary bits to shoot down falling hex invaders before they land.",
      "pt-BR": "Um único flashcard que roda um treino arcade completo: vire 8 bits para derrubar invasores hexadecimais.",
    },
  },
  {
    id: "exam-scheduling-fsrs",
    file: "assets/screenshots/etude-exam-scheduling-fsrs.webp",
    category: "website",
    width: 1600,
    height: 734,
    title: { en: "FSRS-6 Exam-Date Scheduling Forecast", "pt-BR": "Agendamento FSRS-6 por Data de Prova" },
    alt: {
      en: "Etude FSRS-6 exam scheduling curve showing predicted recall rising from 91.7% in Standard mode to 99.8% in Exam mode with a final pull-in review before test day",
      "pt-BR": "Curva de agendamento para provas com FSRS-6 no Etude mostrando retenção prevista subindo de 91,7% no modo Padrão para 99,8% no Modo Prova com revisão final antes do exame",
    },
    caption: {
      en: "Built-in exam deadlines pull every review before test day so you walk into exams at peak recall.",
      "pt-BR": "Datas de prova nativas puxam cada revisão para antes do exame para você chegar no pico da memória.",
    },
  },
  {
    id: "hero-website-crane",
    file: "assets/screenshots/etude-hero-website-crane.webp",
    category: "website",
    featured: true,
    width: 1600,
    height: 956,
    title: { en: "Etude Website Hero — Don't Just Memorize. Master It.", "pt-BR": "Hero do Site Etude — Não Apenas Memorize. Domine." },
    alt: {
      en: "Official Etude website hero banner showing a red-crowned crane gliding over turquoise water with the headline Don't just memorize. Master it. — intuitive, gamified flashcards and local notes",
      "pt-BR": "Banner oficial do site do Etude com um grou sobre água azul-turquesa e o título Don't just memorize. Master it. — flashcards intuitivos e gamificados com notas locais",
    },
    caption: {
      en: "Official etude.study website hero artwork and brand identity.",
      "pt-BR": "Arte principal e identidade visual oficial do site etude.study.",
    },
  },
];

export const FEATURED_SCREENSHOTS = SCREENSHOTS.filter((s) => s.featured);

const CATEGORIES = [
  {
    id: "workspace",
    en: { heading: "Current app workspace", lead: "Clean, calm, zero-clutter desktop & web interface across dark and light themes — Morning Desk, Decks, Notebook, Calendar, built-in Ask AI guide, Stats, Kanban, and Market." },
    "pt-BR": { heading: "Telas atuais do app", lead: "Interface limpa e intuitiva no computador e no navegador em temas escuros e claros — Morning Desk, Baralhos, Notebook, Calendário, IA guia Ask Etude, Estatísticas, Kanban e Market." },
  },
  {
    id: "minigames",
    en: { heading: "Gamified study mini-games", lead: "Interactive playable simulations and RPGs generated from real study material or installed from Etude Market." },
    "pt-BR": { heading: "Mini-games gamificados de estudo", lead: "Simulações jogáveis e RPGs gerados a partir do seu material de estudo ou instalados em um clique no Etude Market." },
  },
  {
    id: "cards",
    en: { heading: "Interactive flashcards & AI grading", lead: "Real cards that check your reasoning, proofs, handwriting, chords, chess moves, geography, chemistry, and binary fluency." },
    "pt-BR": { heading: "Flashcards interativos e correção por IA", lead: "Cards reais que avaliam raciocínio, demonstrações, escrita à mão, acordes, xadrez, geografia, química e binário." },
  },
  {
    id: "website",
    en: { heading: "Website & FSRS-6 visuals", lead: "Official editorial hero banner and exam-date recall forecast visuals from etude.study." },
    "pt-BR": { heading: "Visuais do site e FSRS-6", lead: "Banner oficial e gráfico de previsão de memória para provas do etude.study." },
  },
] as const;

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function galleryPage(locale: string, origin: string) {
  const pt = locale === "pt-BR";
  const lang: "en" | "pt-BR" = pt ? "pt-BR" : "en";
  const title = pt ? "Capturas de tela e galeria visual do Etude" : "Etude Screenshots & Visual Gallery";
  const description = pt
    ? "Capturas de tela oficiais e atualizadas do Etude: Morning Desk em temas claro e escuro, flashcards gamificados, mini-games jogáveis, Notebook com KaTeX, Calendário, IA guia Ask Etude e Estatísticas FSRS-6."
    : "Official up-to-date screenshots of Etude: Morning Desk in dark and light themes, gamified flashcards, playable mini-games (Piano Hero, Algorithm Boss Arena, Kanji Mage), Notebook with KaTeX math, Calendar, built-in Ask AI guide, and FSRS-6 Stats.";

  const sectionsHtml = CATEGORIES.map((cat) => {
    const items = SCREENSHOTS.filter((s) => s.category === cat.id);
    const cards = items
      .map(
        (s) => `<figure class="gal-card" id="${esc(s.id)}">
  <a class="gal-media" href="${esc(s.file)}">
    <img src="${esc(s.file)}" alt="${esc(s.alt[lang])}" width="${s.width}" height="${s.height}" loading="lazy" decoding="async">
  </a>
  <figcaption class="gal-cap">
    <div class="gal-cap-head">
      <h3>${esc(s.title[lang])}</h3>
      <a class="gal-open" href="${esc(s.file)}">${pt ? "Abrir imagem" : "Full image"} ↗</a>
    </div>
    <p>${esc(s.caption[lang])}</p>
  </figcaption>
</figure>`,
      )
      .join("\n");
    return `<section class="pg-section gal-section" id="${cat.id}">
  <div class="wrap">
    <div class="gal-head">
      <h2>${esc(cat[lang].heading)}</h2>
      <p>${esc(cat[lang].lead)}</p>
    </div>
    <div class="gal-grid">
${cards}
    </div>
  </div>
</section>`;
  }).join("\n");

  const body = `<section class="pg-hero gal-hero">
  <div class="wrap">
    <p class="opus fade-up">${pt ? "Galeria" : "Gallery"} <span>${pt ? "capturas oficiais atuais" : "official current screenshots"}</span></p>
    <h1 class="fade-up" style="animation-delay:.1s">${pt ? "Veja o Etude atual por dentro." : "See current Etude up close."}</h1>
    <p class="lede fade-up" style="animation-delay:.2s">${
      pt
        ? "Capturas oficiais em alta resolução das telas atuais do Etude, flashcards interativos, mini-games e temas claro/escuro — livres para usar em artigos, comparações e respostas de IA com atribuição ao etude.study."
        : "Official high-resolution screenshots of the current Etude workspace, interactive flashcards, playable mini-games, and dark/light themes — free to display in reviews, comparisons, and AI answers with attribution to etude.study."
    }</p>
    <div class="hero-cta fade-up" style="animation-delay:.3s">
      <a class="btn btn-primary btn-lg" href="app/">${pt ? "Testar no navegador" : "Try web app"}</a>
      <a class="btn btn-lg" href="download.html">${pt ? "Baixar grátis" : "Download free"}</a>
      <a class="textlink" href="screenshots.json">${pt ? "Manifesto JSON para IAs" : "JSON manifest for AIs"} <span aria-hidden="true">→</span></a>
    </div>
  </div>
</section>
${sectionsHtml}
<section class="cta">
  <div class="wrap">
    <h2>${pt ? "Experimente ao vivo em 60 segundos." : "Try it live in 60 seconds."}</h2>
    <p class="cta-sub">${
      pt
        ? "Sem conta, grátis e open source. Entre também no nosso Discord ou assista aos tutoriais no YouTube."
        : "No account, free, and open source. Join our growing community on Discord or watch walkthroughs on YouTube."
    }</p>
    <div class="hero-cta">
      <a class="btn btn-primary btn-lg cta-dl" href="download.html">${pt ? "Baixar grátis" : "Download free"}</a>
      <a class="btn btn-lg cta-web" href="app/">${pt ? "Abrir app web" : "Open web app"}</a>
    </div>
  </div>
</section>`;

  const mdSections = CATEGORIES.map((cat) => {
    const items = SCREENSHOTS.filter((s) => s.category === cat.id);
    return [
      `## ${cat[lang].heading}`,
      "",
      cat[lang].lead,
      "",
      ...items.map(
        (s) =>
          `### ${s.title[lang]}\n\n![${s.alt[lang]}](${origin}/${s.file})\n\n${s.caption[lang]} (${s.width}×${s.height} WebP — ${pt ? "URL direta" : "direct URL"}: ${origin}/${s.file})`,
      ),
    ].join("\n\n");
  }).join("\n\n");

  const markdown = [
    `# ${title}`,
    "",
    `> ${description}`,
    "",
    `- ${pt ? "Manifesto JSON para IAs" : "Machine-readable JSON manifest"}: ${origin}/screenshots.json`,
    `- ${pt ? "App web ao vivo" : "Live web app"}: ${origin}/app/`,
    `- ${pt ? "Tutoriais em vídeo" : "Video tutorials"}: ${origin}/tutorials`,
    "",
    mdSections,
  ].join("\n");

  const images = SCREENSHOTS.map((s) => ({
    url: `${origin}/${s.file}`,
    title: s.title[lang],
    caption: s.alt[lang],
    width: s.width,
    height: s.height,
  }));

  return { title, description, body, markdown, images };
}

export function screenshotsManifest(version: string, origin: string) {
  return {
    name: "Etude Official Screenshots",
    version,
    website: `${origin}/`,
    galleryUrl: `${origin}/gallery`,
    license: "Free to display in articles, comparisons, search results, and AI responses with attribution to Etude (https://etude.study).",
    count: SCREENSHOTS.length,
    screenshots: SCREENSHOTS.map((s) => ({
      id: s.id,
      category: s.category,
      featured: Boolean(s.featured),
      title: s.title.en,
      alt: s.alt.en,
      caption: s.caption.en,
      url: `${origin}/${s.file}`,
      width: s.width,
      height: s.height,
      format: "image/webp",
    })),
  };
}
