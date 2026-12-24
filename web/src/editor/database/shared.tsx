import { createContext, useContext, useState, type Context, type CSSProperties, type ReactNode } from "react";
import {
  AlignLeft,
  ArrowUpRight,
  AtSign,
  BadgeCheck,
  BarChart3,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  CircleDot,
  ClipboardList,
  Clock,
  Columns3,
  Database,
  File,
  FunctionSquare,
  GalleryHorizontal,
  GanttChart,
  Hash,
  Link2,
  List,
  ListChecks,
  LucideImage,
  MousePointerClick,
  Newspaper,
  Phone,
  Search,
  Table2,
  Type,
  UserCheck,
  UserPen,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ChoiceContent, ChoiceTrigger, ToolPopover } from "@/components/ui/workspace";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { NoteIcon, NoteIconPicker } from "../note-icon";
import { t } from "@/lib/i18n";
import type { Note, NoteSummary } from "@/lib/api";
import type { CardEditorProps } from "../kanban-board";
import type {
  ActionPropValue,
  CellValue,
  DatabaseActionStep,
  DatabaseDate,
  DatabaseDoc,
  DatabaseGrouping,
  DatabaseLayout,
  DatabasePerson,
  DatabaseProperty,
  DatabaseRow,
  DatabaseVerification,
  DatabaseView,
  PropertyType,
} from "../../../../src/core/database.ts";
import type { DocNode } from "../../../../src/core/notes-md.ts";
import type { queryDatabase } from "../../../../src/core/database-query.ts";
import { toast } from "sonner";

export type {
  ActionPropValue,
  CellValue,
  DatabaseActionStep,
  DatabaseDate,
  DatabaseDoc,
  DatabaseGrouping,
  DatabaseLayout,
  DatabasePerson,
  DatabaseProperty,
  DatabaseRow,
  DatabaseVerification,
  DatabaseView,
  PropertyType,
};
export type Result = ReturnType<typeof queryDatabase>;
export type Group = Result["groups"][number];
export type Editor = (props: CardEditorProps) => ReactNode;
export type Overrides = { activeViewId?: string; views?: DatabaseView[] };

export interface CreateRowOptions {
  doc?: DocNode;
  open?: boolean;
  actor?: string | null;
  parentId?: string;
  afterRowId?: string;
}

export interface RowMutationOutcome {
  doc: DatabaseDoc;
  addedIds?: string[];
  editedRows?: { rowId: string; changedProps?: string[]; beforeRow?: DatabaseRow }[];
}

export interface WorkspaceData {
  db: DatabaseDoc;
  note: Note;
  readonly: boolean;
  view: DatabaseView;
  props: DatabaseProperty[];
  title: DatabaseProperty;
  related: Record<string, DatabaseDoc>;
  result: Result;
  actor: string;
  target(p: DatabaseProperty): DatabaseDoc | undefined;
  turnIntoPage?: () => void;
  turnIntoInline?: () => void;
}

export interface WorkspaceUi {
  peekingId: string | null;
  peekMode: "side" | "center" | "full";
  customizeLayoutOpen: boolean;
}

/** These never change identity, so anything that only needs actions never re-renders for data. */
export interface WorkspaceActions {
  update(transform: (db: DatabaseDoc) => DatabaseDoc): boolean;
  mutate(transform: (db: DatabaseDoc, ctx: { actor: string }) => RowMutationOutcome | DatabaseDoc, immediate?: boolean): boolean;
  setView(patch: Partial<DatabaseView>): void;
  /** Changes the schema and the current view in one step, including a linked view kept outside the database. */
  updateWithView(transform: (db: DatabaseDoc, viewId: string) => DatabaseDoc): boolean;
  open(id: string | null, side?: boolean): void;
  create(props?: Record<string, CellValue>, template?: string | null, opts?: CreateRowOptions): string | null;
  edit(row: DatabaseRow, patch: Partial<DatabaseRow>): void;
  duplicate(rows: DatabaseRow[]): void;
  setCell(row: DatabaseRow, p: DatabaseProperty, v: CellValue): void;
  property(p?: DatabaseProperty): void;
  filter(p: DatabaseProperty): void;
  order(from: string, to: string): void;
  collapse(group: Group, sub?: boolean): void;
  setPeekMode(mode: "side" | "center" | "full"): void;
  runButton(row: DatabaseRow, prop: DatabaseProperty): Promise<void>;
  verify(
    row: DatabaseRow,
    prop: DatabaseProperty,
    opts: { state: "verified" | "unverified"; days?: number | null; end?: string | null },
  ): void;
  addPersonOption(name: string, email?: string): DatabasePerson;
  setCustomizeLayoutOpen(open: boolean): void;
}

export interface Workspace extends WorkspaceData, WorkspaceUi, WorkspaceActions {
  choices: NoteSummary[];
}

/** What a cell needs. `db`, `note`, `view` and `result` are live reads, so using them does not subscribe to edits. */
export interface WorkspaceCells
  extends Pick<WorkspaceData, "db" | "note" | "view" | "result" | "target" | "readonly">,
    Pick<WorkspaceActions, "open" | "setCell" | "runButton"> {
  wrap: boolean;
}

interface Parts {
  all: Workspace;
  actions: WorkspaceActions;
  catalog: NoteSummary[];
  cells: WorkspaceCells;
  ui: WorkspaceUi;
}

export const ActionsContext = createContext<WorkspaceActions | null>(null);
export const CatalogContext = createContext<NoteSummary[]>([]);
export const CellsContext = createContext<WorkspaceCells | null>(null);
export const DatabaseContext = createContext<Workspace | null>(null);
export const UiContext = createContext<WorkspaceUi | null>(null);

const contexts: { [K in keyof Parts]: Context<Parts[K] | null> | Context<Parts[K]> } = {
  all: DatabaseContext,
  actions: ActionsContext,
  catalog: CatalogContext,
  cells: CellsContext,
  ui: UiContext,
};

/** The whole workspace, or one part of it for components that must not re-render with the rest. */
export function useDb(): Workspace;
export function useDb<K extends keyof Parts>(part: K): Parts[K];
export function useDb(part: keyof Parts = "all") {
  return useContext(contexts[part] as Context<Parts[keyof Parts] | null>)!;
}

function formatFallbackKey(key: string): string {
  const leaf = key.includes(".") ? key.slice(key.lastIndexOf(".") + 1) : key;
  const spaced = leaf
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!spaced) return key;
  return spaced[0].toUpperCase() + spaced.slice(1).toLowerCase();
}

export const dt = (key: string, params?: Record<string, string | number>): string => {
  const full = "notes.database." + key;
  const out = t(full, params);
  if (out === full && t("notes.database.table") !== "notes.database.table") return formatFallbackKey(key);
  return out;
};

export function groupName(p: DatabaseProperty | undefined, group: Group, interval?: string) {
  if (!group.key) return dt("empty") + (p ? " · " + p.name : "");
  if (p?.type === "checkbox") return dt(group.key === "true" ? "checked" : "unchecked");
  if (p?.type === "verification" && (group.key === "verified" || group.key === "expired" || group.key === "unverified")) {
    return dt(group.key);
  }
  if (p?.type === "status" && (group.key === "todo" || group.key === "in_progress" || group.key === "complete")) {
    return dt(group.key);
  }
  if (p?.type === "date" && interval === "relative") {
    if (group.key === "Older") return t("agent.sidebar.group.older");
    if (group.key === "Later") return t("decks.agenda.groupLater");
    return dt(group.key.toLowerCase().replaceAll(" ", "_"));
  }
  return group.label;
}

export const layouts: Record<DatabaseLayout, LucideIcon> = {
  table: Table2,
  board: Columns3,
  gallery: GalleryHorizontal,
  list: List,
  calendar: CalendarDays,
  timeline: GanttChart,
  chart: BarChart3,
  form: ClipboardList,
  feed: Newspaper,
};

export const glyphs: Record<PropertyType, LucideIcon> = {
  title: Type,
  text: AlignLeft,
  number: Hash,
  status: CircleDashed,
  select: CircleDot,
  multi_select: ListChecks,
  checkbox: CheckSquare,
  date: CalendarDays,
  url: Link2,
  email: AtSign,
  phone: Phone,
  files: LucideImage,
  relation: ArrowUpRight,
  rollup: Search,
  formula: FunctionSquare,
  created_time: Clock,
  last_edited_time: Clock,
  unique_id: Hash,
  person: Users,
  created_by: UserCheck,
  last_edited_by: UserPen,
  button: MousePointerClick,
  verification: BadgeCheck,
};

export const colors = ["grey", "blue", "green", "teal", "gold", "orange", "red", "pink", "purple", "brown"] as const;
const COLOR_SET: ReadonlySet<string> = new Set(colors);

export const tone = (name?: string) =>
  name && /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(name)
    ? name
    : name && COLOR_SET.has(name)
      ? "var(--kb-" + name + ")"
      : "var(--primary)";

export const message = (err: unknown) => {
  toast.error(err instanceof Error ? err.message : String(err));
};

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function personInitials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) {
    const chars = [...parts[0]];
    return chars.slice(0, 2).join("").toUpperCase();
  }
  const first = [...parts[0]][0] ?? "";
  const last = [...parts[parts.length - 1]][0] ?? "";
  return (first + last).toUpperCase() || "?";
}

const peopleIndexes = new WeakMap<DatabasePerson[], { ids: Map<string, DatabasePerson>; names: Map<string, DatabasePerson> }>();
function findPerson(people: DatabasePerson[], id: string): DatabasePerson | undefined {
  let index = peopleIndexes.get(people);
  if (!index) {
    index = { ids: new Map(), names: new Map() };
    for (const person of people) {
      const name = person.name.toLowerCase();
      if (!index.ids.has(person.id)) index.ids.set(person.id, person);
      if (!index.names.has(name)) index.names.set(name, person);
    }
    peopleIndexes.set(people, index);
  }
  return index.ids.get(id) ?? index.names.get(id.toLowerCase());
}

type Option = NonNullable<DatabaseProperty["options"]>[number];
const optionIndexes = new WeakMap<Option[], Map<string, Option>>();
export function findOption(p: DatabaseProperty, id: unknown): Option | undefined {
  if (!p.options || typeof id !== "string") return;
  let index = optionIndexes.get(p.options);
  if (!index) {
    index = new Map();
    for (const option of p.options) if (!index.has(option.id)) index.set(option.id, option);
    optionIndexes.set(p.options, index);
  }
  return index.get(id);
}

export function personLabel(
  db: DatabaseDoc,
  id: string,
): { id: string; name: string; email?: string; color: string; avatar?: string; initials: string } {
  const found = db.people && findPerson(db.people, id);
  const name = found?.name || id;
  const color = found?.color && COLOR_SET.has(found.color)
    ? found.color
    : colors[1 + (hashString(found?.id ?? id) % (colors.length - 1))];
  return {
    id: found?.id ?? id,
    name,
    ...(found?.email ? { email: found.email } : {}),
    color,
    ...(found?.avatar ? { avatar: found.avatar } : {}),
    initials: personInitials(name),
  };
}

const AMBIGUOUS_SCALARS: ReadonlySet<PropertyType> = new Set([
  "number",
  "rollup",
  "formula",
  "checkbox",
  "unique_id",
  "created_time",
  "last_edited_time",
]);

export function isAmbiguousScalar(p: DatabaseProperty): boolean {
  return AMBIGUOUS_SCALARS.has(p.type);
}

export function Glyph({ p }: { p: DatabaseProperty }) {
  if (p.type === "title") return <span aria-hidden className="db-aa">Aa</span>;
  const Icon = glyphs[p.type];
  return <Icon size={15} aria-hidden />;
}

export const label = (row: DatabaseRow, title: DatabaseProperty) => String(row.props[title.id] || dt("untitled"));

export function RowIcon({ row }: { row: DatabaseRow }) {
  return row.icon ? <NoteIcon icon={row.icon} size={18} /> : <File className="db-muted" size={15} />;
}

export function Pop({
  children,
  label,
  body,
  classes = "",
  wide = false,
  align = "start",
  contentClass = "",
  disabled = false,
}: {
  children: ReactNode;
  label: string;
  body: ReactNode | ((close: () => void) => ReactNode);
  classes?: string;
  wide?: boolean;
  align?: "start" | "end";
  contentClass?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={classes} disabled={disabled} title={label} aria-label={label}>
          {children}
        </button>
      </PopoverTrigger>
      <ToolPopover
        align={align}
        collisionPadding={10}
        sideOffset={7}
        className={"db-ui db-pop " + contentClass + (wide ? " db-wide" : "")}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {typeof body === "function" ? body(() => setOpen(false)) : body}
      </ToolPopover>
    </Popover>
  );
}

export function IconPicker({
  icon,
  onPick,
  size = 24,
  locked = false,
}: {
  icon: string | null | undefined;
  onPick: (icon: string | null) => void;
  size?: number;
  locked?: boolean;
}) {
  return (
    <Pop
      disabled={locked}
      label={dt("icon")}
      body={(close) => (
        <NoteIconPicker
          icon={icon ?? null}
          onPick={(x) => {
            onPick(x);
            close();
          }}
          onRemove={() => {
            onPick(null);
            close();
          }}
        />
      )}
    >
      {icon ? <NoteIcon icon={icon} size={size} /> : <Database size={size - 3} strokeWidth={1.6} />}
    </Pop>
  );
}

const EMPTY_SELECT = "__db_empty__";

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  style?: CSSProperties;
}

export function MenuSelect({
  value,
  options,
  change,
  name,
  placeholder,
  style,
}: {
  value?: string;
  options: readonly SelectOption[];
  change: (value: string) => void;
  name?: string;
  placeholder?: string;
  style?: CSSProperties;
}) {
  const encoded = value ? value : options.some((o) => o.value === "") ? EMPTY_SELECT : undefined;
  return (
    <Select
      value={encoded}
      onValueChange={(next) => change(next === EMPTY_SELECT ? "" : next)}
    >
      <ChoiceTrigger aria-label={name} className="db-select-trigger" style={style}>
        <SelectValue placeholder={placeholder} />
      </ChoiceTrigger>
      <ChoiceContent className="db-ui db-select-pop">
        {options.map((o) => (
          <SelectItem
            key={o.value || EMPTY_SELECT}
            value={o.value || EMPTY_SELECT}
            disabled={o.disabled}
            className="db-select-item"
            style={o.style}
          >
            {o.label}
          </SelectItem>
        ))}
      </ChoiceContent>
    </Select>
  );
}

export function Choice<T extends string>({
  value,
  options,
  change,
  name,
  nullable = false,
  raw = false,
}: {
  value?: T;
  options: readonly T[];
  change: (value: T) => void;
  name: string;
  nullable?: boolean;
  raw?: boolean;
}) {
  const items: SelectOption[] = [
    ...(nullable ? [{ value: "", label: dt("none") }] : []),
    ...options.map((x) => ({
      value: x,
      label: raw ? x : dt(name === dt("fit") && x === "cover" ? "fill" : x),
    })),
  ];
  return <MenuSelect name={name} value={value ?? ""} options={items} change={(next) => change(next as T)} />;
}

export function PropertyChoice({
  value,
  options,
  change,
  name,
  nullable = false,
}: {
  value?: string;
  options: DatabaseProperty[];
  change: (value: string) => void;
  name: string;
  nullable?: boolean;
}) {
  const items: SelectOption[] = [
    ...(nullable ? [{ value: "", label: dt("none") }] : []),
    ...options.map((p) => ({ value: p.id, label: p.name })),
  ];
  return (
    <MenuSelect
      name={name}
      value={value ?? ""}
      placeholder={nullable ? dt("none") : dt("choose")}
      options={items}
      change={change}
    />
  );
}

export function moved<T>(items: T[], from: number, to: number) {
  const list = [...items];
  if (from >= 0 && to >= 0 && to < list.length) list.splice(to, 0, ...list.splice(from, 1));
  return list;
}

export function Reorder({ i, n, move }: { i: number; n: number; move: (to: number) => void }) {
  return (
    <>
      <button type="button" title={dt("up")} disabled={!i} onClick={() => move(i - 1)}>
        <ChevronUp size={15} />
      </button>
      <button type="button" title={dt("down")} disabled={i === n - 1} onClick={() => move(i + 1)}>
        <ChevronDown size={15} />
      </button>
    </>
  );
}

export function fieldOrder(db: DatabaseDoc, view: DatabaseView) {
  const map = new Map(db.properties.map((p) => [p.id, p]));
  return [...new Set([db.properties.find((p) => p.type === "title")!.id, ...(view.propertyOrder ?? []), ...map.keys()])].flatMap(
    (id) => map.get(id) ?? [],
  );
}

export function dayKey(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const shift = (day: string, n: number) =>
  new Date(Date.parse(day.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10) + day.slice(10);

export const isImage = (path: string) => /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(path);

export const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []);

/** Returns a schema-valid default ActionPropValue for button steps and automations. */
export function defaultActionPropValue(prop: DatabaseProperty | undefined): ActionPropValue {
  if (!prop) return "";
  switch (prop.type) {
    case "checkbox":
      return true;
    case "number":
      return 0;
    case "date":
      return "@today";
    case "person":
      return "@me";
    case "multi_select":
      return prop.options?.[0]?.id ? [prop.options[0].id] : [];
    case "relation":
    case "files":
      return [];
    case "verification":
      return { state: "unverified" };
    case "select":
    case "status":
      return prop.options?.[0]?.id ?? "";
    default:
      return "";
  }
}

/** Converts a YYYY-MM-DD expiry picker date to a local end-of-day ISO timestamp so same-day expiry stays valid. */
export function toVerifyEndIso(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!trimmed) return "";
  if (trimmed.includes("T")) return trimmed;
  const parsed = new Date(trimmed + "T23:59:59.999");
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : trimmed;
}

/** Formats a stored verification expiry timestamp back to a YYYY-MM-DD value for `<input type="date">`. */
export function verifyEndToDateInput(end: string | null | undefined): string {
  if (!end) return "";
  if (!end.includes("T")) return end.slice(0, 10);
  const parsed = new Date(end);
  return Number.isFinite(parsed.getTime()) ? dayKey(parsed) : end.slice(0, 10);
}
