/** Where each row's middle sits inside its scrolling list, measured once for a whole drag. */
export type RowMiddles = { key: string; middle: number }[];

type Box = { top: number; height: number };

/** `scroll` is how far the list has scrolled, in the same pixels as the rects (scrollTop × zoom). */
export function rowMiddles(rows: Iterable<{ key: string; rect: Box }>, scroll: number): RowMiddles {
  return Array.from(rows, ({ key, rect }) => ({ key, middle: rect.top + rect.height / 2 + scroll }));
}

/** The first row whose middle is below the pointer: a drop lands before it, or at the end when there's none. */
export function rowBelow(rows: RowMiddles, y: number, scroll: number): string | null {
  return rows.find((row) => y + scroll < row.middle)?.key ?? null;
}
