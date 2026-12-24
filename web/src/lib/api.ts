// Typed client for the Etude API. Requests live in api/*, by domain; this puts them together as `api`.
import { invalidateApiCache, call, read } from "./api/client";
import { settingsApi } from "./api/settings";
import { appApi } from "./api/app";
import { calendarApi } from "./api/calendar";
import { cardTypesApi } from "./api/card-types";
import { coursesApi } from "./api/courses";
import { databasesApi } from "./api/databases";
import { decksApi } from "./api/decks";
import { foldersApi } from "./api/folders";
import { itemsApi } from "./api/items";
import { marketApi } from "./api/market";
import { notesApi } from "./api/notes";
import { pluginsApi } from "./api/plugins";
import { statsApi } from "./api/stats";
import { studyApi } from "./api/study";
import { telemetryApi } from "./api/telemetry";
import { themesApi } from "./api/themes";

export const api = {
  ...appApi,
  ...calendarApi,
  ...cardTypesApi,
  ...coursesApi,
  ...databasesApi,
  ...decksApi,
  ...foldersApi,
  ...itemsApi,
  ...marketApi,
  ...notesApi,
  ...pluginsApi,
  ...statsApi,
  ...studyApi,
  ...telemetryApi,
  ...themesApi,
  ...settingsApi({ call, read, invalidate: invalidateApiCache }),
};

export { ApiError, invalidateApiCache, peekSettings } from "./api/client";
export { KANBAN_COLORS } from "./api/notes";
export { humanInterval, RATING_LABEL, relative, STATE_NAMES } from "./intervals";
export { isFsId } from "./note-revision";
export type { AiConsentStatus } from "./api/settings";
export type { ItemReceipt } from "./composer";
export type { NotionImportResult, NotionPreview } from "../../../src/core/notion-types.ts";
export type { ViewTarget, ViewCommand, ViewShell, UpdateCommit, UpdateStatus, ThemeData } from "./api/types/app";
export type { AgendaItem, Agenda, CalendarSource, CalendarEventStatus, CalendarEditScope, CalendarInfo, CalendarEvent, CalendarOccurrence, CalendarEventInput, CalendarImportResult } from "./api/types/calendar";
export type { FieldSpec, LeftoverReport, CleanupReport, CardType, TypeSummary } from "./api/types/card-types";
export type { CourseLessonOutlineInfo, CourseManifestInfo, CourseProgressInfo, InstalledCourseInfo } from "./api/types/courses";
export type { PresetConfig, SchedulerOption, DeckDetail, SchedulerSummary, DeckHomeSpec, DeckHomeSubdeck, DeckHomeData, DeckNode, DeckSkinSlot, DeckSkinBundle, ArchivedDeck, DeckFace, Preset } from "./api/types/decks";
export type { SearchRow, ItemEditProposal, StoredMedia, ItemDetail, AnkiImportReport } from "./api/types/items";
export type { MarketKind, MarketMeta, MarketSummary, MarketEntry, MarketListing, ComingSoonEntry, MarketFile, PublishInput, PublishResult, MarketInstallReport, MarketInstallResult } from "./api/types/market";
export type { CanvasScene, NoteSummary, LocalInfo, SyncedFolder, FolderLink, LocalFolder, FolderStamps, NotePreview, NoteLook, NoteDoc, NoteGraph, Note, KanbanColor, KanbanLabel, KanbanColumn, KanbanCard, KanbanBoard } from "./api/types/notes";
export type { PluginScreenInfo, PluginManifestInfo, InstalledPluginInfo, BundledPluginInfo } from "./api/types/plugins";
export type { ConceptRow, ConceptMap, LevelState, LearnerSummary, PracticeMetric, PracticeCard, LibraryStats, Stats, StatsDeck, StatsScheduler } from "./api/types/stats";
export type { Rating, Verdict, Grade, Counts, WatchEntry, StudyCard, Scope, OptimizeResult } from "./api/types/study";
export type { FeedbackKind, FeedbackInput, FeedbackPayload, ActivityKind, ActivityEntry, ActivityStatus, ActivitySummary } from "./api/types/telemetry";
