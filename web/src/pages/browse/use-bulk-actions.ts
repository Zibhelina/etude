import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useItemEditor } from "@/components/item-editor";
import { api, type ItemDetail, type SearchRow } from "@/lib/api";
import { fmtNumber } from "@/lib/i18n";
import { FLAG, quote } from "./query";
import type { Dispatch, SetStateAction } from "react";
import type { ItemRowData } from "@/components/item-editor";
import type { TranslateParams } from "@/lib/i18n";

interface BulkActionsInput {
  t: (key: string, params?: TranslateParams) => string;
  rows: SearchRow[];
  selected: string | null;
  setSelected: Dispatch<SetStateAction<string | null>>;
  editorRef: ReturnType<typeof useItemEditor>["editorRef"];
  checked: Set<string>;
  changed: () => void;
  items: ItemRowData[];
  endSelect: () => void;
}

export function useBulkActions({ t, rows, selected, setSelected, editorRef, checked, changed, items, endSelect }: BulkActionsInput) {
  // ---------------------------------------------------------------- bulk actions, with Undo where it can be undone
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const runBulk = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const ids = [...checked];
  const pickedRows = useMemo(() => rows.filter((r) => checked.has(r.itemId)), [rows, checked]);
  const after = (msg: string, undo?: () => Promise<unknown>, affected = ids) => {
    if (affected === ids) endSelect();
    const refreshAffected = () => {
      editorRef.current?.refresh(affected);
      changed();
    };
    refreshAffected();
    toast.success(
      msg,
      undo
        ? {
            action: {
              label: t("editor.common.undo"),
              onClick: () => void runBulk(async () => {
                try {
                  await undo();
                  refreshAffected();
                  toast(t("editor.common.undone"));
                } catch (e) {
                  fail(e);
                  refreshAffected();
                }
              }),
            },
          }
        : undefined,
    );
  };
  const fail = (e: unknown) => toast.error((e as Error).message);
  // A bulk action can fail part-way: show what did change.
  const failBulk = (e: unknown) => { fail(e); editorRef.current?.refresh(ids); changed(); };
  const bulkMove = (deck: string) => runBulk(async () => {
    const was = new Map<string, string[]>();
    for (const r of items) if (checked.has(r.itemId)) was.set(r.deck, [...(was.get(r.deck) ?? []), r.itemId]);
    try {
      await api.bulkItems("move", ids, { deck });
      after(t("editor.browse.movedToast", { count: ids.length, n: fmtNumber(ids.length), deck: deck.split("::").pop() ?? deck }), async () => { for (const [d, list] of was) await api.bulkItems("move", list, { deck: d }); });
    } catch (e) { failBulk(e); }
  });
  const bulkTag = (add: string[], remove: string[]) => runBulk(async () => {
    const had = (tag: string) => items.filter((r) => checked.has(r.itemId) && r.tags.includes(tag)).map((r) => r.itemId);
    const undoRemove = add.map((tag) => {
      const before = new Set(had(tag));
      return [tag, ids.filter((id) => !before.has(id))] as const;
    });
    const undoAdd = remove.map((tag) => [tag, had(tag)] as const);
    try {
      await api.bulkItems("tag", ids, { add, remove });
      after(t("editor.browse.taggedToast", { count: ids.length, n: fmtNumber(ids.length) }), async () => {
        for (const [tag, list] of undoRemove) if (list.length) await api.bulkItems("tag", list, { add: [], remove: [tag] });
        for (const [tag, list] of undoAdd) if (list.length) await api.bulkItems("tag", list, { add: [tag], remove: [] });
      });
    } catch (e) { failBulk(e); }
  });
  const bulkSuspend = (on: boolean) => runBulk(async () => {
    const cards = pickedRows.filter((r) => r.suspended !== on).map((r) => r.cardId);
    try {
      await api.bulkCards(on ? "suspend" : "unsuspend", cards);
      after(t(on ? "editor.browse.suspendedToast" : "editor.browse.unsuspendedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkCards(on ? "unsuspend" : "suspend", cards));
    } catch (e) { failBulk(e); }
  });
  const bulkArchive = (on: boolean) => runBulk(async () => {
    const list = items.filter((r) => checked.has(r.itemId) && r.archived !== on).map((r) => r.itemId);
    try {
      await api.bulkItems(on ? "archive" : "unarchive", list);
      after(t(on ? "editor.browse.archivedToast" : "editor.browse.unarchivedToast", { count: ids.length, n: fmtNumber(ids.length) }), () => api.bulkItems(on ? "unarchive" : "archive", list));
    } catch (e) { failBulk(e); }
  });
  const bulkReset = () => runBulk(async () => {
    try {
      await api.bulkCards("reset", pickedRows.map((r) => r.cardId));
      after(t("editor.browse.resetToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { failBulk(e); }
  });
  const bulkReschedule = () => runBulk(async () => {
    try {
      let n = 0;
      for (let i = 0; i < ids.length; i += 100) n += (await api.reschedule({ query: ids.slice(i, i + 100).map((id) => `id:${quote(id)}`).join(" OR ") })).rescheduled;
      after(t("decks.options.rescheduledToast", { count: n, n: fmtNumber(n) }));
    } catch (e) { failBulk(e); }
  });
  const setFlag = (id: string, on: boolean) => runBulk(async () => {
    try {
      await api.bulkItems("tag", [id], { add: on ? [FLAG] : [], remove: on ? [] : [FLAG] });
      editorRef.current?.refresh([id]);
      changed();
    } catch (e) { fail(e); }
  });
  const setSuspended = (item: ItemDetail, on: boolean) => runBulk(async () => {
    const cards = item.cards.filter((c) => Boolean(c.suspended) !== on).map((c) => c.id);
    try {
      await api.bulkCards(on ? "suspend" : "unsuspend", cards);
      after(t(on ? "editor.item.suspendedToast" : "editor.item.unsuspendedToast"), () => api.bulkCards(on ? "unsuspend" : "suspend", cards), [item.id]);
    } catch (e) { fail(e); }
  });
  const bulkDelete = () => runBulk(async () => {
    try {
      await api.bulkItems("delete", ids);
      if (selected && ids.includes(selected)) setSelected(null);
      endSelect();
      changed();
      toast.success(t("editor.browse.deletedToast", { count: ids.length, n: fmtNumber(ids.length) }));
    } catch (e) { failBulk(e); }
  });
  return { bulkSuspend, bulkArchive, bulkMove, bulkTag, bulkDelete, bulkReschedule, bulkReset, setFlag, pickedRows, setSuspended, busy };
}
