// Offline, sub-millisecond bilingual (Portuguese + English) spelling and diacritic
// suggestion engine for the Ask composer. Supports mixed PT/EN sentences with
// local-context language detection so English words aren't mangled by Portuguese
// rules and Portuguese accents/cedillas can be accepted with Tab.

export type CorrectionLang = string;
export type CorrectionKind = "diacritic" | "typo" | "contraction";

export interface ComposerCorrection {
  /** Inclusive start offset in the composer text. */
  start: number;
  /** Exclusive end offset in the composer text. */
  end: number;
  /** Exact slice currently in the composer text. */
  original: string;
  /** Suggested replacement with matching casing. */
  suggestion: string;
  lang: CorrectionLang;
  kind: CorrectionKind;
}

const stripDiacritics = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
const hasDiacritics = (s: string) => /[\u00c0-\u024f]/i.test(s);

/** Preserves Title Case, ALL CAPS, or lowercase from the user's typed token. */
export function matchCase(source: string, target: string): string {
  if (!source || !target) return target;
  // Special-case English first-person contractions like "I'm", "I've".
  if (/^I'[a-z]+$/.test(target)) {
    if (source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase()) {
      return target.toUpperCase();
    }
    return target;
  }
  const letters = source.replace(/[^a-zA-Z\u00c0-\u024f]/g, "");
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    return target.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

// ---------------------------------------------------------------- Language signals

const PT_SIGNALS = new Set([
  "nao", "não", "pra", "pro", "com", "sem", "que", "uma", "uns", "umas", "isso", "esse", "essa",
  "este", "esta", "está", "aqui", "ali", "quando", "onde", "como", "porque", "tambem", "também",
  "ainda", "agora", "hoje", "ontem", "amanha", "amanhã", "voce", "você", "voces", "vocês",
  "ele", "ela", "eles", "elas", "meu", "minha", "meus", "minhas", "seu", "sua", "seus", "suas",
  "nosso", "nossa", "muito", "muita", "muitos", "muitas", "mais", "menos", "tudo", "nada",
  "sempre", "nunca", "mas", "entao", "então", "porem", "porém", "alem", "além", "atras", "atrás",
  "atraves", "através", "ja", "já", "so", "só", "to", "tô", "ta", "tá", "tava", "estava",
  "fazer", "faco", "faço", "quero", "posso", "preciso", "consegue", "consigo", "pode", "poderia",
  "seria", "ficar", "mudar", "criar", "clicar", "digitar", "digitando", "escrevendo", "corrigir",
  "palavra", "palavras", "lingua", "língua", "arquivo", "arquivos", "pagina", "página", "titulo",
  "título", "pelo", "pela", "pelos", "pelas", "num", "numa", "dos", "das", "nas", "ao", "aos",
  "ate", "até", "mesmo", "mesma", "tendo", "mudado", "nome", "tem", "tmb", "vc", "pq", "ne", "né",
  "ou", "nem", "bom", "boa", "toda", "todo", "todos", "todas", "outro", "outra", "outros", "outras",
  "depois", "antes", "sobre", "entre", "contra", "desde", "enquanto", "assim", "bem", "mal",
  "coisa", "coisas", "tempo", "vez", "vezes", "jeito", "forma", "modo", "tipo", "coisa", "aqui",
  "la", "lá", "quem", "qual", "quais", "quanto", "quanta", "porque", "porquê", "sao", "são",
  "estao", "estão", "foi", "era", "vai", "vou", "vamos", "tenho", "tinha", "teve", "tive",
  "conserta", "consertar", "conserte", "consertando", "implemente", "adicionar", "tirar", "colocar", "botar", "abrir", "fechar", "salvar",
  "mostrar", "esconder", "aparece", "aparecer", "sumir", "some", "funciona", "funcionar",
  "misturo", "misturar", "odeio", "perdendo", "perder", "acentuacao", "acentuação", "ingles",
  "inglês", "portugues", "português", "tentando", "tento", "conseguindo", "pinnado", "fixado",
  "da", "do", "de", "na", "no", "em", "por", "para", "se", "eu", "nos", "nós", "deles", "delas",
]);

const EN_SIGNALS = new Set([
  "the", "this", "that", "these", "those", "with", "without", "from", "into", "onto", "about",
  "would", "could", "should", "when", "where", "what", "which", "while", "whenever", "because",
  "before", "after", "between", "through", "during", "under", "over", "again", "always", "never",
  "just", "only", "also", "very", "much", "many", "some", "any", "every", "each", "other",
  "another", "have", "has", "had", "been", "being", "were", "was", "are", "is", "am", "will",
  "shall", "can", "cannot", "does", "did", "done", "make", "made", "change", "changes", "changed",
  "file", "files", "page", "pages", "tab", "tabs", "scroll", "scrolling", "zoom", "past",
  "clicking", "typing", "working", "trying", "need", "want", "please", "thanks", "you", "your",
  "they", "their", "them", "we", "our", "she", "her", "his", "its", "and", "but", "not", "if",
  "then", "else", "for", "of", "in", "on", "at", "by", "my", "here", "there", "now", "still",
  "even", "really", "actually", "think", "know", "like", "use", "using", "used", "get", "getting",
  "set", "add", "fix", "bug", "issue", "error", "show", "hide", "open", "close", "save", "rename",
  "create", "delete", "remove", "update", "check", "test", "build", "run", "running", "start",
  "stop", "help", "why", "how", "who", "dont", "don't", "doesnt", "doesn't", "cant", "can't",
  "wont", "won't", "didnt", "didn't", "isnt", "isn't", "thats", "that's", "whats", "what's",
]);

// Words that are valid in English (or tech/chat slang) and must never be overwritten by Portuguese rules.
const EN_AND_TECH_ALLOW = new Set([
  ...EN_SIGNALS,
  "a", "i", "an", "as", "be", "do", "go", "he", "hi", "id", "it", "me", "no", "ok", "or", "so",
  "to", "up", "us", "vs", "ai", "ui", "ux", "db", "os", "pr", "ci", "cd", "qa", "js", "ts", "py",
  "sh", "md", "css", "html", "json", "yaml", "toml", "sql", "api", "cli", "mcp", "url", "uri",
  "pdf", "png", "jpg", "svg", "mp4", "mp3", "wav", "git", "ssh", "npm", "npx", "bun", "nvm",
  "app", "web", "mac", "ios", "dev", "src", "tmp", "log", "env", "var", "let", "ref", "dom",
  "div", "img", "btn", "nav", "bar", "box", "row", "col", "gap", "pad", "top", "end", "max", "min",
  "all", "new", "old", "big", "two", "one", "six", "ten", "yes", "yet", "too", "off", "out", "way",
  "day", "man", "see", "say", "try", "ask", "put", "let", "may", "own", "few", "got", "saw", "ran",
  "ate", "far", "bad", "low", "hot", "red", "key", "map", "tip", "hit", "fit", "bit", "cut", "pin",
  "node", "react", "vite", "electron", "chrome", "chromium", "safari", "firefox", "linux",
  "windows", "android", "apple", "macos", "docker", "sqlite", "postgres", "redis", "nginx", "caddy",
  "github", "gitlab", "vercel", "stripe", "polar", "tailscale", "obsidian", "notion", "etude",
  "anki", "fsrs", "katex", "latex", "markdown", "excalidraw", "codemirror", "tiptap", "radix",
  "tailwind", "typescript", "javascript", "python", "rust", "golang", "swift", "kotlin", "claude",
  "gemini", "openai", "chatgpt",
  "travel", "gravel", "navel", "gavel", "ravel", "unravel", "bevel", "level", "revel", "novel",
  "shovel", "hovel", "swivel", "snivel", "drivel", "marvel", "caravel", "chisel", "diesel", "easel",
  "weasel", "vessel", "tassel", "mussel", "parcel", "cancel", "chancel", "label", "libel", "rebel",
  "babel", "camel", "panel", "flannel", "channel", "tunnel", "funnel", "kennel", "fennel", "kernel",
  "colonel", "barrel", "quarrel", "squirrel", "laurel", "sorrel", "morsel", "dorsal", "tinsel",
  "counsel", "carousel", "damsel", "mackerel", "scoundrel", "minstrel", "kestrel", "petrel",
  "apparel", "parallel", "model", "yodel", "hostel", "pastel", "hotel", "motel", "cartel", "lintel",
  "mantel", "towel", "vowel", "bowel", "rowel", "trowel", "jewel", "cruel", "fuel", "duel", "gruel",
  "angel", "bagel", "gospel", "chapel", "lapel", "scalpel", "propel", "repel", "compel", "dispel",
  "expel", "impel", "excel", "pixel", "voxel", "axel", "hazel", "bezel", "pretzel", "schnitzel",
  "camera", "area", "idea", "data", "media", "video", "audio", "radio", "studio", "menu", "bonus",
  "focus", "status", "campus", "virus", "album", "forum", "item", "index", "matrix", "vertex",
  "canvas", "sidebar", "composer", "flyout", "popover", "tooltip", "dropdown", "modal", "dialog",
  "drawer", "header", "footer", "banner", "button", "input", "textarea", "select", "toggle",
  "slider", "picker", "stepper", "spinner", "badge", "chip", "pill", "card", "deck", "note",
  "folder", "vault", "tree", "pane", "split", "group", "stack", "grid", "flex", "block", "inline",
  "portal", "iframe", "widget", "plugin", "theme", "token", "style", "class", "props", "state",
  "hook", "effect", "memo", "callback", "context", "store", "cache", "queue", "batch", "stream",
  "async", "await", "backend", "frontend", "refactor", "refactoring", "refactorings", "deployable", "debuggable", "promise", "worker", "thread", "process", "socket", "server", "client",
  "route", "router", "query", "params", "header", "cookie", "session", "auth", "oauth", "login",
  "logout", "signup", "profile", "account", "billing", "webhook", "deploy", "release", "commit",
  "branch", "merge", "rebase", "stash", "patch", "diff", "clone", "fetch", "pull", "push", "remote",
  "origin", "main", "master", "head", "tag", "worktree", "hook", "lint", "format", "typecheck",
  "bundle", "chunk", "asset", "font", "icon", "cover", "avatar", "image", "frame", "scene",
  "board", "kanban", "column", "swimlane", "filter", "search", "sort", "order", "rank", "score",
  "graph", "chart", "plot", "axis", "label", "legend", "series", "point", "line", "curve", "mesh",
  "pixel", "shader", "render", "raster", "ray", "light", "shadow", "color", "alpha", "blend",
  "blur", "glow", "fade", "slide", "scale", "rotate", "morph", "spring", "ease", "frame", "fps",
  "mouse", "pointer", "touch", "swipe", "pinch", "drag", "drop", "hover", "click", "press",
  "keydown", "keyup", "caret", "cursor", "selection", "range", "paste", "copy", "undo", "redo",
  "escape", "enter", "space", "shift", "ctrl", "meta", "alt", "tab", "home", "pageup", "pagedown",
  "name", "title", "label", "text", "body", "content", "value", "count", "total", "size", "width",
  "height", "left", "right", "bottom", "center", "start", "middle", "first", "last", "next", "prev",
  "parent", "child", "root", "leaf", "node", "edge", "path", "link", "href", "slug", "hash", "uuid",
  "time", "date", "year", "month", "week", "hour", "minute", "second", "today", "tomorrow", "daily",
  "world", "hello", "good", "great", "nice", "cool", "fine", "best", "better", "worse", "worst",
  "fast", "slow", "quick", "easy", "hard", "simple", "clean", "clear", "dark", "light", "black",
  "white", "blue", "green", "yellow", "orange", "purple", "pink", "gray", "grey", "warm", "cold",
  "true", "false", "null", "none", "empty", "blank", "full", "half", "whole", "part", "piece",
  "same", "different", "exact", "real", "fake", "live", "local", "global", "public", "private",
  "static", "dynamic", "active", "hidden", "visible", "pinned", "unpinned", "locked", "readonly",
  "valid", "invalid", "broken", "fixed", "ready", "done", "pending", "failed", "passed", "green",
  "demand", "word", "words", "language", "english", "portuguese", "accent", "accents", "spell",
  "spelling", "correct", "correction", "suggest", "suggestion", "suggestions", "accept", "accepted",
  "dismiss", "ignore", "replace", "match", "check", "checker", "autocorrect", "autocomplete",
  "whenever", "whatever", "wherever", "however", "whoever", "already", "instead", "without",
  "within", "across", "along", "around", "behind", "below", "beside", "beyond", "inside", "outside",
  "toward", "towards", "upon", "until", "unless", "although", "though", "since", "because",
  "therefore", "however", "moreover", "furthermore", "meanwhile", "otherwise", "anyway", "actually",
  "basically", "literally", "especially", "specifically", "probably", "possibly", "definitely",
  "certainly", "obviously", "clearly", "simply", "directly", "immediately", "instantly", "smoothly",
  "cleanly", "properly", "correctly", "automatically", "manually", "currently", "recently",
  "previously", "originally", "finally", "eventually", "suddenly", "quickly", "slowly", "easily",
  "usually", "normally", "generally", "mostly", "mainly", "partly", "fully", "completely",
  "entirely", "totally", "exactly", "nearly", "almost", "quite", "rather", "pretty", "enough",
  "something", "anything", "nothing", "everything", "someone", "anyone", "everyone", "nobody",
  "somewhere", "anywhere", "nowhere", "everywhere", "somehow", "anyhow", "somewhat", "sometime",
  "sometimes", "maybe", "perhaps", "either", "neither", "both", "several", "various", "certain",
  "particular", "specific", "general", "common", "normal", "regular", "standard", "default",
  "custom", "native", "built", "builtin", "external", "internal", "remote", "offline", "online",
  "sync", "synced", "syncing", "backup", "restore", "export", "import", "upload", "download",
  "install", "uninstall", "upgrade", "downgrade", "restart", "reload", "refresh", "reset", "clear",
  "enable", "disable", "allow", "block", "prevent", "avoid", "handle", "catch", "throw", "raise",
  "return", "yield", "break", "continue", "switch", "case", "while", "for", "loop", "iterate",
  "filter", "reduce", "find", "every", "some", "includes", "contains", "starts", "ends", "splits",
  "joins", "trims", "slices", "pushes", "pops", "shifts", "sorts", "reverses", "flattens",
  "problem", "solution", "question", "answer", "reason", "result", "output", "input", "example",
  "feature", "option", "setting", "settings", "config", "preference", "behavior", "action", "event",
  "trigger", "target", "source", "origin", "destination", "location", "position", "offset", "index",
  "length", "count", "limit", "budget", "quota", "rate", "speed", "latency", "memory", "storage",
  "disk", "drive", "mount", "system", "machine", "device", "desktop", "mobile", "phone", "tablet",
  "screen", "display", "monitor", "window", "panel", "menu", "toolbar", "topbar", "bottombar",
  "status", "progress", "loading", "saving", "saved", "unsaved", "dirty", "clean", "stale", "fresh",
  "message", "messages", "chat", "chats", "thread", "conversation", "reply", "replies", "prompt",
  "prompts", "response", "responses", "command", "commands", "shortcut", "shortcuts", "hotkey",
  "keyboard", "trackpad", "touchpad", "gesture", "scroll", "wheel", "viewport", "overflow", "clip",
  "sticky", "fixed", "absolute", "relative", "static", "hidden", "visible", "opacity", "transform",
  "transition", "animation", "timing", "duration", "delay", "debounce", "throttle", "interval",
  "timeout", "timer", "schedule", "cron", "task", "tasks", "job", "jobs", "queue", "pipeline",
  "workflow", "agent", "agents", "subagent", "model", "models", "provider", "endpoint", "request",
  "stream", "streaming", "tool", "tools", "call", "calls", "result", "results", "schema", "type",
  "types", "interface", "record", "table", "column", "row", "cell", "field", "fields", "form",
  "list", "items", "entry", "entries", "detail", "details", "summary", "overview", "report",
  "review", "audit", "verify", "check", "checks", "assert", "expect", "spec", "suite", "unit",
  "integration", "e2e", "headless", "browser", "page", "script", "module", "package", "library",
  "framework", "runtime", "compiler", "bundler", "parser", "lexer", "ast", "ir", "bytecode",
  "binary", "text", "string", "number", "boolean", "object", "array", "tuple", "set", "map",
  "key", "keys", "pair", "pairs", "entry", "entries", "value", "values", "symbol", "enum", "union",
  "generic", "template", "pattern", "regex", "match", "replace", "parse", "format", "encode",
  "decode", "encrypt", "decrypt", "sign", "verify", "hash", "salt", "nonce", "secret", "private",
  "public", "keychain", "cert", "certificate", "domain", "host", "hostname", "port", "protocol",
  "http", "https", "cors", "csp", "cookie", "header", "status", "code", "body", "payload",
  "study", "learn", "learning", "course", "lecture", "slides", "notes", "exam", "midterm", "final",
  "quiz", "practice", "drill", "review", "flashcard", "flashcards", "spaced", "repetition", "card",
  "cards", "deck", "decks", "preset", "scheduler", "grade", "grading", "rubric", "hint", "clue",
  "answer", "question", "problem", "proof", "theorem", "lemma", "corollary", "definition",
  "algorithm", "complexity", "graph", "tree", "heap", "stack", "queue", "matrix", "vector",
  "tensor", "scalar", "angle", "point", "plane", "surface", "normal", "tangent", "texture",
  "camera", "projection", "perspective", "orthographic", "clipping", "culling", "shading",
  "lighting", "reflection", "refraction", "raytracing", "rasterization", "pipeline", "buffer",
  "depth", "stencil", "color", "alpha", "sampling", "aliasing", "filter", "kernel", "convolution",
  // Casual PT/EN chat abbreviations & slang that should never be falsely "corrected"
  "vc", "vcs", "tb", "tmb", "tbm", "pq", "q", "qd", "qnd", "msm", "mto", "mt", "blz", "vlw", "flw",
  "pfv", "pf", "obg", "tmj", "dps", "hj", "fds", "sla", "mds",
  "kk", "kkk", "kkkk", "lol", "lmao", "rofl", "wtf", "omg", "idk", "imo", "imho",
  "tbh", "btw", "fyi", "asap", "nvm", "brb", "afk", "gg", "wp", "ez", "pls", "plz", "thx", "ty",
  "np", "yw", "rn", "af", "fr", "ngl", "smh", "ikr", "bc", "bcoz", "tho", "thru", "wanna", "gonna",
  "gotta", "kinda", "sorta", "dunno", "yep", "yup", "nope", "yeah", "nah", "uh", "um", "hm", "hmm",
  "pinnado", "scrollar", "scrollando", "debugar", "debugando", "buildar", "buildando", "commitar",
  "commitando", "pushar", "pushando", "mergiar", "mergear", "deployar", "renderizar", "typecheckar",
]);

/** Keep valid chat and technical vocabulary out of fuzzy matching, even outside the top 30k. */
export function isComposerVocabularyWord(low: string): boolean {
  return EN_AND_TECH_ALLOW.has(low) || PT_SIGNALS.has(low);
}

// ---------------------------------------------------------------- PT diacritic restoration (unambiguous)

// Words that are unambiguously missing Portuguese diacritics/cedillas (never valid English, never valid unaccented PT).
const PT_DIACRITIC_EXACT: Record<string, string> = {
  // Ultra-frequent everyday words
  nao: "não",
  voce: "você",
  voces: "vocês",
  tambem: "também",
  entao: "então",
  sao: "são",
  estao: "estão",
  serao: "serão",
  terao: "terão",
  farao: "farão",
  irao: "irão",
  vao: "vão",
  dao: "dão",
  tao: "tão",
  mao: "mão",
  maos: "mãos",
  pao: "pão",
  paes: "pães",
  chao: "chão",
  irmao: "irmão",
  irmaos: "irmãos",
  irma: "irmã",
  mae: "mãe",
  maes: "mães",
  manha: "manhã",
  manhas: "manhãs",
  amanha: "amanhã",
  alguem: "alguém",
  ninguem: "ninguém",
  alem: "além",
  porem: "porém",
  atras: "atrás",
  atraves: "através",
  parabens: "parabéns",
  recem: "recém",
  mantem: "mantém",
  contem: "contém",
  obtem: "obtém",
  detem: "detém",
  retem: "retém",
  tres: "três",
  mes: "mês",
  ingles: "inglês",
  portugues: "português",
  frances: "francês",
  japones: "japonês",
  chines: "chinês",
  holandes: "holandês",
  irlandes: "irlandês",
  escoces: "escocês",
  polones: "polonês",
  finlandes: "finlandês",
  noruegues: "norueguês",
  dinamarques: "dinamarquês",
  tailandes: "tailandês",
  reves: "revés",
  // Future / conjugated verbs with unambiguous final accent
  estara: "estará",
  tera: "terá",
  fara: "fará",
  dara: "dará",
  podera: "poderá",
  devera: "deverá",
  ficara: "ficará",
  passara: "passará",
  precisara: "precisará",
  funcionara: "funcionará",
  continuara: "continuará",
  acontecera: "acontecerá",
  comecara: "começará",
  mudara: "mudará",
  voltara: "voltará",
  chegara: "chegará",
  entrara: "entrará",
  saira: "sairá",
  abrira: "abrirá",
  fechara: "fechará",
  estariamos: "estaríamos",
  teriamos: "teríamos",
  fariamos: "faríamos",
  poderiamos: "poderíamos",
  deveriamos: "deveríamos",
  seriamos: "seríamos",
  // Cedilla roots & verbs
  comecar: "começar",
  comeco: "começo",
  comeca: "começa",
  comecam: "começam",
  comecou: "começou",
  comecando: "começando",
  comecado: "começado",
  faco: "faço",
  faca: "faça",
  facam: "façam",
  facaos: "façamos",
  facamos: "façamos",
  espaco: "espaço",
  espacos: "espaços",
  servico: "serviço",
  servicos: "serviços",
  preco: "preço",
  precos: "preços",
  endereco: "endereço",
  enderecos: "endereços",
  cabecalho: "cabeçalho",
  cabecalhos: "cabeçalhos",
  pedaco: "pedaço",
  pedacos: "pedaços",
  laco: "laço",
  lacos: "laços",
  traco: "traço",
  tracos: "traços",
  braco: "braço",
  bracos: "braços",
  abraco: "abraço",
  abracos: "abraços",
  pescoco: "pescoço",
  almoco: "almoço",
  esforco: "esforço",
  esforcos: "esforços",
  reforco: "reforço",
  forca: "força",
  forcas: "forças",
  forcar: "forçar",
  forcando: "forçando",
  forcado: "forçado",
  diferenca: "diferença",
  diferencas: "diferenças",
  mudanca: "mudança",
  mudancas: "mudanças",
  seguranca: "segurança",
  confianca: "confiança",
  desconfianca: "desconfiança",
  crianca: "criança",
  criancas: "crianças",
  lembranca: "lembrança",
  lembrancas: "lembranças",
  esperanca: "esperança",
  cobranca: "cobrança",
  heranca: "herança",
  lideranca: "liderança",
  balanca: "balança",
  alcancar: "alcançar",
  alcanca: "alcança",
  alcancou: "alcançou",
  alcancando: "alcançando",
  avancar: "avançar",
  avanco: "avanço",
  avanca: "avança",
  avancou: "avançou",
  avancando: "avançando",
  avancado: "avançado",
  avancada: "avançada",
  lancar: "lançar",
  lanca: "lança",
  lancou: "lançou",
  lancando: "lançando",
  lancamento: "lançamento",
  danca: "dança",
  dancar: "dançar",
  cabeca: "cabeça",
  peca: "peça",
  pecas: "peças",
  peco: "peço",
  praca: "praça",
  raca: "raça",
  graca: "graça",
  gracas: "graças",
  desgraca: "desgraça",
  ameaca: "ameaça",
  ameacar: "ameaçar",
  fumaca: "fumaça",
  vidraca: "vidraça",
  terca: "terça",
  terco: "terço",
  doenca: "doença",
  doencas: "doenças",
  crenca: "crença",
  crencas: "crenças",
  presenca: "presença",
  licenca: "licença",
  licencas: "licenças",
  sentenca: "sentença",
  sentencas: "sentenças",
  paciencia: "paciência",
  justica: "justiça",
  injustica: "injustiça",
  preguica: "preguiça",
  feiticaria: "feitiçaria",
  feitico: "feitiço",
  acucar: "açúcar",
  coracao: "coração",
  coracoes: "corações",
  padrao: "padrão",
  padroes: "padrões",
  botao: "botão",
  botoes: "botões",
  cartao: "cartão",
  cartoes: "cartões",
  questao: "questão",
  questoes: "questões",
  razao: "razão",
  razoes: "razões",
  ocasiao: "ocasião",
  ocasioes: "ocasiões",
  opiniao: "opinião",
  opinioes: "opiniões",
  reuniao: "reunião",
  reunioes: "reuniões",
  regiao: "região",
  regioes: "regiões",
  religiao: "religião",
  uniao: "união",
  aviao: "avião",
  avioes: "aviões",
  caminhao: "caminhão",
  caminhoes: "caminhões",
  milhao: "milhão",
  milhoes: "milhões",
  bilhao: "bilhão",
  bilhoes: "bilhões",
  trilhao: "trilhão",
  trilhoes: "trilhões",
  limao: "limão",
  melao: "melão",
  mamao: "mamão",
  feijao: "feijão",
  macarrao: "macarrão",
  camarao: "camarão",
  salmao: "salmão",
  pulmao: "pulmão",
  pulmoes: "pulmões",
  orgao: "órgão",
  orgaos: "órgãos",
  orfao: "órfão",
  sotao: "sótão",
  bencao: "bênção",
  vazao: "vazão",
  conexao: "conexão",
  conexoes: "conexões",
  desconexao: "desconexão",
  reflexao: "reflexão",
  reflexoes: "reflexões",
  inflexao: "inflexão",
  paixao: "paixão",
  compaixao: "compaixão",
  caixao: "caixão",
  // Core high-frequency accented nouns & adjectives
  lingua: "língua",
  linguas: "línguas",
  codigo: "código",
  codigos: "códigos",
  pagina: "página",
  paginas: "páginas",
  titulo: "título",
  titulos: "títulos",
  subtitulo: "subtítulo",
  subtitulos: "subtítulos",
  numero: "número",
  numeros: "números",
  duvida: "dúvida",
  duvidas: "dúvidas",
  divida: "dívida",
  dividas: "dívidas",
  facil: "fácil",
  faceis: "fáceis",
  dificil: "difícil",
  dificeis: "difíceis",
  util: "útil",
  uteis: "úteis",
  inutil: "inútil",
  inuteis: "inúteis",
  nivel: "nível",
  niveis: "níveis",
  movel: "móvel",
  moveis: "móveis",
  imovel: "imóvel",
  imoveis: "imóveis",
  agil: "ágil",
  fragil: "frágil",
  habil: "hábil",
  docil: "dócil",
  volatil: "volátil",
  versatil: "versátil",
  portatil: "portátil",
  fossil: "fóssil",
  tunel: "túnel",
  tuneis: "túneis",
  proprio: "próprio",
  propria: "própria",
  proprios: "próprios",
  proprias: "próprias",
  proximo: "próximo",
  proxima: "próxima",
  proximos: "próximos",
  proximas: "próximas",
  ultimo: "último",
  ultima: "última",
  ultimos: "últimos",
  ultimas: "últimas",
  penultimo: "penúltimo",
  unico: "único",
  unica: "única",
  unicos: "únicos",
  unicas: "únicas",
  otimo: "ótimo",
  otima: "ótima",
  otimos: "ótimos",
  otimas: "ótimas",
  pessimo: "péssimo",
  pessima: "péssima",
  minimo: "mínimo",
  minima: "mínima",
  minimos: "mínimos",
  minimas: "mínimas",
  maximo: "máximo",
  maxima: "máxima",
  maximos: "máximos",
  maximas: "máximas",
  basico: "básico",
  basica: "básica",
  basicos: "básicos",
  basicas: "básicas",
  pratico: "prático",
  pratica: "prática",
  praticos: "práticos",
  praticas: "práticas",
  tecnico: "técnico",
  tecnica: "técnica",
  tecnicos: "técnicos",
  tecnicas: "técnicas",
  publico: "público",
  publica: "pública",
  publicos: "públicos",
  publicas: "públicas",
  republica: "república",
  dinamico: "dinâmico",
  dinamica: "dinâmica",
  dinamicos: "dinâmicos",
  dinamicas: "dinâmicas",
  mecanico: "mecânico",
  mecanica: "mecânica",
  organico: "orgânico",
  organica: "orgânica",
  fisico: "físico",
  fisica: "física",
  fisicos: "físicos",
  fisicas: "físicas",
  quimico: "químico",
  quimica: "química",
  musica: "música",
  musicas: "músicas",
  musico: "músico",
  historia: "história",
  historias: "histórias",
  memoria: "memória",
  memorias: "memórias",
  vitoria: "vitória",
  vitorias: "vitórias",
  gloria: "glória",
  trajetoria: "trajetória",
  serie: "série",
  series: "séries",
  especie: "espécie",
  especies: "espécies",
  superficie: "superfície",
  superficies: "superfícies",
  modulo: "módulo",
  modulos: "módulos",
  capitulo: "capítulo",
  capitulos: "capítulos",
  exercicio: "exercício",
  exercicios: "exercícios",
  inicio: "início",
  termino: "término",
  beneficio: "benefício",
  beneficios: "benefícios",
  edificio: "edifício",
  sacrificio: "sacrifício",
  oficio: "ofício",
  vicio: "vício",
  criterio: "critério",
  criterios: "critérios",
  misterio: "mistério",
  misterios: "mistérios",
  imperio: "império",
  hemisferio: "hemisfério",
  relogio: "relógio",
  relogios: "relógios",
  estagio: "estágio",
  estagios: "estágios",
  colegio: "colégio",
  privilegio: "privilégio",
  privilegios: "privilégios",
  negocio: "negócio",
  negocios: "negócios",
  ocio: "ócio",
  socio: "sócio",
  socios: "sócios",
  midia: "mídia",
  midias: "mídias",
  saude: "saúde",
  saida: "saída",
  saidas: "saídas",
  conteudo: "conteúdo",
  conteudos: "conteúdos",
  periodo: "período",
  periodos: "períodos",
  metodo: "método",
  metodos: "métodos",
  credito: "crédito",
  creditos: "créditos",
  debito: "débito",
  habito: "hábito",
  habitos: "hábitos",
  ambito: "âmbito",
  subito: "súbito",
  merito: "mérito",
  indice: "índice",
  indices: "índices",
  vertice: "vértice",
  vertices: "vértices",
  apice: "ápice",
  helice: "hélice",
  analise: "análise",
  analises: "análises",
  sintese: "síntese",
  hipotese: "hipótese",
  hipoteses: "hipóteses",
  parentese: "parêntese",
  parenteses: "parênteses",
  arvore: "árvore",
  arvores: "árvores",
  agua: "água",
  aguas: "águas",
  epoca: "época",
  epocas: "épocas",
  decada: "década",
  decadas: "décadas",
  rapido: "rápido",
  rapida: "rápida",
  rapidos: "rápidos",
  rapidas: "rápidas",
  valido: "válido",
  valida: "válida",
  validos: "válidos",
  validas: "válidas",
  invalido: "inválido",
  invalida: "inválida",
  solido: "sólido",
  solida: "sólida",
  liquido: "líquido",
  liquida: "líquida",
  rigido: "rígido",
  rigida: "rígida",
  nitido: "nítido",
  nitida: "nítida",
  timido: "tímido",
  umido: "úmido",
  acido: "ácido",
  lucido: "lúcido",
  palido: "pálido",
  estupido: "estúpido",
  sabado: "sábado",
  sabados: "sábados",
  especifico: "específico",
  especifica: "específica",
  especificos: "específicos",
  especificas: "específicas",
  cientifico: "científico",
  cientifica: "científica",
  magnifico: "magnífico",
  pacifico: "pacífico",
  tipico: "típico",
  tipica: "típica",
  topico: "tópico",
  topicos: "tópicos",
  dialogo: "diálogo",
  dialogos: "diálogos",
  catalogo: "catálogo",
  analogo: "análogo",
  psicologo: "psicólogo",
  biologo: "biólogo",
  medico: "médico",
  medica: "médica",
  medicos: "médicos",
  classico: "clássico",
  classica: "clássica",
  plastico: "plástico",
  elastico: "elástico",
  fantastico: "fantástico",
  diagnostico: "diagnóstico",
  prognostico: "prognóstico",
  eletrico: "elétrico",
  eletrica: "elétrica",
  autonomo: "autônomo",
  autonoma: "autônoma",
  anonimo: "anônimo",
  anonima: "anônima",
  sinonimo: "sinônimo",
  antonimo: "antônimo",
  fenomeno: "fenômeno",
  fenomenos: "fenômenos",
  estomago: "estômago",
  quilometro: "quilômetro",
  quilometros: "quilômetros",
  centimetro: "centímetro",
  milimetro: "milímetro",
  parametro: "parâmetro",
  parametros: "parâmetros",
  diametro: "diâmetro",
  perimetro: "perímetro",
  numerico: "numérico",
  numerica: "numérica",
  generico: "genérico",
  generica: "genérica",
  periferico: "periférico",
  teorico: "teórico",
  teorica: "teórica",
  categorico: "categórico",
  simbolico: "simbólico",
  simbolica: "simbólica",
  sincrono: "síncrono",
  assincrono: "assíncrono",
  poligono: "polígono",
  poligonos: "polígonos",
  triangulo: "triângulo",
  triangulos: "triângulos",
  retangulo: "retângulo",
  retangulos: "retângulos",
  angulo: "ângulo",
  angulos: "ângulos",
  circulo: "círculo",
  circulos: "círculos",
  calculo: "cálculo",
  calculos: "cálculos",
  formula: "fórmula",
  formulas: "fórmulas",
  celula: "célula",
  celulas: "células",
  molecula: "molécula",
  moleculas: "moléculas",
  particula: "partícula",
  particulas: "partículas",
  veiculo: "veículo",
  veiculos: "veículos",
  obstaculo: "obstáculo",
  obstaculos: "obstáculos",
  vinculo: "vínculo",
  vinculos: "vínculos",
  musculo: "músculo",
  musculos: "músculos",
  oculos: "óculos",
  seculo: "século",
  seculos: "séculos",
  rotulo: "rótulo",
  rotulos: "rótulos",
  simbolo: "símbolo",
  simbolos: "símbolos",
  multiplo: "múltiplo",
  multipla: "múltipla",
  multiplos: "múltiplos",
  multiplas: "múltiplas",
  fabrica: "fábrica",
  fabricas: "fábricas",
  maquina: "máquina",
  maquinas: "máquinas",
  lamina: "lâmina",
  lampada: "lâmpada",
  lampadas: "lâmpadas",
  lagrima: "lágrima",
  clinica: "clínica",
  cronica: "crônica",
  silaba: "sílaba",
  silabas: "sílabas",
  estatistica: "estatística",
  estatisticas: "estatísticas",
  caracteristica: "característica",
  caracteristicas: "características",
  linguistica: "linguística",
  heuristica: "heurística",
  heuristicas: "heurísticas",
  logistica: "logística",
  estrategia: "estratégia",
  estrategias: "estratégias",
  estrategico: "estratégico",
  tragedia: "tragédia",
  comedia: "comédia",
  medio: "médio",
  medios: "médios",
  previo: "prévio",
  previa: "prévia",
  obvio: "óbvio",
  obvia: "óbvia",
  serio: "sério",
  materia: "matéria",
  materias: "matérias",
  ferias: "férias",
  bacteria: "bactéria",
  bacterias: "bactérias",
  predio: "prédio",
  predios: "prédios",
  patio: "pátio",
  sitio: "sítio",
  municipio: "município",
  principio: "princípio",
  principios: "princípios",
  dominio: "domínio",
  dominios: "domínios",
  condominio: "condomínio",
  patrimonio: "patrimônio",
  raciocinio: "raciocínio",
  genio: "gênio",
  premio: "prêmio",
  premios: "prêmios",
  tedio: "tédio",
  remedio: "remédio",
  remedios: "remédios",
  odio: "ódio",
  episodio: "episódio",
  episodios: "episódios",
  estadio: "estádio",
  podio: "pódio",
  oxigenio: "oxigênio",
  hidrogenio: "hidrogênio",
  nitrogenio: "nitrogênio",
  silicio: "silício",
  litio: "lítio",
  calcio: "cálcio",
  galaxia: "galáxia",
  orbita: "órbita",
  satelite: "satélite",
  satelites: "satélites",
  optica: "óptica",
  acustica: "acústica",
  quantico: "quântico",
  quantica: "quântica",
  equilibrio: "equilíbrio",
  cerebro: "cérebro",
  figado: "fígado",
  cranio: "crânio",
  torax: "tórax",
  onibus: "ônibus",
  taxi: "táxi",
  transito: "trânsito",
  semaforo: "semáforo",
  excecao: "exceção",
  excecoes: "exceções",
  recursao: "recursão",
  versao: "versão",
  versoes: "versões",
  decisao: "decisão",
  decisoes: "decisões",
  revisao: "revisão",
  revisoes: "revisões",
  previsao: "previsão",
  previsoes: "previsões",
  supervisao: "supervisão",
  televisao: "televisão",
  visao: "visão",
  visoes: "visões",
  divisao: "divisão",
  divisoes: "divisões",
  precisao: "precisão",
  colisao: "colisão",
  colisoes: "colisões",
  prisao: "prisão",
  sessao: "sessão",
  sessoes: "sessões",
  pressao: "pressão",
  compressoes: "compressões",
  compressao: "compressão",
  descompressao: "descompressão",
  expressao: "expressão",
  expressoes: "expressões",
  impressao: "impressão",
  impressoes: "impressões",
  depressao: "depressão",
  permissao: "permissão",
  permissoes: "permissões",
  comissao: "comissão",
  missao: "missão",
  missoes: "missões",
  emissao: "emissão",
  omissao: "omissão",
  submissao: "submissão",
  transmissao: "transmissão",
  admissao: "admissão",
  demissao: "demissão",
  profissao: "profissão",
  profissoes: "profissões",
  discussao: "discussão",
  discussoes: "discussões",
  repercussao: "repercussão",
  progressao: "progressão",
  regressao: "regressão",
  sucessao: "sucessão",
  recessao: "recessão",
  concessao: "concessão",
  obsessao: "obsessão",
  extensao: "extensão",
  extensoes: "extensões",
  dimensao: "dimensão",
  dimensoes: "dimensões",
  expansao: "expansão",
  compreensao: "compreensão",
  apreensao: "apreensão",
  suspensao: "suspensão",
  tensao: "tensão",
  tensoes: "tensões",
  conversao: "conversão",
  conversoes: "conversões",
  inversao: "inversão",
  diversao: "diversão",
  imersao: "imersão",
  dispersao: "dispersão",
  fusao: "fusão",
  fissao: "fissão",
  confusao: "confusão",
  difusao: "difusão",
  ilusao: "ilusão",
  conclusao: "conclusão",
  conclusoes: "conclusões",
  inclusao: "inclusão",
  exclusao: "exclusão",
  invasao: "invasão",
  evasao: "evasão",
  adesao: "adesão",
  coesao: "coesão",
  lesao: "lesão",
  erosao: "erosão",
  explosao: "explosão",
  explosoes: "explosões",
  // Common PT typos (non-accent)
  excessao: "exceção",
  exessao: "exceção",
  conserteza: "com certeza",
  derrepente: "de repente",
  poruqe: "porque",
  porqeu: "porque",
  porqe: "porque",
  tambme: "também",
  tamebm: "também",
  tamem: "também",
  naum: "não",
  voceh: "você",
  agroa: "agora",
  qunado: "quando",
  qaundo: "quando",
  arquvio: "arquivo",
  arquvios: "arquivos",
  consgui: "consegui",
  consgeuir: "conseguir",
  consegir: "conseguir",
  exmplo: "exemplo",
  probelma: "problema",
  probelmas: "problemas",
  poblema: "problema",
  poblemas: "problemas",
  dificl: "difícil",
  facl: "fácil",
  posivel: "possível",
  imposivel: "impossível",
  necssario: "necessário",
  necesario: "necessário",
  mensgem: "mensagem",
  mesagem: "mensagem",
  algoritimo: "algoritmo",
  algoritimos: "algoritmos",
  calenadrio: "calendário",
  pagian: "página",
  tituo: "título",
  codgio: "código",
  funcoa: "função",
  solucoa: "solução",
  explicacoa: "explicação",
  configuracoa: "configuração",
  opcoa: "opção",
  versoa: "versão",
  questoa: "questão",
  decisoa: "decisão",
  revisoa: "revisão",
  sessoa: "sessão",
  padroa: "padrão",
  botoa: "botão",
  entoa: "então",
  algeum: "alguém",
  ningeum: "ninguém",
  digitnado: "digitando",
  escrevnedo: "escrevendo",
  funciando: "funcionando",
  funcinando: "funcionando",
  tneto: "tento",
  tnetando: "tentando",
  consgue: "consegue",
  consgo: "consigo",
};

// Context-gated Portuguese words: valid in English or short prefixes, so only suggest in Portuguese context
// (and for <= 2 char words, only after a word boundary).
const PT_CONTEXT_GATED: Record<string, { to: string; afterBoundaryOnly?: boolean }> = {
  ta: { to: "tá", afterBoundaryOnly: true },
  to: { to: "tô", afterBoundaryOnly: true },
  ja: { to: "já", afterBoundaryOnly: true },
  so: { to: "só", afterBoundaryOnly: true },
  la: { to: "lá", afterBoundaryOnly: true },
  ne: { to: "né", afterBoundaryOnly: true },
  pe: { to: "pé", afterBoundaryOnly: true },
  po: { to: "pô", afterBoundaryOnly: true },
  eh: { to: "é", afterBoundaryOnly: true },
  ha: { to: "há", afterBoundaryOnly: true },
  ate: { to: "até", afterBoundaryOnly: true },
  sera: { to: "será", afterBoundaryOnly: true },
  video: { to: "vídeo" },
  videos: { to: "vídeos" },
  audio: { to: "áudio" },
  audios: { to: "áudios" },
  area: { to: "área" },
  areas: { to: "áreas" },
  camera: { to: "câmera" },
  cameras: { to: "câmeras" },
  radio: { to: "rádio" },
  radios: { to: "rádios" },
  cafe: { to: "café" },
  cafes: { to: "cafés" },
  sofa: { to: "sofá" },
  bebe: { to: "bebê" },
  media: { to: "média" },
  medias: { to: "médias" },
  bonus: { to: "bônus" },
  tenis: { to: "tênis" },
  lapis: { to: "lápis" },
  virus: { to: "vírus" },
  album: { to: "álbum" },
  forum: { to: "fórum" },
  hifen: { to: "hífen" },
  polen: { to: "pólen" },
  gluten: { to: "glúten" },
};

// Left-word triggers for ambiguous PT homographs "e" -> "é" and "esta" -> "está" (after boundary only).
const PT_E_PREV = new Set([
  "isso", "esse", "essa", "isto", "ele", "ela", "nao", "não", "ja", "já", "qual", "quem",
  "onde", "aqui", "ali", "tudo", "nada", "que", "tambem", "também", "ainda", "sempre", "nunca",
]);
const PT_ESTA_PREV = new Set([
  "nao", "não", "ja", "já", "ainda", "ele", "ela", "voce", "você", "tudo", "como", "onde",
  "quem", "que", "aqui", "ali", "isso", "agora", "tambem", "também",
]);

// ---------------------------------------------------------------- PT morphological diacritic rules

// Exceptions where a suffix rule must NOT apply (valid unaccented PT words or English loanwords).
const PT_MORPH_EXCEPT = new Set([
  "cao", "pao", "mao", "chao", "nao", "sao", "tao", "vao", "dao",
  "nivel", "papel", "hotel", "motel", "pastel", "painel", "anel", "mel", "ceu", "fel", "gel",
  "pincel", "coronel", "quartel", "carrossel", "cordel", "fiel", "infiel", "cruel", "duel",
  "bateria", "galeria", "livraria", "padaria", "categoria", "teoria", "maioria", "minoria",
  "melhoria", "alegria", "energia", "seria", "teria", "faria", "veria", "daria", "saberia",
  "poderia", "deveria", "queria", "diria", "traria", "viria", "poria", "estaria", "ficaria",
  "passaria", "entraria", "sairia", "abriria", "fecharia", "mudaria", "criaria", "usaria",
  "gostaria", "precisaria", "funcionaria", "ajudaria", "mostraria", "deixaria", "levaria",
  "maria", "valeria", "vitoria", "historia", "memoria", "gloria", "materia", "ferias",
  "escola", "bola", "cola", "mola", "sola", "viola", "sacola", "pistola", "cebola",
  "ciencia", "paciencia", "experiencia",
]);

function restorePortugueseMorphology(low: string): string | null {
  if (low.length < 5 || hasDiacritics(low) || EN_AND_TECH_ALLOW.has(low) || PT_MORPH_EXCEPT.has(low)) {
    return null;
  }
  // ...cao / ...coes -> ...ção / ...ções (e.g. acentuacao, configuracao, implementacoes)
  if (/^[a-z]{2,}cao$/.test(low)) {
    return low.slice(0, -3) + "ção";
  }
  if (/^[a-z]{2,}coes$/.test(low)) {
    return low.slice(0, -4) + "ções";
  }
  // ...avel / ...aveis / ...ivel / ...iveis -> ...ável / ...áveis / ...ível / ...íveis
  if (/^[a-z]{3,}avel$/.test(low)) {
    return low.slice(0, -4) + "ável";
  }
  if (/^[a-z]{3,}aveis$/.test(low)) {
    return low.slice(0, -5) + "áveis";
  }
  if (/^[a-z]{3,}ivel$/.test(low)) {
    return low.slice(0, -4) + "ível";
  }
  if (/^[a-z]{3,}iveis$/.test(low)) {
    return low.slice(0, -5) + "íveis";
  }
  // ...ancia(s) / ...encia(s) -> ...ância(s) / ...ência(s)
  if (/^[a-z]{3,}ancias?$/.test(low)) {
    return low.replace(/ancia(s?)$/, "ância$1");
  }
  if (/^[a-z]{3,}encias?$/.test(low)) {
    return low.replace(/encia(s?)$/, "ência$1");
  }
  // ...ario(s) / ...aria(s) (exclude -aria verb conditionals by checking common nominal stems via length & pattern:
  // only -ario/-arios/-orio/-orios/-oria/-orias unambiguously; -aria is often conditional verb!)
  if (/^[a-z]{3,}arios?$/.test(low)) {
    return low.replace(/ario(s?)$/, "ário$1");
  }
  if (/^[a-z]{3,}orios?$/.test(low)) {
    return low.replace(/orio(s?)$/, "ório$1");
  }
  if (/^[a-z]{3,}orias?$/.test(low)) {
    return low.replace(/oria(s?)$/, "ória$1");
  }
  // ...atico(a)(s), ...etico(a)(s), ...itico(a)(s), ...ogico(a)(s), ...afico(a)(s), ...onico(a)(s), ...omico(a)(s), ...etrico(a)(s)
  if (/^[a-z]{3,}atic[oa]s?$/.test(low)) return low.replace(/atic([oa]s?)$/, "átic$1");
  if (/^[a-z]{3,}etic[oa]s?$/.test(low)) return low.replace(/etic([oa]s?)$/, "étic$1");
  if (/^[a-z]{3,}itic[oa]s?$/.test(low)) return low.replace(/itic([oa]s?)$/, "ític$1");
  if (/^[a-z]{3,}ogic[oa]s?$/.test(low)) return low.replace(/ogic([oa]s?)$/, "ógic$1");
  if (/^[a-z]{3,}afic[oa]s?$/.test(low)) return low.replace(/afic([oa]s?)$/, "áfic$1");
  if (/^[a-z]{3,}onic[oa]s?$/.test(low)) return low.replace(/onic([oa]s?)$/, "ônic$1");
  if (/^[a-z]{3,}omic[oa]s?$/.test(low)) return low.replace(/omic([oa]s?)$/, "ômic$1");
  if (/^[a-z]{3,}etric[oa]s?$/.test(low)) return low.replace(/etric([oa]s?)$/, "étric$1");
  return null;
}

// ---------------------------------------------------------------- English typos & contractions

const EN_CONTRACTIONS: Record<string, string> = {
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  cant: "can't",
  wont: "won't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  wouldnt: "wouldn't",
  couldnt: "couldn't",
  shouldnt: "shouldn't",
  thats: "that's",
  whats: "what's",
  theres: "there's",
  heres: "here's",
  youre: "you're",
  theyre: "they're",
  weve: "we've",
  youve: "you've",
  theyve: "they've",
  ive: "I've",
  im: "I'm",
};

const EN_TYPOS: Record<string, string> = {
  teh: "the",
  hte: "the",
  adn: "and",
  nad: "and",
  taht: "that",
  tath: "that",
  thsi: "this",
  htis: "this",
  wiht: "with",
  wtih: "with",
  whne: "when",
  whre: "where",
  waht: "what",
  wich: "which",
  whcih: "which",
  thier: "their",
  recieve: "receive",
  recieved: "received",
  recieving: "receiving",
  beleive: "believe",
  acheive: "achieve",
  seperate: "separate",
  seperated: "separated",
  definately: "definitely",
  definitly: "definitely",
  becuase: "because",
  becasue: "because",
  beacuse: "because",
  occured: "occurred",
  occurence: "occurrence",
  occassion: "occasion",
  untill: "until",
  freind: "friend",
  wierd: "weird",
  accomodate: "accommodate",
  adress: "address",
  apparantly: "apparently",
  arguement: "argument",
  begining: "beginning",
  buisness: "business",
  calender: "calendar",
  catagory: "category",
  commitee: "committee",
  completly: "completely",
  concious: "conscious",
  curiousity: "curiosity",
  decison: "decision",
  desribe: "describe",
  diferent: "different",
  diffrent: "different",
  disapear: "disappear",
  disapoint: "disappoint",
  embarass: "embarrass",
  enviroment: "environment",
  existance: "existence",
  explaination: "explanation",
  familar: "familiar",
  finaly: "finally",
  foriegn: "foreign",
  fourty: "forty",
  foward: "forward",
  goverment: "government",
  grammer: "grammar",
  gaurd: "guard",
  happend: "happened",
  immediatly: "immediately",
  independant: "independent",
  intresting: "interesting",
  knowlege: "knowledge",
  libary: "library",
  lisence: "license",
  maintainance: "maintenance",
  managment: "management",
  millenium: "millennium",
  miniscule: "minuscule",
  mispell: "misspell",
  neccessary: "necessary",
  necesary: "necessary",
  noticable: "noticeable",
  omision: "omission",
  orignal: "original",
  parrallel: "parallel",
  particulary: "particularly",
  peice: "piece",
  percieve: "perceive",
  perfomance: "performance",
  permanant: "permanent",
  persistant: "persistent",
  posession: "possession",
  preceed: "precede",
  presance: "presence",
  privelege: "privilege",
  probaly: "probably",
  probly: "probably",
  proccess: "process",
  profesional: "professional",
  progam: "program",
  promiss: "promise",
  pronounciation: "pronunciation",
  publically: "publicly",
  realy: "really",
  recomend: "recommend",
  refered: "referred",
  refrence: "reference",
  relevent: "relevant",
  rember: "remember",
  remeber: "remember",
  repitition: "repetition",
  resistence: "resistance",
  responsability: "responsibility",
  restaraunt: "restaurant",
  rythm: "rhythm",
  schedual: "schedule",
  sensative: "sensitive",
  sentance: "sentence",
  similiar: "similar",
  sincerly: "sincerely",
  speach: "speech",
  strenght: "strength",
  succesful: "successful",
  sucess: "success",
  sucessful: "successful",
  suprise: "surprise",
  temperture: "temperature",
  tendancy: "tendency",
  threshhold: "threshold",
  tommorow: "tomorrow",
  tomorow: "tomorrow",
  tounge: "tongue",
  truely: "truly",
  unfortunatly: "unfortunately",
  unnecesary: "unnecessary",
  usefull: "useful",
  vaccum: "vacuum",
  visable: "visible",
  wether: "whether",
  writting: "writing",
  lenght: "length",
  widht: "width",
  heigth: "height",
  funtion: "function",
  retrun: "return",
  improt: "import",
  exprot: "export",
  componet: "component",
  compoent: "component",
  documnet: "document",
  paramter: "parameter",
  varible: "variable",
  variabel: "variable",
  langauge: "language",
  languge: "language",
  mesage: "message",
  messge: "message",
  sugestion: "suggestion",
  suggstion: "suggestion",
  corection: "correction",
  correcton: "correction",
  speling: "spelling",
  keybord: "keyboard",
  scroling: "scrolling",
  clikcing: "clicking",
  buton: "button",
  windwo: "window",
  screne: "screen",
  sidebra: "sidebar",
  foldre: "folder",
  titel: "title",
  changse: "changes",
  chagne: "change",
  udate: "update",
  upadte: "update",
  delte: "delete",
  craete: "create",
  ceate: "create",
  renmae: "rename",
  opne: "open",
  clsoe: "close",
  svae: "save",
  shwo: "show",
  hdie: "hide",
  alwyas: "always",
  nevver: "never",
  jsut: "just",
  abotu: "about",
  baout: "about",
  shoudl: "should",
  woudl: "would",
  coudl: "could",
  thnik: "think",
  konw: "know",
  kwno: "know",
  wnat: "want",
  nede: "need",
  maek: "make",
  wrok: "work",
  wrko: "work",
  tiem: "time",
  peopel: "people",
  poeple: "people",
  fomr: "form",
};

// ---------------------------------------------------------------- Fuzzy distance-1 fallback (transpositions & single edits)

const PT_CORE_VOCAB = [
  "agora", "ainda", "alguma", "algumas", "alguns", "amanhã", "antes", "apenas", "aparece",
  "aparecer", "arquivo", "arquivos", "assim", "através", "atualizar", "botão", "caminho",
  "clicar", "código", "colocar", "começar", "comigo", "conseguir", "consegui", "conseguindo",
  "consertar", "continuar", "corretor", "corrigir", "criando", "criar", "depois", "diferente",
  "difícil", "digitar", "digitando", "direito", "dúvida", "enquanto", "então", "entender",
  "escrever", "escrevendo", "esconder", "espaço", "especialmente", "esquerdo", "estava",
  "exemplo", "explicar", "fácil", "fazendo", "fazer", "fechar", "ficar", "funciona",
  "funcionando", "funcionar", "função", "gostaria", "horário", "importante", "inglês",
  "janela", "língua", "melhor", "mensagem", "mesmo", "misturar", "mostrar", "mudando",
  "mudar", "muito", "necessário", "nenhum", "ninguém", "normal", "número", "obrigado",
  "opção", "outro", "outra", "padrão", "página", "palavra", "palavras", "parece", "pasta",
  "perdendo", "perder", "pessoa", "pessoas", "poderia", "porque", "português", "possível",
  "precisa", "preciso", "primeiro", "problema", "problemas", "próprio", "próximo", "quando",
  "quanto", "quero", "questão", "rápido", "realmente", "renomear", "resolver", "resposta",
  "salvar", "scrollar", "segundo", "sempre", "seria", "sessão", "sistema", "sobre", "solução",
  "sugestão", "sugestões", "também", "tempo", "tentando", "tentar", "título", "trabalhar",
  "último", "único", "usando", "usuário", "verdade", "versão", "vezes", "voltar",
];

const EN_CORE_VOCAB = [
  "about", "accept", "actually", "after", "again", "always", "another", "answer", "around",
  "because", "before", "between", "browser", "button", "cannot", "change", "changes", "check",
  "click", "clicking", "close", "color", "column", "command", "commit", "component", "composer",
  "config", "content", "correct", "correction", "could", "create", "current", "custom", "default",
  "delete", "demand", "desktop", "different", "direct", "display", "document", "drawer", "editor",
  "element", "enable", "english", "enough", "error", "escape", "every", "example", "feature",
  "filter", "first", "fixed", "flyout", "focus", "folder", "format", "frame", "function",
  "header", "height", "hidden", "hover", "ignore", "image", "import", "index", "inline", "input",
  "install", "instead", "interface", "issue", "keyboard", "language", "layout", "length", "level",
  "library", "light", "little", "local", "maybe", "memory", "message", "method", "middle",
  "mobile", "model", "module", "mouse", "never", "normal", "notebook", "nothing", "number",
  "object", "offline", "online", "option", "order", "other", "outside", "overflow", "package",
  "panel", "parent", "parse", "paste", "patch", "pattern", "people", "pinned", "place", "please",
  "plugin", "point", "pointer", "popover", "portal", "position", "possible", "prefer", "press",
  "pretty", "prevent", "print", "private", "probably", "problem", "process", "profile", "program", "programming",
  "project", "prompt", "public", "query", "question", "quick", "rather", "really", "reason",
  "receive", "recent", "record", "refresh", "release", "reload", "remember", "remote", "remove",
  "rename", "render", "replace", "reply", "report", "request", "reset", "resize", "resolve",
  "response", "restart", "restore", "result", "return", "review", "right", "route", "running",
  "screen", "script", "scroll", "scrolling", "search", "second", "section", "select", "server",
  "session", "setting", "settings", "shadow", "share", "sheet", "shift", "shortcut", "should",
  "sidebar", "simple", "single", "slider", "smooth", "socket", "solution", "something", "source",
  "space", "special", "specific", "spell", "spelling", "split", "start", "state", "static",
  "status", "sticky", "still", "storage", "stream", "string", "style", "submit", "suggest",
  "suggestion", "suggestions", "summary", "support", "switch", "symbol", "system", "table",
  "target", "template", "testing", "thanks", "their", "theme", "there", "these", "thing", "think",
  "those", "though", "thread", "through", "title", "today", "toggle", "token", "tomorrow", "toolbar",
  "tooltip", "total", "touch", "track", "trigger", "trying", "typing", "under", "unpinned",
  "until", "update", "upload", "using", "value", "variable", "version", "video", "viewport",
  "visible", "visual", "watch", "website", "weight", "welcome", "whenever", "where", "whether",
  "which", "while", "white", "whole", "widget", "width", "window", "without", "worker", "working",
  "world", "would", "write", "writing", "wrong",
];

// Fast valid-word set so we never fuzzy-correct an already valid word.
const VALID_WORDS = new Set<string>([
  ...EN_AND_TECH_ALLOW,
  ...PT_SIGNALS,
  ...PT_CORE_VOCAB,
  ...PT_CORE_VOCAB.map(stripDiacritics),
  ...EN_CORE_VOCAB,
  ...Object.values(PT_DIACRITIC_EXACT),
]);

/** Returns 1 if `a` and `b` are within Damerau-Levenshtein distance 1 (one transposition, sub, ins, del), else >1. */
function isEditDistanceOne(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (a === b) return false;

  if (la === lb) {
    let diff = -1;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        if (diff === -1) {
          diff = i;
        } else {
          // Adjacent transposition check
          if (i === diff + 1 && a[diff] === b[i] && a[i] === b[diff]) {
            for (let j = i + 1; j < la; j++) if (a[j] !== b[j]) return false;
            return true;
          }
          return false;
        }
      }
    }
    return diff !== -1;
  }

  // Insertion / deletion of 1 char
  const [short, long] = la < lb ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) {
      i++;
      j++;
    } else {
      if (skipped) return false;
      skipped = true;
      j++;
    }
  }
  return true;
}

function isAdjacentTransposition(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i >= a.length - 1) return false;
  if (a[i] !== b[i + 1] || a[i + 1] !== b[i]) return false;
  for (let j = i + 2; j < a.length; j++) if (a[j] !== b[j]) return false;
  return true;
}

// ---------------------------------------------------------------- Context & safety guards

export function isInsideCodeOrSpecial(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start);
  const fences = before.match(/```/g);
  if (fences && fences.length % 2 === 1) return true;

  const lastFence = before.lastIndexOf("```");
  const tail = lastFence >= 0 ? before.slice(lastFence + 3) : before;
  const ticks = tail.match(/`/g);
  if (ticks && ticks.length % 2 === 1) return true;

  if (start === 1 && text[0] === "/") return true;
  if (start >= 2 && text[start - 1] === "/" && text[start - 2] === "\n") return true;

  const prevChar = start > 0 ? text[start - 1] : "";
  const nextChar = end < text.length ? text[end] : "";
  if (/[/@#_\\]/.test(prevChar) || /\p{N}/u.test(prevChar)) return true;
  if (/[_\\/@]/.test(nextChar) || /\p{N}/u.test(nextChar)) return true;

  if (prevChar === "-" || (nextChar === "-" && WORD_CHAR_RE.test(text[end + 1] ?? ""))) return true;
  if (prevChar === "." && start >= 2 && /[a-zA-Z0-9]/.test(text[start - 2])) return true;
  if (nextChar === "." && end + 1 < text.length && /[a-zA-Z0-9]/.test(text[end + 1])) return true;

  // Inside an address: only the unbroken run of characters before the word can hold one.
  let from = start;
  while (from > 0 && !/\s/.test(text[from - 1])) from--;
  const run = text.slice(from, start);
  return /(?:https?|ftp|file):\/\//i.test(run) || /^www\./i.test(run);
}

function detectLocalLang(text: string, start: number, end: number): { lang: CorrectionLang | "mixed"; ptScore: number; enScore: number } {
  const beforeWords = (text.slice(Math.max(0, start - 160), start).toLowerCase().match(/[\p{L}']+/gu) ?? []).slice(-6);
  const afterWords = (text.slice(end, Math.min(text.length, end + 120)).toLowerCase().match(/[\p{L}']+/gu) ?? []).slice(0, 4);
  let ptScore = 0;
  let enScore = 0;

  const scoreWord = (w: string, weight: number) => {
    const clean = w.replace(/^'+|'+$/g, "");
    if (!clean) return;
    if (hasDiacritics(clean)) ptScore += weight * 2;
    const isPt = PT_SIGNALS.has(clean);
    const isEn = EN_SIGNALS.has(clean);
    if (isPt && !isEn) ptScore += weight;
    else if (isEn && !isPt) enScore += weight;
  };

  // Closer words carry much higher weight so code-switching mid-sentence works smoothly.
  for (let i = 0; i < beforeWords.length; i++) {
    const dist = beforeWords.length - i; // 1 = immediately preceding word
    scoreWord(beforeWords[i], dist <= 2 ? 3 : dist <= 4 ? 2 : 1);
  }
  for (let i = 0; i < afterWords.length; i++) {
    const dist = i + 1;
    scoreWord(afterWords[i], dist <= 2 ? 3 : 1);
  }

  if (ptScore > enScore) return { lang: "pt", ptScore, enScore };
  if (enScore > ptScore) return { lang: "en", ptScore, enScore };
  return { lang: "mixed", ptScore, enScore };
}

interface WordSpan {
  start: number;
  end: number;
  word: string;
  afterBoundary: boolean;
}

export const WORD_CHAR_RE = /[\p{L}\p{M}']/u;
export const SPELL_BOUNDARY_RE = /[ \t,.;:!?)\]”"…]/;

export function extractTargetWord(text: string, caret: number): WordSpan | null {
  const c = Math.max(0, Math.min(caret, text.length));
  let end = c;
  while (end > 0 && SPELL_BOUNDARY_RE.test(text[end - 1])) end--;
  if (!end || !WORD_CHAR_RE.test(text[end - 1])) return null;
  let start = end;
  while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) start--;
  if (end === c) {
    while (end < text.length && WORD_CHAR_RE.test(text[end])) end++;
  }
  const afterBoundary = end < text.length && (SPELL_BOUNDARY_RE.test(text[end]) || text[end] === "\n");
  while (start < end && text[start] === "'") start++;
  while (end > start && text[end - 1] === "'") end--;
  return start < end ? { start, end, word: text.slice(start, end), afterBoundary } : null;
}

/** Keep the last completed word eligible while the next word is being typed at the end of the draft. */
export function completedSpellText(text: string, caret: number): string {
  if (caret !== text.length) return "";
  let end = caret;
  while (end > 0 && WORD_CHAR_RE.test(text[end - 1])) end--;
  return end > 0 && /[ \t]/.test(text[end - 1]) ? text.slice(0, end) : "";
}

export function isCorrectionStillAligned(correction: ComposerCorrection, text: string, caret: number): boolean {
  const { start, end, original } = correction;
  if (start < 0 || end > text.length || start >= end || text.slice(start, end) !== original) return false;
  if (caret < start || caret > text.length || (start > 0 && WORD_CHAR_RE.test(text[start - 1]) && text[start - 1] !== "'")) return false;
  if (end < text.length && WORD_CHAR_RE.test(text[end]) && text[end] !== "'") return false;
  if (isInsideCodeOrSpecial(text, start, end)) return false;
  if (caret <= end) return true;
  for (let i = end; i < caret; i++) {
    if (!SPELL_BOUNDARY_RE.test(text[i]) && !(i === end && text[i] === "'")) return false;
  }
  return true;
}

/** A long word missing an internal letter is unlikely to be an unfinished prefix. */
export function isMissingInternalLetter(typed: string, candidate: string): boolean {
  return typed.length >= 7 && candidate.length === typed.length + 1 &&
    !candidate.startsWith(typed) && !candidate.endsWith(typed);
}

// ---------------------------------------------------------------- Public API

/**
 * Computes a single high-confidence bilingual spelling or diacritic correction
 * for the active word at `caret`. Returns `null` when no suggestion applies.
 */
export function findComposerCorrection(
  text: string,
  caret: number,
  dismissed?: ReadonlySet<string>,
): ComposerCorrection | null {
  if (!text || caret <= 0) return null;
  const span = extractTargetWord(text, caret);
  if (!span) return null;

  const { start, end, word, afterBoundary } = span;
  // Ignore camelCase / PascalCase-mid-word / internal apostrophes (already contracted) / digits.
  if (/[a-z][A-Z]/.test(word) || word.includes("'")) return null;
  if (isInsideCodeOrSpecial(text, start, end)) return null;

  const low = word.toLowerCase();
  if (dismissed?.has(low)) return null;

  const prevWords = text.slice(Math.max(0, start - 60), start).toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const prevWord = prevWords[prevWords.length - 1] ?? "";
  const ctx = detectLocalLang(text, start, end);

  // 1. Phrase-gated Portuguese homographs (only after space/punctuation so typing "e..." never flashes).
  if (afterBoundary) {
    if (low === "e" && PT_E_PREV.has(prevWord) && ctx.ptScore >= ctx.enScore) {
      return { start, end, original: word, suggestion: matchCase(word, "é"), lang: "pt", kind: "diacritic" };
    }
    if (low === "esta" && PT_ESTA_PREV.has(prevWord) && ctx.ptScore >= ctx.enScore) {
      return { start, end, original: word, suggestion: matchCase(word, "está"), lang: "pt", kind: "diacritic" };
    }
  }

  if (low.length < 2) return null;

  // 2. Unambiguous Portuguese diacritics & typos (works even mid-sentence when mixing EN + PT!).
  const ptExact = PT_DIACRITIC_EXACT[low];
  if (ptExact && ptExact !== low && !EN_AND_TECH_ALLOW.has(low)) {
    const isDiacriticOnly = stripDiacritics(ptExact) === low;
    return {
      start,
      end,
      original: word,
      suggestion: matchCase(word, ptExact),
      lang: "pt",
      kind: isDiacriticOnly ? "diacritic" : "typo",
    };
  }

  // 3. Context-gated Portuguese words (short prefixes like ta/to/ja/so/ate, and EN cognates like video/audio/area/camera).
  const ptGated = PT_CONTEXT_GATED[low];
  if (ptGated && (!ptGated.afterBoundaryOnly || afterBoundary)) {
    // Require clear Portuguese local context (or immediate PT determiner like "o video", "na area", "esse audio").
    const immediatePtPrev = new Set(["o", "a", "os", "as", "um", "uma", "no", "na", "nos", "nas", "do", "da", "dos", "das", "esse", "essa", "este", "esta", "meu", "minha", "seu", "sua", "pro", "pra", "de", "com", "sem", "eu", "vc", "voce", "você", "ele", "ela", "nao", "não", "ainda", "agora", "muito", "mais", "que", "quando", "onde", "como", "porque", "se", "mas", "entao", "então", "aqui", "ali"]);
    const strongPt = ctx.lang === "pt" || (ctx.ptScore > 0 && ctx.ptScore >= ctx.enScore && immediatePtPrev.has(prevWord));
    // Never turn uppercase "AI" or "SO" or "TO" into Portuguese words.
    const allCapsShort = word.length <= 3 && word === word.toUpperCase();
    if (strongPt && !allCapsShort) {
      return {
        start,
        end,
        original: word,
        suggestion: matchCase(word, ptGated.to),
        lang: "pt",
        kind: "diacritic",
      };
    }
  }

  // 4. English contractions: unambiguous ones (dont, doesnt, wont, thats, ...) work even in mixed PT/EN sentences;
  // short ones (im, ive) wait for a word boundary and English context.
  const enContr = EN_CONTRACTIONS[low];
  if (enContr) {
    const shortWait = low === "im" || low === "ive";
    if (!shortWait || (afterBoundary && ctx.enScore >= ctx.ptScore)) {
      return {
        start,
        end,
        original: word,
        suggestion: matchCase(word, enContr),
        lang: "en",
        kind: "contraction",
      };
    }
  }

  // 5. Unambiguous English typos (works even inside mixed PT/EN sentences!).
  const enTypo = EN_TYPOS[low];
  if (enTypo && !PT_SIGNALS.has(low)) {
    return {
      start,
      end,
      original: word,
      suggestion: matchCase(word, enTypo),
      lang: "en",
      kind: "typo",
    };
  }

  // 6. Morphological Portuguese diacritic restoration (-ção, -ções, -ível, -ável, -ância, -ência, -ário, -ório, -ático...).
  const ptMorph = restorePortugueseMorphology(low);
  if (ptMorph && ptMorph !== low) {
    return {
      start,
      end,
      original: word,
      suggestion: matchCase(word, ptMorph),
      lang: "pt",
      kind: "diacritic",
    };
  }

  // 7. Distance-1 fuzzy typo fallback, never on valid words or accented words.
  if (low.length >= 4 && !hasDiacritics(low) && !VALID_WORDS.has(low)) {
    const allowGeneralEdit = low.length >= 5 && afterBoundary;
    const matchList = (vocab: string[]) => {
      const hits: string[] = [];
      for (const candidate of vocab) {
        const plain = stripDiacritics(candidate);
        if (Math.abs(plain.length - low.length) > 1) continue;
        if (isAdjacentTransposition(low, plain)) {
          hits.push(candidate);
        } else if ((allowGeneralEdit || isMissingInternalLetter(low, plain)) && isEditDistanceOne(low, plain)) {
          hits.push(candidate);
        }
      }
      return hits;
    };

    const ptHits = matchList(PT_CORE_VOCAB);
    const enHits = matchList(EN_CORE_VOCAB);

    if (ctx.lang === "pt" && ptHits.length === 1) {
      return { start, end, original: word, suggestion: matchCase(word, ptHits[0]), lang: "pt", kind: "typo" };
    }
    if (ctx.lang === "en" && enHits.length === 1) {
      return { start, end, original: word, suggestion: matchCase(word, enHits[0]), lang: "en", kind: "typo" };
    }
    if (ptHits.length === 1 && enHits.length === 0) {
      return { start, end, original: word, suggestion: matchCase(word, ptHits[0]), lang: "pt", kind: "typo" };
    }
    if (enHits.length === 1 && ptHits.length === 0) {
      return { start, end, original: word, suggestion: matchCase(word, enHits[0]), lang: "en", kind: "typo" };
    }
  }

  return null;
}

/** Applies a correction to `text` and computes the updated caret offset. */
export function applyComposerCorrection(
  text: string,
  caret: number,
  correction: ComposerCorrection,
): { text: string; caret: number } {
  const next = text.slice(0, correction.start) + correction.suggestion + text.slice(correction.end);
  const delta = correction.suggestion.length - (correction.end - correction.start);
  const nextCaret = caret <= correction.end ? correction.start + correction.suggestion.length : caret + delta;
  return { text: next, caret: nextCaret };
}
