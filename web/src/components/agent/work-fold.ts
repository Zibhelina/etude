// Folds contiguous runs of internal work (thoughts, tool groups, navigation rows) inside a finished
// Ask reply without ever hiding assistant text or user steers inside a collapsed work fold.

export type FoldableBlock = { kind: string; key: string };

export type DisplaySegment<B extends FoldableBlock> =
  | { kind: "block"; block: B }
  | { kind: "work"; blocks: B[]; key: string };

const isWorkKind = (kind: string) => kind === "thought" || kind === "tools" || kind === "ui";

/**
 * Partitions a finished reply's blocks (with `plan` already separated) into display segments.
 * Every `text`, `steer`, and `confirm` block stays visible in chronological order; each contiguous
 * run of work blocks folds into one `work` segment when it contains tools or multiple thoughts.
 */
export function foldWorkBlocks<B extends FoldableBlock>(all: readonly B[]): DisplaySegment<B>[] {
  const out: DisplaySegment<B>[] = [];
  let run: B[] = [];
  const flush = () => {
    if (!run.length) return;
    const shouldFold =
      run.some((b) => b.kind === "tools") ||
      run.filter((b) => b.kind === "thought").length > 1;
    if (shouldFold) {
      out.push({ kind: "work", blocks: run, key: `w:${run[0].key}` });
    } else {
      for (const b of run) out.push({ kind: "block", block: b });
    }
    run = [];
  };
  for (const b of all) {
    if (isWorkKind(b.kind)) {
      run.push(b);
    } else {
      flush();
      out.push({ kind: "block", block: b });
    }
  }
  flush();
  return out;
}
