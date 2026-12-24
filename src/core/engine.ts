// The engine: one object that owns the database and every operation on it.
// The HTTP server and the CLI are thin layers over this class.
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, rmSync } from "node:fs";
import { importNotionZip, previewNotionZip, type NotionOptions } from "./notion-import.ts";
import { checkDoc, Notes } from "./notes.ts";
import type { ItemEdit, ItemEditBase } from "./item-edit.ts";
import { DatabaseStore } from "./database-store.ts";
import { CalendarStore } from "./calendar.ts";
import { pluginsFor } from "./plugins.ts";
import { Folders } from "./folders.ts";
import type { Agenda } from "./agenda.ts";
import { agendaToIcs } from "./ics.ts";
import { FolderFiles } from "./sync/folder-files.ts";
import { installShareGuard } from "./share/local.ts";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Db, type Row } from "./db.ts";
import { EtudeError } from "./errors.ts";
import {
  DEFAULT_PRESET,
  type CardRow,
  type CardTypeDef,
  type Deck,
  type SchedulerDef,
  type Grade,
  type Item,
  type Prepared,
  type Preset,
  type PresetConfig,
  type Rating,
  type Template,
  type Verdict,
} from "./model.ts";
import { initSandbox } from "./sandbox.ts";
import * as sched from "./scheduler.ts";
import type { ScriptAttempt } from "./schedulers.ts";
import type { AddAgentProfileOptions, LeftoverCard, LeftoverReport, StudyScope, StudyCard, WeightsSource, QueueResult, ResolvedHome } from "./engine-contracts.ts";
import type { Learner } from "./learner.ts";
import { Adaptive, type AdaptContext } from "./adaptive.ts";
import { Prereqs } from "./prereqs.ts";
import { deckParts, sameAuthor } from "./util.ts";
import type { Compiled } from "./query.ts";
import type { AcpAgentDef } from "./acp-agents.ts";
import type { AgentClips, AgentProfile, HarnessPresetId } from "./agent-profiles.ts";
import type { AiSettings, ChatProvider, GradingContext } from "./ai.ts";
import type { ChatGptEndpoints, ChatGptLoginOptions, ChatGptLogoutResult, ChatGptModel, ChatGptStatus } from "./chatgpt.ts";
import type { Theme } from "./themes.ts";
import type { AssetInfo } from "./assets.ts";
import { buildFeedback, marketDeckFor, sendFeedback, type FeedbackInput } from "./feedback.ts";
import { muted } from "./sync/log.ts";
import {
  applySettingsPatch,
  authorName,
  restoreSettingsFor,
  settingsDefaults,
  settingsForStorage,
  type Onboarding,
  type Settings,
  type SettingsPatch,
} from "./engine-settings.ts";
import { reconcileTelemetryPrivacy } from "./privacy-effects.ts";
import * as themes from "./engine-themes.ts";
import {
  addOcclusion as addOcclusionMedia,
  deleteUnusedMedia as deleteUnusedMediaFiles,
  importMedia as importMediaFile,
  mediaInUse as findMediaInUse,
  readMediaFile as readStoredMediaFile,
  storeMedia as storeMediaFile,
  unusedMedia as findUnusedMedia,
  type MediaHost,
} from "./engine-media.ts";
import { archiveSummary as computeArchiveSummary, computeLibraryStats, computeStats, type LibraryStats, type StatsHost } from "./engine-stats.ts";
import {
  exportPack as exportCollectionPack,
  importAnki as importAnkiPackage,
  importPack as importCollectionPack,
  paidContent as computePaidContent,
  type AssetDelta,
  type PackHost,
} from "./engine-packs.ts";
import type { DeckRead } from "./engine-config.ts";
import type { ItemInput } from "./engine-items.ts";
import type { StudyGrade } from "./engine-grading.ts";
import { ITEM_INDEX_VERSION } from "./engine-search.ts";
import * as profiles from "./engine-profiles.ts";
import * as aiAccess from "./engine-ai-access.ts";
import * as schedulers from "./engine-schedulers.ts";
import * as cardTypes from "./engine-types.ts";
import * as cardFaces from "./engine-faces.ts";
import * as decks from "./engine-decks.ts";
import * as config from "./engine-config.ts";
import * as items from "./engine-items.ts";
import * as search from "./engine-search.ts";
import { queueSource as readQueueSource, scopeWhere as studyScopeWhere, type QueueScope, type QueueSource, type QueueSourceHost } from "./queue-source.ts";
import * as studyQueue from "./engine-queue.ts";
import * as grading from "./engine-grading.ts";
import * as inbox from "./notifications.ts";
import * as reviews from "./engine-reviews.ts";
import * as reviewReplay from "./review-replay.ts";

export { EtudeError, deckIcon } from "./errors.ts";
export { itemTitle, plainLabel } from "./engine-labels.ts";
export {
  authorName,
  checkAiConsent,
  checkHiddenAuthors,
  checkTypePrefs,
  DEFAULT_SETTINGS,
  HIDDEN_AUTHOR_MAX,
  HIDDEN_AUTHORS_MAX,
  ONBOARDING_LEVELS,
  TYPE_PREF_KEY,
  TYPE_PREFS_MAX_BYTES,
  type Onboarding,
  type Settings,
} from "./engine-settings.ts";
export type { AssetDelta } from "./engine-packs.ts";
export { normDeck } from "./engine-config.ts";
export { normTag } from "./engine-items.ts";

/**
 * The collection is its owner's only: on a shared machine the default umask leaves files readable by everyone. The
 * database is 0600 (SQLite gives its -wal and -shm the database's mode), and the Etude home (keys, agent files) and the
 * media folder are 0700. Skipped on Windows, where these modes don't apply, and a no-op in the browser build.
 */
function keepPrivate(files: string[], dirs: string[]) {
  if (process.platform === "win32") return;
  for (const [list, mode] of [[files, 0o600], [dirs, 0o700]] as const) {
    for (const f of list) {
      try {
        if (existsSync(f)) chmodSync(f, mode);
      } catch {
        // Someone else's file, or a file system without modes: leave it.
      }
    }
  }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const BUILTIN_TYPES_DIR = join(ROOT, "types");
export const BUILTIN_SCHEDULERS_DIR = join(ROOT, "schedulers");

const now = () => new Date();
/** How long a deck tree is reused while the collection doesn't change: its counts move as cards come due. */
const DECK_TREE_MS = 30_000;
const iso = (d = now()) => d.toISOString();

export type { LeftoverCard, LeftoverReport, StudyScope, StudyCard, WeightsSource, OptimizeResult } from "./engine-contracts.ts";
export { deckParts };

export class Etude {
  readonly db: Db;
  readonly mediaDir: string;
  readonly path: string;
  /** Where per-install files live (ChatGPT credentials): `$ETUDE_HOME`, default `~/.etude`. */
  readonly home: string;
  private readonly adaptive: Adaptive;
  readonly databases = new DatabaseStore(this, checkDoc);
  private notesStore: Notes | null = null;
  /** Notes (beta): pages in a tree of their own. */
  get notes(): Notes {
    if (!this.notesStore) {
      const notes = new Notes(this.db);
      notes.mirrorDatabase = this.databases.mirror.bind(this.databases);
      // View-only shared folders refuse the user's writes, from the app, the CLI or an agent alike.
      installShareGuard(notes, this.db);
      // A preview or failed transaction may roll the schema back with the data.
      this.db.afterCommit(() => { this.notesStore = notes; }, Notes);
      return notes;
    }
    return this.notesStore;
  }
  previewNotionZip(bytes: Uint8Array) {
    return previewNotionZip(bytes);
  }
  importNotionZip(bytes: Uint8Array, options?: NotionOptions) {
    return importNotionZip(this, bytes, options);
  }
  private readonly inboxListeners = new Set<() => void>();

  onNotificationsChanged(listener: () => void) {
    this.inboxListeners.add(listener);
    return () => this.inboxListeners.delete(listener);
  }

  private changeInbox<T>(write: () => T): T {
    const result = write();
    this.db.afterCommit(() => {
      for (const listener of this.inboxListeners) listener();
    }, this.inboxListeners);
    return result;
  }

  sendNotification(input: inbox.NotificationInput, source: "app" | "cli" | "mcp" | "agent" = "app") {
    return this.changeInbox(() => inbox.sendNotification(this.db, input, source, randomUUID()));
  }

  listNotifications(query?: inbox.NotificationQuery) { return inbox.listNotifications(this.db, query); }
  unreadNotificationCount() { return inbox.unreadNotificationCount(this.db); }
  markNotificationRead(id: string) { return this.changeInbox(() => inbox.updateNotifications(this.db, "read", { id })); }
  markAllNotificationsRead() { return this.changeInbox(() => inbox.updateNotifications(this.db, "read", "all")); }
  dismissNotification(id: string) { return this.changeInbox(() => inbox.updateNotifications(this.db, "dismiss", { id })); }
  clearNotifications() { return this.changeInbox(() => inbox.updateNotifications(this.db, "dismiss", "all")); }

  private calendarStore: CalendarStore | null = null;
  /** Local-first calendars, recurring events, .ics import/export, subscriptions, and due-card forecasts. */
  get calendar(): CalendarStore {
    if (!this.calendarStore) {
      this.calendarStore = new CalendarStore(this.db, {
        dayStartHour: () => this.settings().dayStartHour,
        dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
        now,
      });
    }
    return this.calendarStore;
  }
  private foldersStore: Folders | null = null;
  /** Folders on this computer that the Notebook shows, read where they are (desktop and `etude serve`). */
  get folders(): Folders {
    if (!this.foldersStore) {
      const f = (this.foldersStore = new Folders(this.db, { mediaDir: this.mediaDir }));
      const sync = (this.folderSyncStore = new FolderFiles(this.db, f));
      f.mirrorDatabase = this.databases.mirror.bind(this.databases);
      f.databaseMoved = this.databases.moved.bind(this.databases);
      f.syncState = (id) => sync.stateOf(id);
      f.beforeClose = (id) => sync.assertNoneIn(id);
      f.afterMove = (from, to) => sync.moved(from, to);
    }
    return this.foldersStore;
  }
  private folderSyncStore: FolderFiles | null = null;
  /** The folders on this computer that Sync carries to the other devices, file by file (src/core/sync/folder-files.ts). */
  get folderSync(): FolderFiles {
    void this.folders;
    return this.folderSyncStore!;
  }
  private readonly prereqs: Prereqs;
  private deckRead?: DeckRead;

  /** Share lookups only for the duration of a synchronous, read-only operation. Treat results as immutable. */
  withDeckRead<T>(fn: () => T): T {
    return this.readDecks(fn, true);
  }

  private readDecks<T>(fn: () => T, bulk: boolean, stamp?: string): T {
    if (this.deckRead) return fn();
    this.deckRead = { stamp: stamp ?? this.db.changeStamp(), configs: new Map(), types: new Map() };
    try {
      // A single study queue shouldn't need to fetch unrelated decks and presets.
      if (bulk) {
        this.deckRead.decks = new Map(this.db.all("SELECT * FROM decks").map((r) => [r.name, r]));
        this.deckRead.presets = new Map(this.db.all("SELECT id, config FROM presets").map((r) => [r.id, r]));
      }
      return fn();
    } finally {
      this.deckRead = undefined;
    }
  }
  private readonly mediaHost: MediaHost;
  private readonly statsHost: StatsHost;
  private readonly packHost: PackHost;


  // Domains request a transaction only after their preflight reads. Nested writes share the caller's transaction.
  private readonly tx: Db["tx"] = (fn) => this.db.tx(fn);
  private readonly profilesHost: profiles.ProfileHost = {
    engine: this,
    checkedProfile: (p) => this.checkedProfile(p),
    checkClipMedia: (clips) => this.checkClipMedia(clips),
    prunedAgents: (before, after, agents) => this.prunedAgents(before, after, agents),
  };
  private readonly aiAccessHost: aiAccess.AiAccessHost = {
    engine: this,
    etudeCloudSignedIn: () => this.etudeCloudSignedIn(),
    chatgptSignedIn: () => this.chatgptSignedIn(),
  };
  private readonly schedulersHost: schedulers.SchedulerHost = {
    engine: this,
    scriptFor: (cfg) => this.scriptFor(cfg),
    tx: this.tx,
    schedulerCache: new Map(),
    builtinSchedulersDir: BUILTIN_SCHEDULERS_DIR,
    dayStarts: (at) => this.dayStarts(at),
    scheduleReview: (c, rating, t, cfg) => this.scheduleReview(c, rating, t, cfg),
    runScheduler: (...args) => this.runScheduler(...args),
  };
  private readonly cardTypesHost: cardTypes.TypeHost = {
    engine: this,
    assetsDiffer: (id, assets) => this.assetsDiffer(id, assets),
    tx: this.tx,
    writeAssets: (id, assets) => this.writeAssets(id, assets),
    reindexItems: (scope) => this.reindexItems(scope),
    typeCache: new Map(),
    builtinDir: BUILTIN_TYPES_DIR,
    underFolder: (path) => this.underFolder(path),
    deckRead: () => this.deckRead,
    readType: (id) => this.readType(id),
    checkSchedulerRef: (config) => this.checkSchedulerRef(config),
    unchangedDelta: (id) => this.unchangedDelta(id),
    ensureCardsForType: (typeId) => this.ensureCardsForType(typeId),
    configLayers: (deckName, opts) => this.configLayers(deckName, opts),
    replayCards: (cards) => this.replayCards(cards),
  };
  private readonly facesHost: cardFaces.FaceHost = {
    engine: this,
    facesMade: (def, fields) => this.facesMade(def, fields),
    reviewsPerCard: () => this.reviewsPerCard(),
    leftovers: null,
    findLeftoverCards: () => this.findLeftoverCards(),
    facesKnown: new Map(),
    tx: this.tx,
    generate: (...args) => this.generate(...args),
    scriptScore: (value) => this.scriptScore(value),
    verdictOf: (score) => this.verdictOf(score),
    deckRow: (nameOrId) => this.deckRow(nameOrId),
  };
  private readonly decksHost: decks.DeckHost = {
    engine: this,
    deckRead: () => this.deckRead,
    deckRow: (nameOrId) => this.deckRow(nameOrId),
    deckFromRow: (r) => this.deckFromRow(r),
    typeSchedulerLayer: (typeId) => this.typeSchedulerLayer(typeId),
    checkSchedulerRef: (config) => this.checkSchedulerRef(config),
    tx: this.tx,
    orderedDecks: (includeArchived) => this.orderedDecks(includeArchived),
    homeForRow: (row, directTypes) => this.homeForRow(row, directTypes),
    queueSource: () => this.queueSource(),
  };
  private readonly configHost: config.ConfigHost = {
    engine: this,
    checkSchedulerRef: (config) => this.checkSchedulerRef(config),
    defaultPresetLayer: () => this.defaultPresetLayer(),
    deckRead: () => this.deckRead,
    configLayers: (deckName, opts) => this.configLayers(deckName, opts),
    typeSchedulerLayer: (typeId) => this.typeSchedulerLayer(typeId),
    scriptFor: (cfg) => this.scriptFor(cfg),
    replayCards: (cards) => this.replayCards(cards),
  };
  private readonly itemsHost: items.ItemHost = {
    engine: this,
    tx: this.tx,
    itemFromRow: (r) => this.itemFromRow(r),
    scriptFor: (cfg) => this.scriptFor(cfg),
    generate: (...args) => this.generate(...args),
    requireGradingProvider: (p, images) => this.requireGradingProvider(p, images),
    aiRun: (extra) => this.aiRun(extra),
    checkItemFields: (id, def, fields) => this.checkItemFields(id, def, fields),
    checkDestination: (name, expected, retry) => this.checkDestination(name, expected, retry),
    writeItem: (input, opts) => this.writeItem(input, opts),
    carryCards: (itemId, faces) => this.carryCards(itemId, faces),
    ensureCards: (itemId, def, fields) => this.ensureCards(itemId, def, fields),
    cardWithDeck: (cardId) => this.cardWithDeck(cardId),
    previewFor: (c, cfg, t) => this.previewFor(c, cfg, t),
  };
  private readonly searchHost: search.SearchHost = {
    engine: this,
    tx: this.tx,
    dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
    scriptFor: (cfg) => this.scriptFor(cfg),
  };
  private readonly queueSourceHost: QueueSourceHost = {
    engine: this,
    deckRow: (nameOrId) => this.deckRow(nameOrId),
  };
  private readonly studyQueueHost: studyQueue.QueueHost;
  private readonly gradingHost: grading.GradingHost = {
    engine: this,
    marketDeckFor: (deck) => marketDeckFor(this, deck),
    previewFor: (c, cfg, t) => this.previewFor(c, cfg, t),
    cardWithDeck: (cardId) => this.cardWithDeck(cardId),
    scriptFor: (cfg) => this.scriptFor(cfg),
    verdictOf: (score) => this.verdictOf(score),
    loadAnswer: (stored) => this.loadAnswer(stored),
    feedbackProvider: (ai, images) => this.feedbackProvider(ai, images),
    storeAnswer: (answer, cardId) => this.storeAnswer(answer, cardId),
    scriptScore: (value) => this.scriptScore(value),
    verdictProvider: (ai, images, retry) => this.verdictProvider(ai, images, retry),
    gradingContext: (c, prep, answer) => this.gradingContext(c, prep, answer),
    aiRun: (extra) => this.aiRun(extra),
    requireGradingProvider: (p, images) => this.requireGradingProvider(p, images),
  };
  private readonly reviewsHost: reviews.ReviewHost = {
    engine: this,
    cardWithDeck: (cardId) => this.cardWithDeck(cardId),
    scriptFor: (cfg) => this.scriptFor(cfg),
    runScheduler: (...args) => this.runScheduler(...args),
    scheduleReview: (c, rating, t, cfg) => this.scheduleReview(c, rating, t, cfg),
  };
  private readonly reviewReplayHost: reviewReplay.ReplayHost = {
    engine: this,
    scriptFor: (cfg) => this.scriptFor(cfg),
    scopeWhere: (scope) => this.scopeWhere(scope),
    replayCards: (cards) => this.replayCards(cards),
    tx: this.tx,
    runScheduler: (...args) => this.runScheduler(...args),
  };

  private constructor(db: Db, mediaDir: string, path: string, home: string) {
    this.db = db;
    this.mediaDir = mediaDir;
    this.path = path;
    this.home = home;
    const deckHost = {
      db,
      changeStamp: () => this.deckRead?.stamp ?? db.changeStamp(),
      deckExists: (name: string) => this.deckRead?.decks?.has(name) ?? !!db.get("SELECT 1 FROM decks WHERE name = ?", name),
      configFor: (deck: string) => this.configFor(deck),
    };
    this.adaptive = new Adaptive({
      ...deckHost,
      cardConfig: (deck, type) => this.cardConfig(deck, type),
      type: (id) => this.type(id),
      scriptFor: (cfg) => this.scriptFor(cfg),
      cardWithDeck: (cardId) => this.cardWithDeck(cardId),
      deckName: (deck) => this.deckRow(deck).name,
      dayStartHour: () => this.settings().dayStartHour,
    });
    this.prereqs = new Prereqs(deckHost);
    this.studyQueueHost = {
      engine: this,
      scheduledQueue: (...args) => this.scheduledQueue(...args),
      scopeWhere: (scope) => this.scopeWhere(scope),
      adaptive: this.adaptive,
      prereqs: this.prereqs,
      leadFirst: (news) => this.leadFirst(news),
      dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
      scriptFor: (cfg) => this.scriptFor(cfg),
      countsOf: (q) => this.countsOf(q),
    };
    this.mediaHost = {
      db,
      mediaDir,
      writeItem: (input, opts) => this.writeItem(input, opts),
      mediaMentions: (needles, look) => this.folders.mediaMentions(needles, look),
    };
    this.statsHost = {
      db,
      dayStartHour: () => this.settings().dayStartHour,
      dayStart: (at, hour) => this.dayStart(at, hour),
      nextDayStart: (at, hour) => this.nextDayStart(at, hour),
      orderedDecks: (includeArchived) => this.orderedDecks(includeArchived),
      deckFromRow: (r) => this.deckFromRow(r),
      configFor: (deck) => this.configFor(deck),
      cardConfig: (deck, type) => this.cardConfig(deck, type),
      scriptFor: (cfg) => this.scriptFor(cfg),
      dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
      type: (id) => this.type(id),
      titleOf: (typeId, fields, opts) => this.titleOf(typeId, fields, opts),
      scopeWhere: (scope) => this.scopeWhere(scope),
    };
    this.packHost = {
      db,
      mediaDir,
      dayStartHour: () => this.settings().dayStartHour,
      storeMedia: (name, data, opts) => this.storeMedia(name, data, opts),
      saveScheduler: (def) => this.saveScheduler(def),
      savePreset: (p) => this.savePreset(p),
      preset: (id) => this.preset(id),
      saveType: (def) => this.saveType(def),
      saveTypeReport: (def) => this.saveTypeReport(def),
      typeWithAssets: (id) => this.typeWithAssets(id),
      typeSchedulerLayer: (typeId) => this.typeSchedulerLayer(typeId),
      ensureDeck: (name) => this.ensureDeck(name),
      deckRow: (nameOrId) => this.deckRow(nameOrId),
      deckFromRow: (r) => this.deckFromRow(r),
      updateDeck: (nameOrId, patch) => this.updateDeck(nameOrId, patch),
      setTagMeta: (tag, meta) => this.setTagMeta(tag, meta),
      upsertItem: (input, opts) => this.upsertItem(input, opts),
      scopeWhere: (scope) => this.scopeWhere(scope),
    };
  }

  static async open(path: string, opts: { builtinTypesDir?: string; builtinSchedulersDir?: string; home?: string; requireAiConsent?: boolean } = {}): Promise<Etude> {
    await initSandbox();
    const db = await Db.open(path);
    try {
      const media = path === ":memory:" ? join(tmpdir(), `etude-media-${randomUUID()}`) : join(dirname(path), "media");
      const home = resolve(opts.home ?? process.env.ETUDE_HOME ?? join(homedir(), ".etude"));
      const e = new Etude(db, media, path, home);
      if (path === ":memory:") e.onClose(() => rmSync(media, { recursive: true, force: true }));
      e.requireAiConsent = !!opts.requireAiConsent;
      if (path !== ":memory:") keepPrivate([path, `${path}-wal`, `${path}-shm`], [home, media]);
      e.syncBuiltinTypes(opts.builtinTypesDir ?? BUILTIN_TYPES_DIR);
      e.syncBuiltinSchedulers(opts.builtinSchedulersDir ?? BUILTIN_SCHEDULERS_DIR);
      pluginsFor(e);
      // Rows saved by an older version (still running elsewhere, or restored) have blank titles and search text.
      e.reindexItems(db.get("SELECT value FROM meta WHERE key = 'item_index'")?.value === ITEM_INDEX_VERSION ? { blank: true } : {});
      return e;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close() {
    try {
      for (const fn of this.closing.splice(0)) {
        try {
          fn();
        } catch {}
      }
    } finally {
      this.db.close();
    }
  }
  private closing: (() => void)[] = [];
  /** Runs `fn` when the collection closes, before the database does (background work that should stop). */
  onClose(fn: () => void) {
    this.closing.push(fn);
  }

  /**
   * Drops in-memory caches and rebuilds the stored item columns, after the database was changed
   * underneath (an undo restore, which may come from a snapshot taken before those columns existed).
   */
  invalidateCaches(scope?: { items: Iterable<string> }) {
    this.invalidateSettings();
    this.deckTrees.clear();
    this.libraryStatsCache.clear();
    this.cardTypesHost.typeCache.clear();
    this.facesHost.facesKnown.clear();
    this.facesHost.leftovers = null;
    this.schedulersHost.schedulerCache.clear();
    this.reindexItems(scope ? { ids: scope.items } : {});
  }

  private reindexItems(scope: { type?: CardTypeDef; blank?: boolean; ids?: Iterable<string> } = {}) { return search.reindexItems(this.searchHost, scope); }

  /** A media file's bytes ("files/<sha>.<ext>"), or null when it isn't here or the path leaves the media folder. */
  readMediaFile(file: string): Uint8Array | null {
    return readStoredMediaFile(this.mediaDir, file);
  }

  /** Copies media into the collection. Identical content shares one file. */
  storeMedia(name: string, data: Uint8Array, opts: { dryRun?: boolean; attachment?: boolean } = {}) {
    return storeMediaFile(this.mediaDir, name, data, opts);
  }

  /**
   * Creates (or updates) an image occlusion item in one step: copies the image into media when it's
   * a local path, converts pixel boxes to fractions, then saves the item. `image` may also be an
   * existing `/media/...` URL. Dry runs store nothing.
   */
  addOcclusion(input: { image: string; boxes: unknown[]; deck: string; id?: string; px?: boolean; mode?: string; header?: string; extra?: string; tags?: string[]; source?: string; upsert?: boolean }, opts: { dryRun?: boolean } = {}) {
    return addOcclusionMedia(this.mediaHost, input, opts);
  }

  /** Imports a local file or file URL; the source is left intact. */
  importMedia(input: string, opts: { dryRun?: boolean } = {}) {
    return importMediaFile(this.mediaDir, input, opts);
  }

  /**
   * Files in the media folder that nothing in the collection names: no field, template, deck or tag
   * text, setting, past attempt or conversation, and no page in a folder the Notebook opens. Hidden files,
   * files without an extension, names starting with `_` (Anki's mark for files a template loads itself) and
   * files changed in the last hour (a paste whose card isn't saved yet) are always kept.
   */
  unusedMedia(): { path: string; bytes: number }[] {
    return findUnusedMedia(this.mediaHost);
  }

  /**
   * Which of these media files (paths inside the media folder) something here names: any row of the collection,
   * or a page, Markdown or web file in a folder the Notebook opens (its trash too). Null while one of those
   * folders can't be read (a drive not plugged in): its pages are unknown, so nothing may count as unused.
   */
  mediaInUse(files: string[]): ((file: string) => boolean) | null {
    return findMediaInUse(this.mediaHost, files);
  }

  /**
   * Deletes the media files `unusedMedia` finds. Nothing can bring them back: they aren't in database backups. On a
   * synced collection each one is also marked deleted for the other devices, which delete their copy unless they
   * still use it (then it comes back here).
   */
  deleteUnusedMedia(): { files: number; bytes: number } {
    return deleteUnusedMediaFiles(this.mediaHost);
  }

  // ---------------------------------------------------------------- settings

  private settingsCache: { stamp: string; value: Settings } | null = null;

  /** Legacy collections retain the previous opt-out behavior, even when empty. */
  settingsDefaults(): Settings {
    return settingsDefaults(this.db.isFreshInstall);
  }

  settings(): Settings {
    if (this.deckRead) {
      if (!this.deckRead.settings) {
        const fresh = this.readSettings();
        this.deckRead.settings = fresh;
        if (!this.db.sql.isTransaction) this.settingsCache = { stamp: this.deckRead.stamp, value: structuredClone(fresh) };
      }
      return this.deckRead.settings;
    }
    if (this.db.sql.isTransaction) return this.readSettings();
    const stamp = this.db.changeStamp();
    if (this.settingsCache && this.settingsCache.stamp === stamp) {
      return structuredClone(this.settingsCache.value);
    }
    const fresh = this.readSettings();
    this.settingsCache = { stamp, value: fresh };
    return structuredClone(fresh);
  }

  private readSettings(): Settings {
    return restoreSettingsFor(this.db.isFreshInstall, this.db.setting<Partial<Settings>>("settings", {}));
  }

  private invalidateSettings() {
    this.settingsCache = null;
    if (this.deckRead) delete this.deckRead.settings;
  }

  updateSettings(patch: SettingsPatch): Settings {
    return this.db.tx(() => {
      const next = applySettingsPatch(this.readSettings(), patch);
      this.db.setSetting("settings", settingsForStorage(next));
      this.invalidateSettings();
      if (patch.privacy !== undefined) reconcileTelemetryPrivacy(this, next, patch.privacy);
      return next;
    });
  }

  // Profile mutations replace lists. Lock before reading either profiles or device agents.

  agentProfiles(): { profiles: AgentProfile[]; default: string } { return profiles.agentProfiles(this.profilesHost); }
  agentProfile(id: string): AgentProfile { return profiles.agentProfile(this.profilesHost, id); }
  addAgentProfile(input: Partial<AgentProfile>, opts: AddAgentProfileOptions = {}): AgentProfile {
    return this.db.tx(() => profiles.addAgentProfile(this.profilesHost, input, opts));
  }
  editAgentProfile(id: string, patch: Partial<Omit<AgentProfile, "id">>, opts: { clipsChecked?: boolean } = {}): AgentProfile {
    return this.db.tx(() => profiles.editAgentProfile(this.profilesHost, id, patch, opts));
  }
  setAgentBrain(id: string, pick: unknown): AgentProfile { return this.db.tx(() => profiles.setAgentBrain(this.profilesHost, id, pick)); }
  connectLocalAgent(id: string, preset: HarnessPresetId, hermesProfile: string, validate: (def: AcpAgentDef) => void): Settings {
    return this.db.tx(() => profiles.connectLocalAgent(this.profilesHost, id, preset, hermesProfile, validate));
  }
  setAgentCwd(id: string, raw: string | null): AgentProfile { return this.db.tx(() => profiles.setAgentCwd(this.profilesHost, id, raw)); }
  setAgentHarnesses(id: string, harnesses: { agent: string; name: string }[]): AgentProfile {
    return this.db.tx(() => profiles.setAgentHarnesses(this.profilesHost, id, harnesses));
  }
  toggleAgentHarness(id: string, harness: HarnessPresetId, opts: { enabled: boolean; hermesProfile?: string }): AgentProfile {
    return this.db.tx(() => profiles.toggleAgentHarness(this.profilesHost, id, harness, opts));
  }
  setDefaultAgentHarness(id: string, harness: HarnessPresetId, opts: { hermesProfile?: string } = {}): AgentProfile {
    return this.db.tx(() => profiles.setDefaultAgentHarness(this.profilesHost, id, harness, opts));
  }
  private prunedAgents(before: AgentProfile[], after: AgentProfile[], agents: AcpAgentDef[]): AcpAgentDef[] {
    return profiles.prunedAgents(before, after, agents);
  }
  removeAgentProfile(id: string): { removed: string; default: string } { return this.db.tx(() => profiles.removeAgentProfile(this.profilesHost, id)); }
  private checkedProfile(p: unknown) { return profiles.checkedProfile(p); }
  private checkClipMedia(clips: AgentClips | null | undefined) { return profiles.checkClipMedia(this.profilesHost, clips); }
  setDefaultAgentProfile(id: string): { default: string } { return this.db.tx(() => profiles.setDefaultAgentProfile(this.profilesHost, id)); }
  duplicateAgentProfile(id: string, name?: string): AgentProfile { return this.db.tx(() => profiles.duplicateAgentProfile(this.profilesHost, id, name)); }

  /**
   * Whether to show first-run setup: only while it isn't done and the collection has no decks. A
   * collection that already has decks (an existing user) is marked done here, silently.
   */
  onboardingStatus(): Onboarding & { show: boolean; decks: number } {
    const decks = Number(this.db.get("SELECT COUNT(*) AS n FROM decks")?.n ?? 0);
    const o = this.settings().onboarding;
    if (!o.done && decks > 0) return { ...this.updateSettings({ onboarding: { ...o, done: true } }).onboarding, show: false, decks };
    return { ...o, show: !o.done && decks === 0, decks };
  }

  setApiKey(name: string, value: string | null): { name: string; set: boolean } { return aiAccess.setApiKey(this.aiAccessHost, name, value); }

  typePrefs(typeId: string): Record<string, unknown> { return cardTypes.typePrefs(this.cardTypesHost, typeId); }
  setTypePref(typeId: string, key: string, value: unknown): Record<string, unknown> { return cardTypes.setTypePref(this.cardTypesHost, typeId, key, value); }
  resetTypePrefs(typeId: string): Record<string, unknown> { return cardTypes.resetTypePrefs(this.cardTypesHost, typeId); }

  // ---------------------------------------------------------------- Market authors you hid

  /** Market authors whose entries you hid, oldest first. */
  hiddenAuthors(): { author: string; since: string }[] {
    return Object.entries(this.settings().hiddenAuthors)
      .map(([author, since]) => ({ author, since }))
      .sort((a, b) => a.since.localeCompare(b.since));
  }

  /** Hides every Market entry by this author (the name their entries show), in every Market list. Synced. */
  hideAuthor(name: unknown): { author: string; hidden: boolean; hiddenAuthors: string[] } {
    const author = authorName(name);
    const all = this.settings().hiddenAuthors;
    if (!Object.keys(all).some((k) => sameAuthor(k, author))) this.updateSettings({ hiddenAuthors: { ...all, [author]: iso() } });
    return { author, hidden: true, hiddenAuthors: this.hiddenAuthors().map((h) => h.author) };
  }

  /** Shows this author's Market entries again. */
  showAuthor(name: unknown): { author: string; hidden: boolean; hiddenAuthors: string[] } {
    const author = authorName(name);
    const all = this.settings().hiddenAuthors;
    const rest = Object.fromEntries(Object.entries(all).filter(([k]) => !sameAuthor(k, author)));
    if (Object.keys(rest).length !== Object.keys(all).length) this.updateSettings({ hiddenAuthors: rest });
    return { author, hidden: false, hiddenAuthors: this.hiddenAuthors().map((h) => h.author) };
  }

  // ---------------------------------------------------------------- your OK for AI providers

  /**
   * Whether AI calls go only to providers in settings.aiConsent. The host decides: the iPhone app's worker turns it on
   * (src/browser/worker-core.ts); everywhere else it stays off and grading sends as it always did.
   */
  requireAiConsent = false;

  providerReady(p: ChatProvider | null | undefined, images = false): boolean { return aiAccess.providerReady(this.aiAccessHost, p, images); }
  gradingReady(p: ChatProvider | null | undefined, images = false): boolean { return aiAccess.gradingReady(this.aiAccessHost, p, images); }
  aiConsentStatus(ask: (ChatProvider | null)[] = []): { required: boolean; providers: { id: string; name: string; for: ("grading" | "assistant")[]; ready: boolean; agreed: string | null }[]; agreed: Record<string, string> } {
    return aiAccess.aiConsentStatus(this.aiAccessHost, ask);
  }
  private chatgptSignedIn(): boolean { return aiAccess.chatgptSignedIn(this.aiAccessHost); }
  private etudeCloudSignedIn(): boolean { return aiAccess.etudeCloudSignedIn(this.aiAccessHost); }
  agreeToAi(provider: unknown) { return aiAccess.agreeToAi(this.aiAccessHost, provider); }
  withdrawAiConsent(provider: unknown) { return aiAccess.withdrawAiConsent(this.aiAccessHost, provider); }
  private aiRun(extra: { vision?: boolean } = {}) { return aiAccess.aiRun(this.aiAccessHost, extra); }

  // ------------------------------------------------------------------ themes

  /** Built-in themes first, then custom ones. */
  listThemes(): (Theme & { builtin: boolean; selected: boolean })[] {
    return themes.listThemes(this.settings());
  }

  theme(id: string): Theme & { builtin: boolean } {
    return themes.theme(this, id);
  }

  /** The theme the app should use: the selected one, or the default when it was deleted elsewhere. */
  currentTheme(): Theme {
    return themes.currentTheme(this.settings());
  }

  selectTheme(id: string): Theme {
    this.updateSettings({ theme: id });
    return this.currentTheme();
  }

  /** Creates or replaces a custom theme. Returns it as stored, with any CSS that was stripped. */
  saveTheme(input: unknown, opts: { create?: boolean } = {}): { theme: Theme; removed: string[]; created: boolean } {
    return themes.saveTheme(this, input, opts);
  }

  /** Removes a custom theme; the app falls back to the default if it was selected. */
  deleteTheme(id: string): { deleted: string; selected: string } {
    return themes.deleteTheme(this, id);
  }

  /** Start of the current study day, in local time. `hour`: the day's start, for a caller that already read it. */
  dayStart(at = now(), hour = this.settings().dayStartHour): Date {
    return sched.studyDayStart(at, hour);
  }

  /** Local YYYY-MM-DD key for the study day containing `at`. */
  studyDay(at = now(), hour = this.settings().dayStartHour): string {
    return sched.studyDayKey(this.dayStart(at, hour));
  }

  /** Start of the study day after the one `at` is in: a review card due before it is due today. */
  nextDayStart(at = now(), hour = this.settings().dayStartHour): Date {
    const d = this.dayStart(at, hour);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, hour);
  }

  private dueByDay(deck: string, type: string, cache?: Map<string, boolean>): boolean { return schedulers.dueByDay(this.schedulersHost, deck, type, cache); }
  // Schedulers

  private syncBuiltinSchedulers(dir: string) { return schedulers.syncBuiltinSchedulers(this.schedulersHost, dir); }
  listSchedulers() { return schedulers.listSchedulers(this.schedulersHost); }
  scheduler(id: string): SchedulerDef & { builtin: boolean; updated: string } { return schedulers.scheduler(this.schedulersHost, id); }
  saveScheduler(def: SchedulerDef): { result: "created" | "updated" | "unchanged"; scheduler: SchedulerDef } {
    return schedulers.saveScheduler(this.schedulersHost, def);
  }
  resetScheduler(id: string) { return schedulers.resetScheduler(this.schedulersHost, id); }
  deleteScheduler(id: string) { return schedulers.deleteScheduler(this.schedulersHost, id); }
  private scriptFor(cfg: PresetConfig): SchedulerDef | null { return schedulers.scriptFor(this.schedulersHost, cfg); }
  private checkSchedulerRef(config: Partial<PresetConfig> | undefined) { return schedulers.checkSchedulerRef(this.schedulersHost, config); }
  private dayStarts(at: Date): string[] { return schedulers.dayStarts(this.schedulersHost, at); }
  private runScheduler(
    def: SchedulerDef,
    cfg: PresetConfig,
    card: CardRow & { created?: string; sync_reset?: string | null },
    attempt: ScriptAttempt,
    t: Date,
    historyOverride?: { at: string; rating: number | null; score: number | null }[],
    countOverride?: number,
  ) {
    return schedulers.runScheduler(this.schedulersHost, def, cfg, card, attempt, t, historyOverride, countOverride);
  }
  private scheduleReview(c: CardRow, rating: Rating, t: Date, cfg: PresetConfig) { return schedulers.scheduleReview(this.schedulersHost, c, rating, t, cfg); }
  private previewFor(c: CardRow & { deck: string; created?: string }, cfg: PresetConfig, t: Date): { intervals: Record<Rating, string>; scheduler: StudyCard["scheduler"] } {
    return schedulers.previewFor(this.schedulersHost, c, cfg, t);
  }

  // Card types and assets

  private syncBuiltinTypes(dir: string) { return cardTypes.syncBuiltinTypes(this.cardTypesHost, dir); }
  listTypes() { return cardTypes.listTypes(this.cardTypesHost); }
  listTypeFolders(): string[] { return cardTypes.listTypeFolders(this.cardTypesHost); }
  createTypeFolder(path: string): string { return cardTypes.createTypeFolder(this.cardTypesHost, path); }
  moveType(id: string, folder: string): string { return cardTypes.moveType(this.cardTypesHost, id, folder); }
  private underFolder(path: string) { return cardTypes.underFolder(path); }
  renameTypeFolder(from: string, to: string): { from: string; to: string; folders: number; types: number } {
    return cardTypes.renameTypeFolder(this.cardTypesHost, from, to);
  }
  deleteTypeFolder(path: string): { deleted: string; folders: number; moved: string[] } { return cardTypes.deleteTypeFolder(this.cardTypesHost, path); }
  type(id: string): CardTypeDef & { updated: string; builtin: boolean } { return cardTypes.type(this.cardTypesHost, id); }
  private readType(id: string) { return cardTypes.readType(this.cardTypesHost, id); }
  saveType(def: CardTypeDef): CardTypeDef { return cardTypes.saveType(this.cardTypesHost, def); }
  saveTypeReport(def: CardTypeDef): { type: CardTypeDef; result: "created" | "updated" | "unchanged"; assets: AssetDelta | null; leftover: { cards: number; reviews: number } | null } {
    return cardTypes.saveTypeReport(this.cardTypesHost, def);
  }
  typeAssets(id: string): AssetInfo[] { return cardTypes.typeAssets(this.cardTypesHost, id); }
  typeAsset(id: string, name: string): { bytes: Uint8Array; hash: string; size: number } | undefined {
    return cardTypes.typeAsset(this.cardTypesHost, id, name);
  }
  typeAssetData(id: string): Record<string, string> { return cardTypes.typeAssetData(this.cardTypesHost, id); }
  typeWithAssets(id: string): CardTypeDef { return cardTypes.typeWithAssets(this.cardTypesHost, id); }
  private assetsDiffer(id: string, assets: Record<string, string>): boolean { return cardTypes.assetsDiffer(this.cardTypesHost, id, assets); }
  private unchangedDelta(id: string): AssetDelta { return cardTypes.unchangedDelta(this.cardTypesHost, id); }
  private writeAssets(id: string, assets: Record<string, string>): AssetDelta { return cardTypes.writeAssets(this.cardTypesHost, id, assets); }
  resetType(id: string) { return cardTypes.resetType(this.cardTypesHost, id); }
  typeUsage(id: string): { items: number; archived: number; cards: number; reviews: number } { return cardTypes.typeUsage(this.cardTypesHost, id); }
  typeDecks(id: string): { deck: string; items: number; cards: number }[] { return cardTypes.typeDecks(this.cardTypesHost, id); }
  deleteType(id: string, opts: { items?: boolean } = {}): { items: number; cards: number; reviews: number } {
    return cardTypes.deleteType(this.cardTypesHost, id, opts);
  }

  // Generated faces

  private ensureCardsForType(typeId: string): { cards: number; reviews: number } { return cardFaces.ensureCardsForType(this.facesHost, typeId); }
  facesFor(def: CardTypeDef, fields: Record<string, unknown>): string[] { return cardFaces.facesFor(this.facesHost, def, fields); }
  private facesMade(def: CardTypeDef, fields: Record<string, unknown>): string[] | null { return cardFaces.facesMade(def, fields); }
  leftoverCards(opts: { type?: string; face?: string } = {}): LeftoverCard[] { return cardFaces.leftoverCards(this.facesHost, opts); }

  private findLeftoverCards(): LeftoverCard[] { return cardFaces.findLeftoverCards(this.facesHost); }
  private reviewsPerCard(): Map<number, number> { return cardFaces.reviewsPerCard(this.facesHost); }
  leftoverReport(opts: { type?: string; face?: string } = {}): LeftoverReport { return cardFaces.leftoverReport(this.facesHost, opts); }
  deleteLeftoverCards(opts: { type?: string; face?: string } = {}): { cards: number; reviews: number } {
    return cardFaces.deleteLeftoverCards(this.facesHost, opts);
  }
  private ensureCards(itemId: string, def: CardTypeDef, fields: Record<string, unknown>) { return cardFaces.ensureCards(this.facesHost, itemId, def, fields); }
  private carryCards(itemId: string, faces: string[]) { return cardFaces.carryCards(this.facesHost, itemId, faces); }

  // Decks

  private checkDestination(name: string, expected: number | null, retry?: string) { return decks.checkDestination(this.decksHost, name, expected, retry); }

  createDeck(name: string): number {
    return this.db.tx(() => {
      this.checkDestination(name, null);
      return this.ensureDeck(name);
    });
  }
  ensureDeck(name: string): number { return decks.ensureDeck(this.decksHost, name); }
  private deckRow(nameOrId: string | number): Row { return decks.deckRow(this.decksHost, nameOrId); }
  deck(nameOrId: string | number): Deck & { resolved: PresetConfig; inherited: PresetConfig; presetBase: PresetConfig } {
    return decks.deck(this.decksHost, nameOrId);
  }
  typeSchedulers(nameOrId: string | number): { type: string; name: string; scheduler: string; cards: number }[] {
    return decks.typeSchedulers(this.decksHost, nameOrId);
  }
  private deckFromRow(r: Row): Deck { return decks.deckFromRow(r); }
  updateDeck(nameOrId: string | number, patch: Partial<Pick<Deck, "presetId" | "config" | "description" | "instructions" | "archived" | "icon">> & { name?: string; skin?: string | null; skinBundle?: Deck["config"]["skinBundle"] }) {
    return decks.updateDeck(this.decksHost, nameOrId, patch);
  }
  renameDeck(from: string, to: string): number { return decks.renameDeck(this.decksHost, from, to); }
  moveDeck(name: string, parent: string, index?: number) { return decks.moveDeck(this.decksHost, name, parent, index); }
  setDeckArchived(name: string, archived: boolean, opts: { subdecks?: boolean } = {}) { return decks.setDeckArchived(this.decksHost, name, archived, opts); }
  deckUsage(name: string): { items: number; cards: number } { return decks.deckUsage(this.decksHost, name); }
  deleteDeck(name: string, opts: { items?: boolean } = {}) { return decks.deleteDeck(this.decksHost, name, opts); }

  // Presets and inherited settings

  listPresets(): Preset[] { return config.listPresets(this.configHost); }
  preset(id: string): Preset { return config.preset(this.configHost, id); }
  savePreset(p: Preset): Preset { return config.savePreset(this.configHost, p); }
  deletePreset(id: string) { return config.deletePreset(this.configHost, id); }
  defaultPreset(): PresetConfig { return config.defaultPreset(this.configHost); }
  private defaultPresetLayer(): Partial<PresetConfig> { return config.defaultPresetLayer(this.configHost); }
  configFor(deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): PresetConfig {
    return config.configFor(this.configHost, deckName, opts);
  }
  cardConfig(deckName: string, typeId: string): PresetConfig { return config.cardConfig(this.configHost, deckName, typeId); }
  private typeSchedulerLayer(typeId: string): Partial<PresetConfig> | null { return config.typeSchedulerLayer(this.configHost, typeId); }
  private configLayers(deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): Partial<PresetConfig>[] {
    return config.configLayers(this.configHost, deckName, opts);
  }

  // Tags and items

  listTags() { return items.listTags(this.itemsHost); }
  deckTags(deck: string): string[] { return items.deckTags(this.itemsHost, deck); }
  setTagMeta(tag: string, meta: { instructions?: string; description?: string }) { return items.setTagMeta(this.itemsHost, tag, meta); }
  renameTag(from: string, to: string) { return items.renameTag(this.itemsHost, from, to); }
  private itemFromRow(r: Row): Item { return items.itemFromRow(r); }
  item(id: string) { return items.item(this.itemsHost, id); }
  private checkItemFields(id: string, def: CardTypeDef, fields: Record<string, unknown>) { return items.checkItemFields(this.itemsHost, id, def, fields); }
  async suggestItemEdit(id: string, instruction: string, opts: { fields?: Record<string, unknown> } = {}) {
    return items.suggestItemEdit(this.itemsHost, id, instruction, opts);
  }
  createItem(input: ItemInput & { createOnly?: boolean; expectedDeckId?: number | null }): { itemId: string; deck: string; deckId?: number; cardIds: number[]; created: boolean } {
    return items.createItem(this.itemsHost, input);
  }
  editItem(input: ItemEdit & { id: string; type: string; editBase: ItemEditBase }) { return items.editItem(this.itemsHost, input); }
  upsertItem(input: ItemInput, opts: { ord?: number } = {}): "created" | "updated" | "unchanged" { return items.upsertItem(this.itemsHost, input, opts); }
  private writeItem(input: ItemInput, opts: { ord?: number; createOnly?: boolean }): "created" | "updated" | "unchanged" {
    return items.writeItem(this.itemsHost, input, opts);
  }
  setArchived(ids: string[], archived: boolean) { return this.db.tx(() => items.setArchived(this.itemsHost, ids, archived)); }
  deleteItems(ids: string[]) { return this.db.tx(() => items.deleteItems(this.itemsHost, ids)); }
  moveItems(ids: string[], deck: string) { return items.moveItems(this.itemsHost, ids, deck); }
  tagItems(ids: string[], add: string[], remove: string[] = []) { return items.tagItems(this.itemsHost, ids, add, remove); }
  setSuspended(cardIds: number[], suspended: boolean): number[] { return items.setSuspended(this.itemsHost, cardIds, suspended); }
  resetCards(cardIds: number[]) { return items.resetCards(this.itemsHost, cardIds); }
  setDue(cardIds: number[], due: Date) { return items.setDue(this.itemsHost, cardIds, due); }
  setBuried(cardIds: number[], until: Date | null = this.nextDayStart(), opts: { preserveExisting?: boolean } = {}) {
    return items.setBuried(this.itemsHost, cardIds, until, opts);
  }
  noteCards(cardIds: number[]): number[] { return items.noteCards(this.itemsHost, cardIds); }
  cardSchedule(cardId: number) { return items.cardSchedule(this.itemsHost, cardId); }

  // Search

  compileSearch(query: string): Compiled { return search.compileSearch(this.searchHost, query); }
  searchItems(query: string, opts: { limit?: number; offset?: number; order?: string } = {}) { return search.searchItems(this.searchHost, query, opts); }

  duplicateItem(id: string, newId?: string): string { return items.duplicateItem(this.itemsHost, id, newId); }

  search(query: string, opts: { limit?: number; offset?: number; order?: string; reverse?: boolean } = {}) {
    return search.search(this.searchHost, query, opts);
  }
  titleOf(typeId: string, fields: Record<string, unknown>, opts: { private?: boolean } = {}): string {
    return search.titleOf(this.searchHost, typeId, fields, opts);
  }

  // Card preparation

  private generate(fields: Record<string, unknown>, seed: number, where: string, learner: Learner | null = null): Record<string, unknown> {
    return cardFaces.generate(fields, seed, where, learner);
  }
  prepare(itemId: string, face: string, seed: number, adapt: AdaptContext | null = null): Prepared & { fields: Record<string, unknown> } {
    return cardFaces.prepare(this.facesHost, itemId, face, seed, adapt);
  }
  async previewType(def: CardTypeDef, fields: Record<string, unknown>, opts: { seed?: number; face?: string; answer?: unknown } = {}) {
    return cardFaces.previewType(this.facesHost, def, fields, opts);
  }

  private scopeWhere(scope: StudyScope): QueueScope {
    return studyScopeWhere(this.queueSourceHost, scope);
  }

  deckFaces(name: string): { face: string; types: { id: string; name: string }[]; cards: number; new: number }[] {
    return cardFaces.deckFaces(this.facesHost, name);
  }

  // ------------------------------------------------------------- adaptive

  /** Learner estimates for one showing of a card, as of `asOf`. Null unless the card's deck is adaptive. */
  adaptContext(cardId: number, asOf: string, opts: { placement?: string | boolean } = {}): AdaptContext | null {
    if (Number.isNaN(new Date(asOf).getTime())) throw new EtudeError("asOf must be an ISO date");
    return this.adaptive.adaptContext(cardId, asOf, opts);
  }

  /** Skills, levels, placement and today's pace for an adaptive deck. */
  learnerSummary(deck: string) {
    return this.adaptive.learnerSummary(deck);
  }

  /** Concepts used in a deck tree with their needs and mastery, needs first, plus cycles and needs nothing teaches. */
  conceptMap(deck: string) {
    const name = this.deckRow(deck).name;
    return this.prereqs.conceptMap(name, this.configFor(name));
  }

  /**
   * The queue for a deck or search right now: learning, due reviews and today's new cards, in order.
   * `src`: the deck tree's one read of every card and of today's answers, for a deck scope. Without it the
   * queue reads its own; the queue it builds is the same either way.
   */
  queue(scope: StudyScope, src?: QueueSource) {
    return this.readDecks(() => this.scopedQueue(scope, src), false);
  }
  private scopedQueue(scope: StudyScope, src?: QueueSource) { return studyQueue.scopedQueue(this.studyQueueHost, scope, src); }
  private scheduledQueue(scope: StudyScope, src?: QueueSource, reportIds?: Set<number>, countsOnly = false) {
    return studyQueue.scheduledQueue(this.studyQueueHost, scope, src, reportIds, countsOnly);
  }
  private leadFirst<T extends { id: number; item_id: string; face: string; type: string }>(news: T[]): T[] {
    return studyQueue.leadFirst(this.studyQueueHost, news);
  }

  private queueSource(): QueueSource { return readQueueSource(this); }

  counts(scope: StudyScope, src?: QueueSource) { return studyQueue.counts(this.studyQueueHost, scope, src); }
  private countsOf(q: QueueResult) { return studyQueue.countsOf(q); }
  next(scope: StudyScope, opts: { exclude?: number } = {}): { card: StudyCard | null; counts: ReturnType<Etude["counts"]> } {
    return studyQueue.next(this.studyQueueHost, scope, opts);
  }

  present(cardId: number, seed?: number, opts: { placement?: string | boolean } = {}): StudyCard {
    return grading.present(this.gradingHost, cardId, seed, opts);
  }

  /** A report to the Etude team exactly as `sendFeedback` would send it (src/core/feedback.ts). */
  feedbackPreview(input: FeedbackInput) {
    return buildFeedback(this, input);
  }

  /** Sends a report (a content or translation error on a Market card, an app bug, an idea) to the Etude team. */
  sendFeedback(input: FeedbackInput) {
    return sendFeedback(this, input);
  }

  // Grading and attempts

  async recordRun(
    cardId: number,
    seed: number,
    answer: unknown,
    opts: { durationMs?: number; practice?: boolean; asOf?: string; noAi?: boolean } = {},
  ): Promise<{ attemptId: number | null; reviewId: number | null; grade: StudyGrade; key?: Record<string, unknown>; progress: unknown; due: string; state: number; retry?: { hint: string; view: Record<string, unknown> } | null }> {
    return grading.recordRun(this.gradingHost, cardId, seed, answer, opts);
  }

  resolveDeckHome(deckName: string): ResolvedHome {
    return decks.resolveDeckHome(this.decksHost, deckName);
  }
  private homeForRow(row: Row, directTypes?: string[]): ResolvedHome { return decks.homeForRow(this.decksHost, row, directTypes); }
  deckHomeTemplate(deckName: string): { template: Template; typeId: string | null } | null { return decks.deckHomeTemplate(this.decksHost, deckName); }
  deckHome(deckName: string) { return decks.deckHome(this.decksHost, deckName); }

  watchList(scope: StudyScope): { cardId: number; itemId: string; type: string; deck: string; title: string }[] {
    return studyQueue.watchList(this.studyQueueHost, scope);
  }

  watchCard(cardId: number, seed?: number): { card: StudyCard; demo: { answer: unknown; grade: Grade | null } } {
    return grading.watchCard(this.gradingHost, cardId, seed);
  }
  async watchGrade(cardId: number, seed: number, answer: unknown, opts: { ai?: boolean } = {}) {
    return grading.watchGrade(this.gradingHost, cardId, seed, answer, opts);
  }
  private cardWithDeck(cardId: number) { return grading.cardWithDeck(this.gradingHost, cardId); }
  private gradingContext(c: { item_id: string; deck: string; type: string; tags: string }, prep: Prepared & { fields: Record<string, unknown> }, answer: unknown): GradingContext {
    return grading.gradingContext(this.gradingHost, c, prep, answer);
  }
  private scriptScore(value: unknown): number | null { return grading.scriptScore(value); }
  private verdictOf(score: number | null): Verdict { return grading.verdictOf(score); }
  private feedbackProvider(ai: AiSettings, images: boolean): ChatProvider | null { return grading.feedbackProvider(ai, images); }
  private verdictProvider(ai: AiSettings, images: boolean, retry: boolean): ChatProvider | null {
    return grading.verdictProvider(this.gradingHost, ai, images, retry);
  }
  private requireGradingProvider(p: ChatProvider | null, images = false) { return grading.requireGradingProvider(this.gradingHost, p, images); }
  async submit(cardId: number, seed: number, answer: unknown, opts: { noAi?: boolean; practice?: boolean; asOf?: string; placement?: string | boolean } = {}) {
    return grading.submit(this.gradingHost, cardId, seed, answer, opts);
  }
  async grade(
    cardId: number,
    seed: number,
    answer: unknown,
    opts: { noAi?: boolean; asOf?: string; placement?: string | boolean } = {},
  ): Promise<{ grade: StudyGrade; prep: Prepared & { fields: Record<string, unknown> }; adapt: AdaptContext | null }> {
    return grading.grade(this.gradingHost, cardId, seed, answer, opts);
  }
  private storeAnswer(answer: unknown, cardId: number): unknown { return grading.storeAnswer(this.gradingHost, answer, cardId); }
  private loadAnswer(stored: unknown): unknown { return grading.loadAnswer(this.gradingHost, stored); }
  async feedback(attemptId: number, opts: { noAi?: boolean } = {}) { return grading.feedback(this.gradingHost, attemptId, opts); }
  async testAi() { return grading.testAi(this.gradingHost); }

  // ChatGPT plan

  chatgptStatus(): ChatGptStatus { return aiAccess.chatgptStatus(this.aiAccessHost); }
  chatgptLogin(opts: Omit<ChatGptLoginOptions, "home"> = {}) { return aiAccess.chatgptLogin(this.aiAccessHost, opts); }
  chatgptLogout(endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptLogoutResult> { return aiAccess.chatgptLogout(this.aiAccessHost, endpoints); }
  chatgptModels(endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptModel[]> { return aiAccess.chatgptModels(this.aiAccessHost, endpoints); }
  chatgptImport(file: string) { return aiAccess.chatgptImport(this.aiAccessHost, file); }
  chatgptCredentials() { return aiAccess.chatgptCredentials(this.aiAccessHost); }

  // Reviews and replay

  rate(cardId: number, rating: Rating | 0, opts: { attemptId?: number | null; durationMs?: number; practice?: boolean; at?: Date } = {}) {
    return this.db.tx(() => reviews.rate(this.reviewsHost, cardId, rating, opts));
  }
  undo(expectedReviewId?: number): { cardId: number; itemId: string } | null { return this.db.tx(() => reviews.undo(this.reviewsHost, expectedReviewId)); }

  /**
   * Canonical sync replay uses UTC study days, a stable review tie-break, and FSRS fuzz seeded by the card and review number. Without a scope
   * every card is replayed from its first review. A scope maps card ids to the earliest changed review
   * (time, sync id), or null for "from the first review": a card whose changes all come after the last
   * review it was replayed to continues from the state saved then (`sync_replay`).
   */
  replaySyncedCards(scope?: Map<number, [string, string] | null>) {
    // The result is canonical already: it isn't marked for another replay.
    muted(this.db, () => this.replay(scope));
  }
  private replay(scope?: Map<number, [string, string] | null>) { return reviewReplay.replay(this.reviewReplayHost, scope); }
  reschedule(scope: StudyScope = {}) { return reviewReplay.reschedule(this.reviewReplayHost, scope); }
  private replayCards(cards: Row[]) { return reviewReplay.replayCards(this.reviewReplayHost, cards); }

  // FSRS weights

  weightsSource(deckName: string): WeightsSource { return config.weightsSource(this.configHost, deckName); }
  async optimizeWeights(target: { preset: string } | { deck: string }, opts: { apply?: boolean; reschedule?: boolean } = {}) {
    return config.optimizeWeights(this.configHost, target, opts);
  }

  // Deck overview

  private orderedDecks(includeArchived = false): Row[] { return decks.orderedDecks(this.decksHost, includeArchived); }
  reorderDecks(parent: string, order: string[]): string[] { return decks.reorderDecks(this.decksHost, parent, order); }

  /**
   * Every page asks for the deck tree, and its counts build each deck's study queue. It's reused while nothing in
   * the collection changed (here or through another connection) and for at most DECK_TREE_MS, as cards come due.
   */
  deckTree(opts: { archived?: boolean } = {}) {
    const archived = !!opts.archived, t = now().getTime(), hit = this.deckTrees.get(archived);
    // Stamp before reading: another connection may commit while we build the tree.
    const stamp = this.deckRead?.stamp ?? this.db.changeStamp();
    if (hit && t >= hit.at && t < hit.expires && hit.stamp === stamp) return hit.tree;
    return this.readDecks(() => {
      const expires = Math.min(t + DECK_TREE_MS, this.nextDayStart(new Date(t)).getTime());
      const tree = this.buildDeckTree(archived);
      this.deckTrees.set(archived, { tree, at: t, expires, stamp });
      return tree;
    }, true, stamp);
  }
  private deckTrees = new Map<boolean, { tree: ReturnType<Etude["buildDeckTree"]>; at: number; expires: number; stamp: string }>();
  private buildDeckTree(archived: boolean) { return decks.buildDeckTree(this.decksHost, archived); }

  /**
   * What's coming and what's late: the exam deadlines of active decks and the open kanban cards or database rows with dates
   * (src/core/agenda.ts). Read-only, and without the study queues the deck tree counts.
   */
  agenda(opts: { past?: boolean; now?: Date } = {}): Agenda {
    return this.withDeckRead(() => this.buildDeckAgenda(opts));
  }
  private buildDeckAgenda(opts: { past?: boolean; now?: Date }): Agenda { return decks.buildDeckAgenda(this.decksHost, opts); }

  /** The agenda as an iCalendar file (src/core/ics.ts), listing what `agenda` lists. */
  agendaIcs(opts: { past?: boolean; kind?: "exam" | "task" } = {}): string {
    const items = this.agenda({ past: opts.past }).items.filter((i) => !opts.kind || i.kind === opts.kind);
    // A synced deck's id is the same on every device; otherwise the local one.
    const ids = new Map(this.orderedDecks().map((d) => [d.name as string, String(d.sync_id ?? d.id)]));
    return agendaToIcs(items, { now: now(), deckId: (name) => ids.get(name) ?? name });
  }

  /**
   * The archive, one entry per archived deck whose parent isn't archived, with its subdecks folded in:
   * how much of it FSRS predicts is still remembered now (`recall`, over studied cards), when it was
   * last studied, how many cards would be due if it came back, and the predicted recall from the last
   * review to some weeks ahead (`curve`, days relative to now, negative in the past).
   */
  archiveSummary() {
    return computeArchiveSummary(this.statsHost);
  }

  /**
   * Overview numbers for a deck or search. `days` sets the activity window (heatmap, ratings,
   * verdicts); true retention always looks at the last 30 days; the forecast covers 30 days.
   */
  stats(scope: StudyScope = {}, days = 30) {
    return computeStats(this.statsHost, scope, days);
  }

  /**
   * Lightweight summary for Library (`today`, `days`, `streak`, `[today, tomorrow]` forecast),
   * cached against `Db.changeStamp()`, scope, days, and study day.
   */
  libraryStats(scope: StudyScope = {}, days = 14): LibraryStats {
    const d = Math.max(1, Math.min(3660, Math.floor(Number(days) || 14)));
    const t = now();
    const stamp = this.db.changeStamp();
    const dayKey = sched.studyDayKey(this.dayStart(t));
    const scopeKey = JSON.stringify({ deck: scope.deck ?? null, query: scope.query ?? null });
    const key = `${scopeKey}|${d}`;
    const hit = this.libraryStatsCache.get(key);
    const queryFresh = !scope.query || (hit && t.getTime() - hit.at >= 0 && t.getTime() - hit.at < DECK_TREE_MS);
    if (hit && hit.stamp === stamp && hit.dayKey === dayKey && queryFresh) return hit.value;
    const value = computeLibraryStats(this.statsHost, scope, d);
    if (this.libraryStatsCache.size >= 32) this.libraryStatsCache.clear();
    this.libraryStatsCache.set(key, { stamp, dayKey, at: t.getTime(), value });
    return value;
  }
  private libraryStatsCache = new Map<string, { stamp: string; dayKey: string; at: number; value: LibraryStats }>();

  // ------------------------------------------------------------- packs

  /** `ids` imports some of the pack's items under another id (pack id → id here); the Market uses it for ids Sync deleted. */
  importPack(pack: unknown, opts: { dryRun?: boolean; ids?: Record<string, string> } = {}) {
    return importCollectionPack(this.packHost, pack, opts);
  }

  /**
   * Imports an Anki package (.apkg/.colpkg, current or legacy format). Items are keyed by note guid,
   * so importing the same file again updates content instead of duplicating it; cards that already
   * have history keep their scheduling.
   */
  importAnki(source: string | Buffer, opts: { dryRun?: boolean; scheduling?: boolean; deckPrefix?: string } = {}) {
    return importAnkiPackage(this.packHost, source, opts);
  }

  /**
   * What bought decks put in this collection (the Market's install records): their item ids, and the card types that
   * came only with them. Paid content stays out of exports, publishing and sharing; it reaches the buyer's other
   * devices through Sync. Records from before item ids were kept fall back to the decks they installed.
   */
  paidContent(): { items: Set<string>; types: Set<string> } {
    return computePaidContent(this.db);
  }

  exportPack(scope: StudyScope & { name?: string; includeMedia?: boolean } = {}) {
    return exportCollectionPack(this.packHost, scope);
  }
}

export { DEFAULT_PRESET };
