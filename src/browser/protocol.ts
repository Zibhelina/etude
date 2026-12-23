import type { Grade, Rating } from "../core/model.ts";
import type { SqlValue } from "../core/sql-types.ts";
import type { EtudeAuthPlugin } from "./native-chatgpt.ts";

export type CollectionState = "acquiring" | "active" | "blocked" | "releasing" | "released" | "failed";

export class BrowserCollectionLifecycleError extends Error {
  readonly state: CollectionState;
  constructor(state: CollectionState, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "BrowserCollectionLifecycleError";
    this.state = state;
  }
}

interface WorkerMethods {
  _boot(): { ms: number };
  _evals(): { entry: number; core: number };
  _flush(): void;
  _release(): boolean;
  _setEnv(name: string, value: string | null): { name: string; set: boolean };
  _media(file: string): boolean;
  _sql(query: string, ...params: SqlValue[]): Record<string, SqlValue>[];
  _backup(): Uint8Array;
  _restore(bytes: Uint8Array | ArrayBuffer): { media: number };
}

export type Cloneable =
  | string | number | bigint | boolean | null | undefined
  | Uint8Array | ArrayBuffer | Date | Blob
  | readonly Cloneable[] | { [key: string]: Cloneable };

// Keep the wire contract independent of Node globals in the web project. The lifecycle
// suite checks the tuples and response shapes against the engine in the Node project.
type Scope = {
  allowedCardIds?: number[]; deck?: string; query?: string; ahead?: boolean; placement?: string | boolean;
  warmup?: boolean; limit?: number; noNew?: boolean; order?: "retrievability";
};
type CardSummary = { cardId: number; itemId: string; type: string; deck: string; title: string };
type Card = CardSummary & {
  face: string; typeVersion: string; tags: string[]; source: string; state: number; seed: number;
  view: Record<string, unknown>; intervals: Record<Rating, string>;
  scheduler: { id: string; name: string; ratings: boolean; next: string | null };
  grader: string; showVerdict: boolean; fitScreen: boolean; audioAutoplay: boolean; maxAnswerSeconds: number;
  generated: boolean; asOf?: string; placement?: string; quickCheck?: boolean; progress?: unknown; market?: string;
};
type Counts = {
  new: number; learning: number; learningSoon: number; review: number; doneToday: number;
  nextDue: string | null; locked: number; credited: number; unlockWith?: string[];
};
type Changes = { created: number; updated: number; unchanged: number };
type StudyGrade = Grade & { selfReview?: true; noAi?: true };
type Graded = { grade: StudyGrade; key: Record<string, unknown> };
type Stats = {
  hasStudyHistory: boolean;
  cards: { total: number; new: number; learning: number; review: number; mature: number };
  retention: number | null; recall: number | null;
  trueRetention: { days: number; reviewed: number; passed: number; rate: number | null };
  days: { day: string; reviews: number; again: number; runs: number; ms: number }[];
  forecast: { day: string; due: number }[]; overdue: number;
  tags: { tag: string; cards: number; recall: number }[];
  tagTree: { tag: string; depth: number; direct: boolean; cards: number; seen: number; recall: number | null }[];
  decks: { deck: string; cards: number; new: number; learning: number; review: number; mature: number; seen: number; recall: number | null; due: number; scripted: number }[];
  today: { day: string; reviews: number; again: number; runs: number; ms: number; new: number };
  ratings: { again: number; hard: number; good: number; easy: number };
  verdicts: Record<Grade["verdict"], number>;
  streak: number; bestStreak: number;
  stability: { upTo: number | null; cards: number }[];
  recallBins: number[]; difficulty: number[]; curve: { days: number; recall: number }[];
  desiredRetention: number;
  hours: { hour: number; reviews: number; rated: number; passed: number }[];
  weeks: { reviews: number; reviewed: number; passed: number; ms: number; rate: number | null }[];
  window: { days: number; from: string; to: string };
  deadline: string | null; deadlineMargin: number; scheduler: string | null;
  schedulers: {
    id: string; name: string; kind: "fsrs" | "rated" | "drill"; decks: string[];
    cards: number; new: number; due: number; answers: number; rated: number; passed: number; passRate: number | null;
    groups: { label: string; bins: { key: string; cards: number }[]; other: number } | null;
  }[];
  practice: (CardSummary & {
    scheduler: string; sessions: number; days: { day: string; sessions: number }[];
    metrics: {
      key: string; label: string; unit: string; better: "higher" | "lower"; digits: number;
      first: number | null; last: number | null; best: number | null; mean: number | null;
      points: { at: string; value: number }[];
    }[];
  })[];
};

interface BrowserEngineMethods {
  importPack(pack: Cloneable, opts?: { dryRun?: boolean; ids?: Record<string, string> }): {
    presets: number; decks: number; schedulers: Changes; types: Changes; items: Changes; cardsCreated: number; tags: number; errors: string[];
    assets: Changes & { files: number; bytes: number; removed: number };
  };
  importAnki(source: string | Uint8Array, opts?: { dryRun?: boolean; scheduling?: boolean; deckPrefix?: string }): {
    format: "new" | "legacy"; dryRun: boolean; scheduling: boolean; types: Changes; presets: Changes;
    decks: number; items: Changes; cards: number; reviews: number; read: { notes: number; cards: number; reviews: number };
    media: { files: number; bytes: number }; skipped: { what: string; name: string; reason: string }[];
  };
  next(scope: Scope, opts?: { exclude?: number }): { card: Card | null; counts: Counts };
  submit(cardId: number, seed: number, answer: Cloneable, opts?: { noAi?: boolean; practice?: boolean; asOf?: string; placement?: string | boolean }): Graded & {
    wantsFeedback: boolean;
  } & ({ attemptId: null; retry: { hint: string; view: Record<string, unknown> } } | { attemptId: number; retry: null });
  rate(cardId: number, rating: Rating | 0, opts?: { attemptId?: number | null; durationMs?: number; practice?: boolean; at?: Date }): {
    reviewId: number; due: string; state: number; leech?: { action: "tag" | "suspend"; lapses: number };
  };
  watchList(scope: Scope): CardSummary[];
  watchCard(cardId: number, seed?: number): { card: Card; demo: { answer: Cloneable; grade: Grade | null } };
  watchGrade(cardId: number, seed: number, answer: Cloneable, opts?: { ai?: boolean }): Graded;
  storeMedia(name: string, data: Uint8Array, opts?: { dryRun?: boolean; attachment?: boolean }): {
    name: string; file: string; path: string; url: string; mime: string; kind: "image" | "audio" | "video" | "document";
    bytes: number; created: boolean; dryRun: boolean;
  };
  searchItems(query: string, opts?: { limit?: number; offset?: number; order?: string }): {
    total: number;
    rows: { id: string; type: string; deck: string; tags: string[]; title: string; source: string; cards: number; suspended: number; archived: boolean; generated: boolean; updated: string }[];
  };
  stats(scope?: Scope, days?: number): Stats;
}

const engineMethods = [
  "importPack", "importAnki", "next", "submit", "rate", "watchList", "watchCard",
  "watchGrade", "storeMedia", "searchItems", "stats",
] as const satisfies readonly (keyof BrowserEngineMethods)[];
const allowed = new Set<string>(engineMethods);
export function isBrowserEngineMethod(method: string): method is typeof engineMethods[number] {
  return allowed.has(method);
}

type Methods = WorkerMethods & Pick<BrowserEngineMethods, typeof engineMethods[number]>;
export type BrowserMethod = keyof Methods;
// An options variable can have extra properties that an object literal check would miss.
type WireArg<T> = unknown extends T ? Cloneable
  : T extends Uint8Array ? Uint8Array
  : T extends ArrayBuffer | Date | Blob ? T
  : T extends readonly Cloneable[] ? CheckedWire<T>
  : T extends object ? { [P in keyof T]: CheckedWire<T[P]> } & Record<string, Cloneable> : Exclude<T, symbol>;
export type WireArgs<A> = { [I in keyof A]: WireArg<A[I]> };
// Remove the broad numeric index signature before inspecting literal keys like [-1].
// Compare decimal digits against 2^32 - 2, keeping the first difference for equal lengths.
type ArrayKeys<T> = keyof { [K in keyof T as number extends K ? never : K]: unknown };
type WithinIndex<S extends string, Max extends string = "4294967294", Smaller extends boolean | null = null> =
  S extends `${infer D}${infer Rest}` ? Max extends `${infer M}${infer Limit}`
    ? WithinIndex<Rest, Limit, Smaller extends boolean ? Smaller : D extends M ? null
      : "0123456789" extends `${string}${D}${string}${M}${string}` ? true : false>
    : false
  : Max extends "" ? Smaller extends false ? false : true : true;
type InvalidIndex<K> = K extends string | number
  ? `${K}` extends "0" | (`${bigint}` & `${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}${string}`)
    ? WithinIndex<`${K}`> extends true ? never : K
    : K
  : K;
type ExtraArrayKeys<T> = InvalidIndex<Exclude<ArrayKeys<T>, Exclude<keyof unknown[], number>>>;
// Validate the inferred tuple too. Structural assignment to a plain array erases
// extra keys, even when the array is nested in an otherwise valid options object.
type CheckedWire<T> = Cloneable extends T ? T
  : T extends Uint8Array | ArrayBuffer | Date | Blob ? T
  : T extends readonly unknown[] ? ExtraArrayKeys<T> extends never
    ? { [I in keyof T]: CheckedWire<T[I]> } : never
  : T extends object ? { [P in keyof T]: CheckedWire<T[P]> } : T;
export type BrowserArgs<K extends BrowserMethod> = WireArgs<Parameters<Methods[K]>>;
export type CallArgs<A> = A & CheckedWire<A>;
export type BrowserResult<K extends BrowserMethod> = ReturnType<Methods[K]>;

// Full collection exports go through the dedicated backup action in Settings.
export interface BrowserCoreClient<Allowed extends BrowserMethod = Exclude<BrowserMethod, "_backup">> {
  call<M extends Allowed, A extends BrowserArgs<M>>(method: M, ...args: CallArgs<A>): Promise<BrowserResult<M>>;
  registerBeforeHandoff(flush: () => Promise<boolean | { ok: boolean }>, busy: () => boolean): () => void;
}
export type BrowserRequest = { [K in BrowserMethod]: { method: K; args: BrowserArgs<K> } }[BrowserMethod];
export type BrowserResponse<K extends BrowserMethod> = { id: number; ok: true; value: BrowserResult<K> } | Failure;

export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: ArrayBuffer | null;
}
type HttpHead = { status: number; headers: Record<string, string> };
export type HttpResult = HttpHead & ({ stream: true } | { body: ArrayBuffer });
export type NativeOps = {
  http: EtudeAuthPlugin["request"];
  "store.get": (args: { name: string }) => Promise<string | null>;
  "store.set": EtudeAuthPlugin["secureSet"];
  "login.listen": EtudeAuthPlugin["listen"];
  "login.next": EtudeAuthPlugin["next"];
  "login.open": EtudeAuthPlugin["open"];
  "login.finish": EtudeAuthPlugin["finish"];
};
type Failure = { id: number; ok: false; error: string };
export type WorkerRequest =
  | { hello: { native: boolean; platform: "web" | "ios" | "android"; automated: boolean } }
  | { cancel: number }
  | { nativeReply: number; ok: true; value: unknown }
  | { nativeReply: number; ok: false; error: string }
  | ({ id: number } & (BrowserRequest | { http: HttpRequest }))
  | { id: number; method: "_flush"; args: []; handoff: true };
export type WorkerResponse =
  | BrowserResponse<BrowserMethod>
  | { id: number; ok: true; value: HttpResult }
  | { id: number; chunk: Uint8Array }
  | { id: number; end: true }
  | { native: { nid: number; op: keyof NativeOps; args: unknown } };
