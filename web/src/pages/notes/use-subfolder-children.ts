import { useEffect, useState } from "react";
import { api, isFsId, type NoteSummary } from "@/lib/api";
import type { Tree } from "./helpers";

type Entries = NoteSummary[] | null;
const cache = new Map<string, NoteSummary[]>();
const pending = new Map<string, Promise<Entries>>();
const version = (n: NoteSummary) => n.id + "@" + n.updated;

function fetchEntries(want: NoteSummary[]) {
  const missing = want.filter((n) => !pending.has(version(n)) && !cache.has(version(n)));
  for (let i = 0; i < missing.length; i += 24) {
    const batch = missing.slice(i, i + 24);
    const request = api.folderEntries(batch.map((n) => n.id));
    for (const n of batch) {
      const key = version(n);
      const result = request.then((r) => r.dirs[n.id] ?? null, () => null).then((rows) => {
        if (pending.get(key) === result) {
          pending.delete(key);
          if (rows && rows.length <= 500) {
            cache.set(key, rows);
            if (cache.size > 96) cache.delete(cache.keys().next().value!);
          }
        }
        return rows;
      });
      pending.set(key, result);
    }
  }
  return Promise.all(want.map(async (n) => [version(n), cache.get(version(n)) ?? (await pending.get(version(n))!)] as const));
}

/** The sidebar owns listed directories. Only fetch the missing, collapsed disk branches. */
export function useSubfolderChildren(tree: Tree, folders: NoteSummary[]) {
  const [loaded, setLoaded] = useState(new Map<string, Entries>());
  const want = [...new Map(folders.filter((n) => isFsId(n.id) && !tree.has(n.id)).map((n) => [n.id, n])).values()];
  const missing = want.filter((n) => !loaded.has(version(n)));
  const key = JSON.stringify(want.map(version));
  useEffect(() => {
    let live = true;
    if (missing.length) {
      void fetchEntries(missing).then((entries) => {
        if (live) setLoaded(new Map([...want.map((n) => [version(n), loaded.get(version(n))!] as const), ...entries]));
      });
    }
    return () => {
      live = false;
    };
  }, [key, missing.length]);

  function retry(n: NoteSummary) {
    const k = version(n);
    cache.delete(k);
    pending.delete(k);
    setLoaded((prev) => {
      const next = new Map(prev);
      next.delete(k);
      return next;
    });
  }

  function read(n: NoteSummary) {
    return tree.get(n.id) ?? (isFsId(n.id) ? loaded.get(version(n)) : []);
  }

  return { read, retry };
}
