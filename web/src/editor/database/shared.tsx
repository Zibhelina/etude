import { createContext, useContext, useState, type ReactNode } from "react";
import {
  AlignLeft,
  ArrowUpRight,
  AtSign,
  CalendarDays,
  CheckSquare,
  CircleDashed,
  CircleDot,
  Clock,
  Columns3,
  Database,
  File,
  FunctionSquare,
  GalleryHorizontal,
  GanttChart,
  Hash,
  List,
  ListChecks,
  Link2,
  LucideImage,
  Phone,
  Search,
  Table2,
  Type,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NoteIcon, NoteIconPicker } from "../note-icon";
import { t } from "@/lib/i18n";
import type { Note, NoteSummary } from "@/lib/api";
import type { CardEditorProps } from "../kanban-board";
import type {
  DatabaseDoc,
  DatabaseRow,
  DatabaseProperty,
  DatabaseView,
  DatabaseGrouping,
  CellValue,
  PropertyType,
} from "../../../../src/core/database.ts";
import type { queryDatabase } from "../../../../src/core/database-query.ts";
import { toast } from "sonner";

export type { DatabaseDoc, DatabaseRow, DatabaseProperty, DatabaseView, DatabaseGrouping, CellValue, PropertyType };
export type Result = ReturnType<typeof queryDatabase>;
export type Group = Result["groups"][number];
export type Editor = (props: CardEditorProps) => ReactNode;
export type Overrides = { activeViewId?: string; views?: DatabaseView[] };
export interface Workspace {
  db: DatabaseDoc;
  note: Note;
  readonly: boolean;
  view: DatabaseView;
  props: DatabaseProperty[];
  title: DatabaseProperty;
  related: Record<string, DatabaseDoc>;
  choices: NoteSummary[];
  result: Result;
  target(p: DatabaseProperty): DatabaseDoc | undefined;
  update(transform: (db: DatabaseDoc) => DatabaseDoc): boolean;
  setView(patch: Partial<DatabaseView>): void;
  open(id: string | null, side?: boolean): void;
  create(props?: Record<string, CellValue>, template?: string | null): void;
  edit(row: DatabaseRow, patch: Partial<DatabaseRow>): void;
  duplicate(rows: DatabaseRow[]): void;
  setCell(row: DatabaseRow, p: DatabaseProperty, v: CellValue): void;
  property(p?: DatabaseProperty): void;
  filter(p: DatabaseProperty): void;
  order(from: string, to: string): void;
  collapse(group: Group, sub?: boolean): void;
}
export const DatabaseContext = createContext<Workspace | null>(null);
export const useDb = () => useContext(DatabaseContext)!;
export const dt = (key: string) => t("notes.database." + key);
export function groupName(p: DatabaseProperty | undefined, group: Group, interval?: string) {
  if (!group.key) return dt("empty") + (p ? " · " + p.name : "");
  if (p?.type === "checkbox") return dt(group.key === "true" ? "checked" : "unchecked");
  if (p?.type === "date" && interval === "relative") {
    if (group.key === "Older") return t("agent.sidebar.group.older");
    if (group.key === "Later") return t("decks.agenda.groupLater");
    return dt(group.key.toLowerCase().replaceAll(" ", "_"));
  }
  return group.label;
}
export const layouts = {
  table: Table2,
  board: Columns3,
  gallery: GalleryHorizontal,
  list: List,
  calendar: CalendarDays,
  timeline: GanttChart,
};
export const glyphs = {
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
};
export const colors = ["grey", "blue", "green", "teal", "gold", "orange", "red", "pink", "purple"];
export const tone = (name?: string) =>
  name && /^#[\da-f]{6}$/i.test(name) ? name : colors.includes(name ?? "") ? "var(--kb-" + name + ")" : "var(--primary)";
export const message = (err: unknown) => {
  toast.error((err as Error).message);
};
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
      <PopoverContent
        align={align}
        collisionPadding={10}
        sideOffset={7}
        className={"db-ui db-pop " + contentClass + (wide ? " db-wide" : "")}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {typeof body === "function" ? body(() => setOpen(false)) : body}
      </PopoverContent>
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
  style?: React.CSSProperties;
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
  style?: React.CSSProperties;
}) {
  const encoded = value ? value : options.some((o) => o.value === "") ? EMPTY_SELECT : undefined;
  return (
    <Select
      value={encoded}
      onValueChange={(next) => change(next === EMPTY_SELECT ? "" : next)}
    >
      <SelectTrigger aria-label={name} size="sm" className="db-select-trigger" style={style}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="db-ui db-select-pop">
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
      </SelectContent>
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
    (id) => map.get(id) ?? []
  );
}
export function dayKey(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export const shift = (day: string, n: number) =>
  new Date(Date.parse(day.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10) + day.slice(10);
export const isImage = (path: string) => /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(path);
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []);
