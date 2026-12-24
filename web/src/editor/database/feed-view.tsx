import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  ExternalLink,
  Newspaper,
  Plus,
  Send,
} from "lucide-react";
import { currentLocale, intlLocale } from "@/lib/i18n";
import {
  isComputed,
  type CellValue,
  type DatabaseProperty,
  type DatabaseRow,
  type DatabaseView,
} from "../../../../src/core/database.ts";
import {
  databaseDocText,
  formatDateValue,
  type ResolvedVerification,
} from "../../../../src/core/database-query.ts";
import { markdownToDoc, type DocNode } from "../../../../src/core/notes-md.ts";
import { Media, Pill, Value } from "./cell";
import {
  dt,
  Glyph,
  groupName,
  isImage,
  label,
  personLabel,
  Pop,
  RowIcon,
  strings,
  tone,
  useDb,
  type Group,
  type Result,
} from "./shared";
import { rowInputs, sameInputs, type RowInputs } from "./row-inputs";

interface ExcerptLine {
  kind: "heading" | "item" | "quote" | "code" | "paragraph";
  text: string;
}

function inlineText(node: DocNode): string {
  return databaseDocText({ type: "doc", content: [node] }).replace(/\s+/g, " ").trim();
}

const EXCERPT_CAP = 40;

export function extractExcerptBlocks(doc: DocNode): ExcerptLine[] {
  const lines: ExcerptLine[] = [];
  const walk = (nodes: DocNode[] | undefined, orderedStart?: number) => {
    if (!nodes) return;
    let orderIdx = orderedStart ?? 1;
    for (const node of nodes) {
      if (lines.length >= EXCERPT_CAP) return;
      switch (node.type) {
        case "heading": {
          const text = inlineText(node);
          if (text) lines.push({ kind: "heading", text });
          break;
        }
        case "paragraph": {
          const text = inlineText(node);
          if (text) lines.push({ kind: "paragraph", text });
          break;
        }
        case "bulletList": {
          for (const item of node.content ?? []) {
            if (lines.length >= EXCERPT_CAP) return;
            const text = inlineText(item);
            if (text) lines.push({ kind: "item", text: `• ${text}` });
          }
          break;
        }
        case "orderedList": {
          let n = typeof node.attrs?.start === "number" ? node.attrs.start : 1;
          for (const item of node.content ?? []) {
            if (lines.length >= EXCERPT_CAP) return;
            const text = inlineText(item);
            if (text) lines.push({ kind: "item", text: `${n}. ${text}` });
            n++;
          }
          break;
        }
        case "taskList": {
          for (const item of node.content ?? []) {
            if (lines.length >= EXCERPT_CAP) return;
            const checked = Boolean(item.attrs?.checked);
            const text = inlineText(item);
            if (text) lines.push({ kind: "item", text: `${checked ? "☑" : "☐"} ${text}` });
          }
          break;
        }
        case "blockquote":
        case "callout": {
          const text = inlineText(node);
          if (text) lines.push({ kind: "quote", text });
          break;
        }
        case "codeBlock": {
          const text = inlineText(node);
          if (text) lines.push({ kind: "code", text });
          break;
        }
        default: {
          if (node.content?.length) {
            walk(node.content, orderIdx);
          } else {
            const text = inlineText(node);
            if (text) lines.push({ kind: "paragraph", text });
          }
          orderIdx++;
          break;
        }
      }
    }
  };
  walk(doc.content);
  return lines;
}

function isResolvedVerification(v: unknown): v is ResolvedVerification {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    "status" in v &&
    ((v as ResolvedVerification).status === "verified" ||
      (v as ResolvedVerification).status === "expired" ||
      (v as ResolvedVerification).status === "unverified")
  );
}

function FeedCover({ cover, fit }: { cover: string; fit?: "cover" | "contain" }) {
  const isFile = cover.startsWith("files/");
  const isGrad = /^(linear|radial)-gradient\(/.test(cover);
  return (
    <div
      style={{
        width: "100%",
        aspectRatio: "16 / 9",
        maxHeight: 260,
        borderRadius: 10,
        border: "1px solid var(--et-hairline)",
        overflow: "hidden",
        background: isFile ? "var(--background)" : isGrad ? cover : tone(cover),
      }}
    >
      {isFile && <Media file={cover} fit={fit ?? "cover"} preview />}
    </div>
  );
}

function FeedGroupHeader({ group }: { group: Group }) {
  const { view, db, collapse } = useDb();
  const p = db.properties.find((prop) => prop.id === view.group?.propertyId);
  const option = p?.options?.find((o) => o.id === group.key);
  const name = groupName(p, group, view.group?.interval);
  return (
    <button type="button" aria-expanded={!group.collapsed} className="db-group" onClick={() => collapse(group, false)}>
      {group.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
      {option ? <Pill option={option} /> : name}
      <small style={{ fontVariantNumeric: "tabular-nums" }}>{group.rows.length}</small>
    </button>
  );
}

function FeedExcerpt({ doc, maxLines }: { doc: DocNode; maxLines: number }) {
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => extractExcerptBlocks(doc), [doc]);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || expanded || maxLines <= 0) return;
    setClamped(el.scrollHeight > el.clientHeight + 2 || lines.length > maxLines);
  }, [lines, maxLines, expanded]);

  if (!lines.length || maxLines === 0) return null;

  const clampStyle: CSSProperties =
    !expanded && maxLines > 0
      ? {
          display: "-webkit-box",
          WebkitLineClamp: maxLines,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }
      : {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div
        ref={bodyRef}
        style={{
          fontSize: 13.8,
          lineHeight: 1.56,
          color: "var(--quiet)",
          overflowWrap: "anywhere",
          ...clampStyle,
        }}
      >
        {lines.map((line, i) => {
          if (line.kind === "heading") {
            return (
              <div key={i} style={{ color: "var(--foreground)", fontWeight: 580, marginBottom: 2 }}>
                {line.text}
              </div>
            );
          }
          if (line.kind === "code") {
            return (
              <div key={i} className="db-code" style={{ opacity: 0.9, marginBottom: 2 }}>
                {line.text}
              </div>
            );
          }
          if (line.kind === "quote") {
            return (
              <div key={i} style={{ fontStyle: "italic", marginBottom: 2 }}>
                “{line.text}”
              </div>
            );
          }
          return (
            <div key={i} style={{ marginBottom: 2 }}>
              {line.text}
            </div>
          );
        })}
      </div>
      {(clamped || expanded) && (
        <button
          type="button"
          className="db-feed-more"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
        >
          {expanded ? dt("showLess") : dt("showMore")}
        </button>
      )}
    </div>
  );
}

interface FeedCardProps {
  row: DatabaseRow;
  footerProps: DatabaseProperty[];
  verifyProp: DatabaseProperty | undefined;
  subitemCount: number;
  excerptLines: number;
  showCover: boolean;
  showAuthor: boolean;
  locale: string;
  title: DatabaseProperty;
  actor: string;
  fit?: DatabaseView["fit"];
  peeking: boolean;
  rowColor?: string;
  inputs?: RowInputs;
}

const FeedCard = memo(function FeedCard({
  row,
  footerProps,
  verifyProp,
  subitemCount,
  excerptLines,
  showCover,
  showAuthor,
  locale,
  title,
  actor,
  fit,
  peeking,
  rowColor,
}: FeedCardProps) {
  const cells = useDb("cells");
  const { db, result, readonly, open } = cells;
  const { duplicate, edit } = useDb("actions");
  const canEdit = !readonly && !db.locked;
  const author = useMemo(() => personLabel(db, row.createdBy ?? actor), [cells, row.createdBy, actor]);
  const createdShort = useMemo(
    () => formatDateValue(row.created, { type: "created_time", dateFormat: "relative", timeFormat: "12_hour" }, locale),
    [row.created, locale],
  );
  const createdFull = useMemo(
    () => formatDateValue(row.created, { type: "created_time", dateFormat: "full", timeFormat: "12_hour" }, locale),
    [row.created, locale],
  );

  const coverPath = useMemo(() => {
    if (!showCover) return null;
    if (row.cover) return row.cover;
    for (const p of db.properties) {
      if (p.type !== "files") continue;
      const img = strings(row.props[p.id]).find(isImage);
      if (img) return img;
    }
    return null;
  }, [showCover, row.cover, row.props, db.properties]);

  const verifyValue = verifyProp ? result.values[row.id]?.[verifyProp.id] : undefined;
  const showHeaderVerify =
    !!verifyProp && isResolvedVerification(verifyValue) && verifyValue.status !== "unverified";

  const populatedFooterProps = useMemo(
    () =>
      footerProps.filter((p) => {
        if (showHeaderVerify && p.id === verifyProp?.id) return false;
        const val = isComputed(p.type) ? result.values[row.id]?.[p.id] : row.props[p.id];
        if (p.type === "checkbox") return true;
        if (p.type === "button") return true;
        if (val == null || val === "") return false;
        if (Array.isArray(val) && val.length === 0) return false;
        return true;
      }),
    [footerProps, showHeaderVerify, verifyProp?.id, result.values, row.id, row.props],
  );

  const cardStyle: CSSProperties | undefined = rowColor
    ? ({
        "--row-tint": tone(rowColor),
        background: `color-mix(in oklab, ${tone(rowColor)} var(--db-card-tint-mix, 12%), var(--et-tile-bg))`,
      } as CSSProperties)
    : undefined;

  return (
    <article
      className={"db-feed-card" + (rowColor ? " db-row-tinted" : "")}
      data-peeking={peeking ? "true" : undefined}
      style={cardStyle}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
        open(row.id, true);
      }}
    >
      {/* 1. Meta Header */}
      <div className="db-feed-card-head">
        <div className="db-line" style={{ gap: 8, flexWrap: "wrap" }}>
          {showAuthor && (
            <div className="db-feed-author">
              <span
                className="db-person-avatar"
                aria-hidden
                style={{ "--tone": tone(author.color) } as CSSProperties}
              >
                {author.initials}
              </span>
              <span style={{ fontWeight: 540, color: "var(--foreground)" }}>{author.name}</span>
            </div>
          )}
          <time
            dateTime={row.created}
            title={createdFull}
            className="db-muted"
            style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}
          >
            {createdShort}
          </time>
          {showHeaderVerify && verifyProp && (
            <span className="db-badge">
              <Value row={row} p={verifyProp} compact />
            </span>
          )}
        </div>
        <div className="db-line db-hover" style={{ gap: 2, flexShrink: 0 }}>
          <button
            type="button"
            className="db-feed-icon-btn"
            title={dt("open")}
            aria-label={dt("open")}
            onClick={() => open(row.id, true)}
          >
            <ExternalLink size={14} />
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                className="db-feed-icon-btn"
                title={dt("duplicate")}
                aria-label={dt("duplicate")}
                onClick={() => duplicate([row])}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="db-feed-icon-btn"
                title={dt("archive")}
                aria-label={dt("archive")}
                onClick={() => edit(row, { archived: true })}
              >
                <Archive size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* 2. Clickable Title */}
      <button
        type="button"
        className="db-feed-title-btn"
        onClick={() => open(row.id, true)}
      >
        <RowIcon row={row} />
        <span style={{ overflowWrap: "anywhere", textAlign: "left" }}>{label(row, title)}</span>
      </button>

      {/* 3. Optional Cover / Image Preview */}
      {coverPath && <FeedCover cover={coverPath} fit={fit} />}

      {/* 4. Rich Body Excerpt */}
      <FeedExcerpt doc={row.doc} maxLines={excerptLines} />

      {/* 5. Compact Property Footer Strip */}
      {(populatedFooterProps.length > 0 || subitemCount > 0) && (
        <div className="db-feed-meta" style={{ paddingTop: 10 }}>
          <div className="db-badges" style={{ flex: 1 }}>
            {populatedFooterProps.map((p) => (
              <span className="db-badge" title={p.name} key={p.id}>
                <Value row={row} p={p} compact showLabel />
              </span>
            ))}
          </div>
          {subitemCount > 0 && (
            <button
              type="button"
              className="db-feed-sub-btn"
              title={`${subitemCount} ${dt("subitems")}`}
              onClick={() => open(row.id, true)}
            >
              <CornerDownRight size={12} />
              <span>{subitemCount}</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}, (a, b) => {
  const keys = Object.keys({ ...a, ...b }) as (keyof FeedCardProps)[];
  return keys.every((key) => (key === "inputs" ? sameInputs(a.inputs, b.inputs) : Object.is(a[key], b[key])));
});

/** Owns the draft of a new entry, so typing in it does not redraw the feed. */
function FeedComposer({ focusRef }: { focusRef: RefObject<(() => void) | null> }) {
  const { db, title: titleProp, readonly, open, create, actor } = useDb();
  const canEdit = !readonly && !db.locked;
  const [expanded, setExpanded] = useState(false);
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [postProps, setPostProps] = useState<Record<string, CellValue>>({});
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    focusRef.current = () => {
      setExpanded(true);
      requestAnimationFrame(() => titleInputRef.current?.focus());
    };
    return () => {
      focusRef.current = null;
    };
  }, [focusRef]);

  const quickProps = useMemo(() => {
    const picked: DatabaseProperty[] = [];
    const status = db.properties.find((p) => p.type === "status");
    if (status) picked.push(status);
    const select = db.properties.find((p) => p.type === "select");
    if (select) picked.push(select);
    const multi = db.properties.find((p) => p.type === "multi_select");
    if (multi) picked.push(multi);
    return picked;
  }, [db.properties]);

  const me = useMemo(() => personLabel(db, actor), [db, actor]);
  const canPost = postTitle.trim().length > 0 || postBody.trim().length > 0;

  const submitPost = (openAfter = false) => {
    if (!canEdit || (!canPost && !openAfter)) return;
    const trimmedTitle = postTitle.trim();
    const trimmedBody = postBody.trim();
    const doc: DocNode = trimmedBody ? markdownToDoc(trimmedBody) : { type: "doc", content: [] };
    const nextProps: Record<string, CellValue> = {
      ...postProps,
      ...(trimmedTitle ? { [titleProp.id]: trimmedTitle } : {}),
    };
    const id = create(nextProps, null, { doc, open: false });
    if (!id) return;
    setPostTitle("");
    setPostBody("");
    setPostProps({});
    setExpanded(false);
    if (openAfter) open(id, true);
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      submitPost(false);
    } else if (e.key === "Escape" && !postTitle && !postBody) {
      setExpanded(false);
      (e.target as HTMLElement).blur();
    }
  };

  return (
    <div
      className="db-feed-compose"
      style={!expanded ? { padding: "8px 12px", gap: 0 } : undefined}
    >
      <div className="db-line" style={{ gap: 10 }}>
        <span
          className="db-person-avatar"
          aria-hidden
          style={{ "--tone": tone(me.color), width: 24, height: 24, fontSize: 10.5 } as CSSProperties}
        >
          {me.initials}
        </span>
        <input
          ref={titleInputRef}
          type="text"
          className="db-name"
          aria-label={dt("newEntry")}
          placeholder={dt("writeNewEntry")}
          value={postTitle}
          style={{
            flex: 1,
            fontSize: expanded ? 16 : 14,
            fontWeight: expanded ? 600 : 450,
            background: "transparent",
            border: 0,
            padding: "4px 0",
          }}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            if (!expanded) setExpanded(true);
            setPostTitle(e.target.value);
          }}
          onKeyDown={handleComposerKeyDown}
        />
        {!expanded && (
          <button
            type="button"
            className="db-primary db-feed-post-btn"
            disabled={!canPost}
            onClick={() => submitPost(false)}
          >
            {dt("post")}
          </button>
        )}
      </div>

      {expanded && (
        <>
          <textarea
            rows={3}
            aria-label={dt("entryBody")}
            placeholder={dt("writeMarkdownBody")}
            value={postBody}
            style={{
              width: "100%",
              resize: "vertical",
              background: "var(--background)",
              fontSize: 13.8,
              lineHeight: 1.55,
            }}
            onChange={(e) => setPostBody(e.target.value)}
            onKeyDown={handleComposerKeyDown}
          />

          {/* Quick Property Pills + Submit Row */}
          <div className="db-line" style={{ flexWrap: "wrap", gap: 6, justifyContent: "space-between" }}>
            <div className="db-line" style={{ flexWrap: "wrap", gap: 6 }}>
              {quickProps.map((p) => {
                const opts = p.options ?? [];
                const current = postProps[p.id];
                const isMulti = p.type === "multi_select";
                const pickedIds = isMulti ? strings(current) : current ? [String(current)] : [];
                const pickedOpts = pickedIds.flatMap((id) => {
                  const o = opts.find((x) => x.id === id);
                  return o ? [o] : [];
                });
                return (
                  <Pop
                    key={p.id}
                    label={p.name}
                    body={(close) => (
                      <div className="db-options">
                        {opts.map((o) => {
                          const active = pickedIds.includes(o.id);
                          return (
                            <button
                              key={o.id}
                              type="button"
                              className="db-action"
                              onClick={() => {
                                if (isMulti) {
                                  setPostProps((prev) => ({
                                    ...prev,
                                    [p.id]: active ? pickedIds.filter((x) => x !== o.id) : [...pickedIds, o.id],
                                  }));
                                } else {
                                  setPostProps((prev) => ({ ...prev, [p.id]: active ? null : o.id }));
                                  close();
                                }
                              }}
                            >
                              <Pill option={o} />
                              {active && <Check className="ml-auto" size={14} />}
                            </button>
                          );
                        })}
                        {!opts.length && <small>{dt("noOptions")}</small>}
                      </div>
                    )}
                  >
                    <Glyph p={p} />
                    {pickedOpts.length > 0 ? (
                      pickedOpts.slice(0, 2).map((o) => <Pill key={o.id} option={o} />)
                    ) : (
                      <span>{p.name}</span>
                    )}
                  </Pop>
                );
              })}
            </div>

            <div className="db-line" style={{ gap: 6, marginLeft: "auto" }}>
              <button
                type="button"
                style={{ fontSize: 12.5 }}
                onClick={() => {
                  setExpanded(false);
                  setPostTitle("");
                  setPostBody("");
                  setPostProps({});
                }}
              >
                {dt("cancel")}
              </button>
              <button
                type="button"
                style={{ border: "1px solid var(--et-tile-border)", color: "var(--foreground)", fontSize: 12.5 }}
                onClick={() => submitPost(true)}
              >
                <ExternalLink size={13} />
                {dt("openFull")}
              </button>
              <button
                type="button"
                className="db-primary db-feed-post-btn"
                disabled={!canPost}
                aria-keyshortcuts="Meta+Enter Control+Enter"
                onClick={() => submitPost(false)}
              >
                <Send size={13} />
                {dt("post")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Rows the feed can show. Hidden and collapsed groups keep theirs out of "Load more". */
export function feedRowCount(result: Pick<Result, "rows" | "groups">, grouped: boolean): number {
  if (!grouped) return result.rows.length;
  return result.groups.reduce((n, g) => (g.hidden || g.collapsed ? n : n + g.rows.length), 0);
}

export function FeedView() {
  const { db, view, props: visibleProps, title: titleProp, result, readonly, create, actor, peekingId } = useDb();
  const cells = useDb("cells");
  const focusComposer = useRef<(() => void) | null>(null);
  const inputsOf = useMemo(() => rowInputs(db, db.properties, result, cells.note.id), [db, result, cells]);
  const canEdit = !readonly && !db.locked;
  const showComposer = canEdit && view.feed?.showComposer !== false;
  const showCover = view.feed?.showCover !== false;
  const showAuthor = view.feed?.showAuthor !== false;
  const excerptLines = view.feed?.excerptLines ?? 3;
  const locale = intlLocale(currentLocale());

  // Pagination respecting view.loadLimit
  const pageSize = view.loadLimit ?? null;
  const [shownCount, setShownCount] = useState<number>(() => pageSize ?? Number.POSITIVE_INFINITY);
  useEffect(() => {
    setShownCount(pageSize ?? Number.POSITIVE_INFINITY);
  }, [view.id, pageSize]);

  const verifyProp = useMemo(() => db.properties.find((p) => p.type === "verification"), [db.properties]);

  const footerProps = useMemo(
    () =>
      visibleProps.filter(
        (p) =>
          p.type !== "title" &&
          p.type !== "created_time" &&
          p.type !== "created_by",
      ),
    [visibleProps],
  );

  // O(N) subitem counts map across active rows
  const subitemCountByRow = useMemo(() => {
    const counts = new Map<string, number>();
    if (!db.subitems?.enabled) return counts;
    const { parentPropertyId, childPropertyId } = db.subitems;
    const activeIds = new Set(db.rows.filter((r) => !r.archived).map((r) => r.id));
    const childSets = new Map<string, Set<string>>();
    const addEdge = (parentId: string, childId: string) => {
      if (parentId === childId || !activeIds.has(parentId) || !activeIds.has(childId)) return;
      let set = childSets.get(parentId);
      if (!set) {
        set = new Set();
        childSets.set(parentId, set);
      }
      set.add(childId);
    };
    for (const row of db.rows) {
      if (row.archived) continue;
      for (const cid of strings(row.props[childPropertyId])) addEdge(row.id, cid);
      const pid = strings(row.props[parentPropertyId])[0];
      if (pid) addEdge(pid, row.id);
    }
    for (const [pid, set] of childSets) counts.set(pid, set.size);
    return counts;
  }, [db.rows, db.subitems]);

  // Apply pagination across ungrouped or grouped results
  const totalRows = result.rows.length;
  const grouped = !!view.group && result.groups.length > 0;
  const remainingCount = Math.max(0, feedRowCount(result, grouped) - shownCount);

  const card = (row: DatabaseRow) => (
    <FeedCard
      key={row.id}
      row={row}
      footerProps={footerProps}
      verifyProp={verifyProp}
      subitemCount={subitemCountByRow.get(row.id) ?? 0}
      excerptLines={excerptLines}
      showCover={showCover}
      showAuthor={showAuthor}
      locale={locale}
      title={titleProp}
      actor={actor}
      fit={view.fit}
      peeking={peekingId === row.id}
      rowColor={result.rowColors?.[row.id]}
      inputs={inputsOf?.(row)}
    />
  );

  const renderGroupedFeed = () => {
    let budget = shownCount;
    return result.groups.filter((g) => !g.hidden).map((g) => {
      if (g.collapsed) {
        return (
          <section key={g.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <FeedGroupHeader group={g} />
          </section>
        );
      }
      const take = Number.isFinite(budget) ? Math.max(0, Math.min(g.rows.length, budget)) : g.rows.length;
      if (Number.isFinite(budget)) budget -= take;
      const slice = g.rows.slice(0, take);
      if (g.rows.length > 0 && slice.length === 0) return null;
      return (
        <section key={g.key} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <FeedGroupHeader group={g} />
          {slice.map(card)}
        </section>
      );
    });
  };

  const flatRows = Number.isFinite(shownCount) ? result.rows.slice(0, shownCount) : result.rows;

  return (
    <div className="db-feed-wrap">
      {/* Quick-Post Composer */}
      {showComposer && <FeedComposer focusRef={focusComposer} />}

      {/* Feed Stream */}
      {totalRows === 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            gap: 10,
            padding: "42px 18px",
            borderRadius: 14,
            border: "1px dashed var(--et-tile-border)",
          }}
        >
          <Newspaper size={26} className="db-muted" />
          <strong style={{ fontSize: 15, fontWeight: 580 }}>{dt("feedEmpty")}</strong>
          <p className="db-muted" style={{ margin: 0, maxWidth: 380, fontSize: 13.5 }}>
            {showComposer ? dt("feedEmptyComposerHint") : dt("feedEmptyHint")}
          </p>
          {showComposer ? (
            <button
              type="button"
              className="db-primary"
              style={{ marginTop: 4 }}
              onClick={() => focusComposer.current?.()}
            >
              <Plus size={14} />
              {dt("writeFirstEntry")}
            </button>
          ) : (
            canEdit && (
              <button type="button" className="db-primary" style={{ marginTop: 4 }} onClick={() => create()}>
                <Plus size={14} />
                {dt("newPage")}
              </button>
            )
          )}
        </div>
      ) : grouped ? (
        renderGroupedFeed()
      ) : (
        flatRows.map(card)
      )}

      {/* Load More Pagination */}
      {remainingCount > 0 && (
        <div className="db-line" style={{ justifyContent: "center", paddingTop: 6, gap: 8 }}>
          <button
            type="button"
            style={{
              border: "1px solid var(--et-tile-border)",
              background: "var(--et-tile-bg)",
              color: "var(--foreground)",
              paddingInline: 16,
            }}
            onClick={() => setShownCount((cur) => cur + (pageSize ?? 25))}
          >
            {dt("loadMore")} ({Math.min(remainingCount, pageSize ?? 25)})
          </button>
          {remainingCount > (pageSize ?? 25) && (
            <button
              type="button"
              style={{ fontSize: 12.5 }}
              onClick={() => setShownCount(Number.POSITIVE_INFINITY)}
            >
              {dt("showAll")} ({remainingCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
