import { useCallback, useMemo, useRef, useState } from "react";
import { api, type SearchRow } from "@/lib/api";
import { CHIPS, FLAG, PAGE, REFRESH_BATCH, STAGES, quote } from "./query";
import type { Dispatch, SetStateAction } from "react";

interface BrowseSearchInput {
  phone: boolean;
  query: string;
  chips: Set<string>;
  deckF: string;
  typeF: string;
  tagF: string;
  order: string;
  reverse: boolean;
  rows: SearchRow[];
  setRows: Dispatch<SetStateAction<SearchRow[]>>;
  total: number;
  setTotal: Dispatch<SetStateAction<number>>;
  setResultQuery: Dispatch<SetStateAction<string | null>>;
  setOnlyArchived: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setCursor: Dispatch<SetStateAction<string | null>>;
  setChecked: Dispatch<SetStateAction<Set<string>>>;
  setLibrary: Dispatch<SetStateAction<number | null>>;
}

export function useBrowseSearch({ phone, query, chips, deckF, typeF, tagF, order, reverse, rows, setRows, total, setTotal, setResultQuery, setOnlyArchived, setError, setCursor, setChecked, setLibrary }: BrowseSearchInput) {
  const fullQuery = useMemo(() => {
    const on = CHIPS.filter(([k]) => chips.has(k));
    const stages = phone ? [] : on.filter(([k]) => STAGES.has(k)).map(([, , q]) => q);
    const narrow = on.filter(([k]) => phone || !STAGES.has(k)).map(([, , q]) => q);
    const extra = [stages.length > 1 ? `(${stages.join(" OR ")})` : stages[0], ...narrow, chips.has(FLAG) && `tag:${FLAG}`, deckF && `deck:${quote(deckF)}`, typeF && `type:${quote(typeF)}`, tagF && `tag:${quote(tagF)}`].filter(Boolean);
    if (!extra.length) return query;
    return [query.trim() ? `(${query.trim()})` : "", ...extra].filter(Boolean).join(" ");
  }, [query, chips, deckF, typeF, tagF, phone]);
  const filtered = chips.size > 0 || !!deckF || !!typeF || !!tagF;

  const [loadingMore, setLoadingMore] = useState(false);
  type SearchRequest = { target: number; mode: "reset" | "refresh" | "more" };
  const pending = useRef<SearchRequest | null>(null);
  const run = useCallback(async (q = fullQuery, targetCount?: number) => {
    const request: SearchRequest = targetCount === undefined || pending.current?.mode === "reset"
      ? { target: PAGE, mode: "reset" }
      : { target: Math.max(targetCount, pending.current?.target ?? 0), mode: pending.current?.mode ?? "refresh" };
    pending.current = request;
    setLoadingMore(request.mode !== "refresh");
    try {
      const collected: SearchRow[] = [];
      const seen = new Set<number>();
      let offset = 0;
      let totalCount = 0;
      while (offset < request.target) {
        const chunk = Math.min(REFRESH_BATCH, request.target - offset);
        const r = await api.search(q, { limit: chunk, offset, order, reverse });
        if (pending.current !== request) return;
        totalCount = r.total;
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            collected.push(row);
          }
        }
        offset += r.rows.length;
        if (r.rows.length < chunk || offset >= r.total) break;
      }
      // Blank Browse excludes individually archived items. Don't hide the way back to them.
      const archived = !q.trim() && !totalCount && (await api.search("is:archived", { limit: 0 })).total > 0;
      if (pending.current !== request) return;
      setOnlyArchived(archived);
      setResultQuery(q);
      if (!q.trim()) setLibrary(totalCount);
      // Never apply a bulk action to invisible items left over from a different result set.
      const visible = new Set(collected.map((r) => r.itemId));
      setChecked((current) => current.size ? new Set([...current].filter((id) => visible.has(id))) : current);
      setCursor((current) => current && visible.has(current) ? current : null);
      setRows(collected);
      setTotal(totalCount);
      setError(null);
    } catch (e) {
      if (pending.current !== request) return;
      setError((e as Error).message);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [fullQuery, order, reverse]);
  const loadMore = useCallback(async () => {
    if (loadingMore || rows.length >= total || (pending.current && pending.current.mode !== "refresh")) return;
    const target = rows.length + PAGE;
    setLoadingMore(true);
    // Let a refresh read the next page at its own offset, keeping the entire window in order.
    if (pending.current) {
      pending.current.target = target;
      pending.current.mode = "more";
      return;
    }
    const request: SearchRequest = { target, mode: "more" };
    pending.current = request;
    try {
      const r = await api.search(fullQuery, { limit: PAGE, offset: rows.length, order, reverse });
      if (pending.current !== request) return;
      setTotal(r.total);
      setRows((prev) => {
        const seen = new Set(prev.map((x) => x.cardId));
        const next = [...prev];
        for (const row of r.rows) {
          if (!seen.has(row.cardId)) {
            seen.add(row.cardId);
            next.push(row);
          }
        }
        return next;
      });
      setError(null);
    } catch (e) {
      if (pending.current !== request) return;
      setError((e as Error).message);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoadingMore(false);
      }
    }
  }, [loadingMore, rows.length, total, fullQuery, order, reverse]);
  return { run, fullQuery, pending, setLoadingMore, loadMore, filtered, loadingMore };
}
