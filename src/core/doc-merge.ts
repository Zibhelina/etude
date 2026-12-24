// Merging two edits of one page made from the same starting point: the editor open on a screen and
// something else (the CLI, an agent, another window) that saved in between. Blocks are compared
// whole, at the top level. A block only one side changed takes that side's version; when both
// changed the same stretch differently, both are kept (the open editor's first), so nothing is lost.

type Doc = { type: "doc"; content?: unknown[] };

const MAX_LCS_CELLS = 2000 * 2000;

/** Pairs of indices (in a and in b) of a longest common subsequence, in order. */
function common(a: string[], b: string[]): [number, number][] {
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: [number, number][] = [];
  for (let i = 0; i < start; i++) out.push([i, i]);
  const n = endA - start;
  const m = endB - start;
  if (n > 0 && m > 0) {
    if (n * m <= MAX_LCS_CELLS) {
      const stride = m + 1;
      const len = new Int32Array((n + 1) * stride);
      for (let i = n - 1; i >= 0; i--) {
        const ai = a[start + i];
        const row = i * stride;
        const nextRow = (i + 1) * stride;
        for (let j = m - 1; j >= 0; j--) {
          len[row + j] = ai === b[start + j] ? len[nextRow + j + 1] + 1 : Math.max(len[nextRow + j], len[row + j + 1]);
        }
      }
      for (let i = 0, j = 0; i < n && j < m; ) {
        if (a[start + i] === b[start + j]) {
          out.push([start + i, start + j]);
          i++;
          j++;
        } else if (len[(i + 1) * stride + j] >= len[i * stride + j + 1]) {
          i++;
        } else {
          j++;
        }
      }
    } else {
      // Avoid quadratic DP memory blowup on huge divergent inputs: anchor on unique matching items in order.
      const countsA = new Map<string, number>();
      const countsB = new Map<string, number>();
      const indexB = new Map<string, number>();
      for (let i = 0; i < n; i++) countsA.set(a[start + i], (countsA.get(a[start + i]) ?? 0) + 1);
      for (let j = 0; j < m; j++) {
        const s = b[start + j];
        countsB.set(s, (countsB.get(s) ?? 0) + 1);
        indexB.set(s, j);
      }
      let lastJ = -1;
      for (let i = 0; i < n; i++) {
        const s = a[start + i];
        if (countsA.get(s) !== 1 || countsB.get(s) !== 1) continue;
        const j = indexB.get(s)!;
        if (j > lastJ) {
          out.push([start + i, start + j]);
          lastJ = j;
        }
      }
    }
  }
  const tail = a.length - endA;
  for (let k = 0; k < tail; k++) out.push([endA + k, endB + k]);
  return out;
}

const same = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);

/** A three-way merge of lists: what `mine` and `theirs` each changed since `base`. */
export function merge3(base: string[], mine: string[], theirs: string[]): { result: string[]; conflicts: number } {
  const toMine = new Map(common(base, mine));
  const toTheirs = new Map(common(base, theirs));
  // Base blocks both sides kept, in order on both sides: the fixed points between changed stretches.
  const anchors: [number, number, number][] = [];
  let lastM = -1;
  let lastT = -1;
  for (let i = 0; i < base.length; i++) {
    const m = toMine.get(i);
    const t = toTheirs.get(i);
    if (m === undefined || t === undefined || m <= lastM || t <= lastT) continue;
    anchors.push([i, m, t]);
    lastM = m;
    lastT = t;
  }
  anchors.push([base.length, mine.length, theirs.length]);
  const result: string[] = [];
  let conflicts = 0;
  let b0 = 0;
  let m0 = 0;
  let t0 = 0;
  for (const [b1, m1, t1] of anchors) {
    const b = base.slice(b0, b1);
    const m = mine.slice(m0, m1);
    const t = theirs.slice(t0, t1);
    if (same(m, b)) result.push(...t);
    else if (same(t, b) || same(m, t)) result.push(...m);
    else {
      conflicts++;
      const mineSet = new Set(m);
      result.push(...m, ...t.filter((x) => !mineSet.has(x)));
    }
    if (b1 < base.length) result.push(base[b1]);
    b0 = b1 + 1;
    m0 = m1 + 1;
    t0 = t1 + 1;
  }
  return { result, conflicts };
}

/** The page with both sides' changes since `base`. All three should be in the same normal form (as the editor writes them). */
export function mergeDocs(base: Doc, mine: Doc, theirs: Doc): { doc: Doc; conflicts: number } {
  const key = (d: Doc) => (d.content ?? []).map((n) => JSON.stringify(n));
  const { result, conflicts } = merge3(key(base), key(mine), key(theirs));
  return { doc: { ...mine, type: "doc", content: result.map((s) => JSON.parse(s)) }, conflicts };
}
