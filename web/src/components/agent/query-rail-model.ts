// Pure helpers for the Ask chat query navigation rail (label extraction & active query resolution).

export interface QueryRailEntry {
  id: string;
  index: number;
  label: string;
  created?: string;
}

export interface QueryMessageLike {
  id: number | string;
  role: "user" | "assistant";
  created?: string;
  content: unknown;
}

const MAX_LABEL_CHARS = 112;

/** Builds a crisp single-line preview label for a user query turn. */
export function extractQueryLabel(
  text: string | undefined,
  attachments: Array<{ name?: string; mime?: string }> | undefined,
): string {
  const cleaned = (text ?? "").replace(/\s+/g, " ").trim();
  if (cleaned) {
    if (cleaned.length <= MAX_LABEL_CHARS) return cleaned;
    return `${cleaned.slice(0, MAX_LABEL_CHARS - 1).trimEnd()}…`;
  }
  const count = attachments?.length ?? 0;
  if (count === 1) {
    const first = attachments?.[0];
    const name = first?.name?.trim();
    if (name) {
      return name.length <= MAX_LABEL_CHARS ? name : `${name.slice(0, MAX_LABEL_CHARS - 1).trimEnd()}…`;
    }
    return first?.mime?.startsWith("image/") ? "Image attachment" : "1 attachment";
  }
  if (count > 1) return `${count} attachments`;
  return "Message";
}

/** Collects ordered user queries from saved messages plus an optional live in-flight user message. */
export function buildQueryRailEntries(
  messages: readonly QueryMessageLike[],
  liveUser?: QueryMessageLike | null,
): QueryRailEntry[] {
  const out: QueryRailEntry[] = [];
  const seen = new Set<string>();
  const push = (m: QueryMessageLike) => {
    if (m.role !== "user") return;
    const id = String(m.id);
    if (seen.has(id)) return;
    seen.add(id);
    const c = (m.content ?? {}) as { text?: string; attachments?: Array<{ name?: string; mime?: string }> };
    out.push({
      id,
      index: out.length,
      label: extractQueryLabel(c.text, c.attachments),
      created: m.created,
    });
  };
  for (const m of messages) push(m);
  if (liveUser) push(liveUser);
  return out;
}

export function atQueryBottom(scrollTop: number, viewportHeight: number, scrollHeight: number, following = false) {
  return scrollHeight > viewportHeight + 8 && (following || scrollHeight - scrollTop - viewportHeight <= 24);
}

/**
 * Picks which query index is currently in view inside the chat scroll container.
 * `tops` are the offsetTop positions of each query relative to the scroll content top.
 */
export function pickActiveQueryIndex(
  tops: readonly number[],
  scrollTop: number,
  viewportHeight: number,
  scrollHeight: number,
): number {
  const n = tops.length;
  if (n === 0) return -1;
  if (n === 1) return 0;

  // If the user is parked at the bottom of the conversation, highlight the newest query.
  if (atQueryBottom(scrollTop, viewportHeight, scrollHeight)) {
    return n - 1;
  }

  // Otherwise binary-search the last query whose top has crossed the upper reading threshold (O(log N)).
  const threshold = scrollTop + Math.min(180, Math.max(48, viewportHeight * 0.34));
  let lo = 0;
  let hi = n - 1;
  let active = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (tops[mid] <= threshold) {
      active = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return active;
}

/**
 * Returns true when a pointer at `clientX` sits inside the right-hand margin
 * past the chat composer/column up to the pane's right edge. Falls back to a
 * narrow right-edge strip when no content boundary fits inside the pane.
 */
export function isPointerInQueryRailMargin(
  clientX: number,
  containerLeft: number,
  containerRight: number,
  contentRight: number | null,
  fallbackEdgeStrip = 36,
): boolean {
  if (clientX < containerLeft || clientX > containerRight) return false;
  const threshold =
    contentRight !== null && contentRight > containerLeft && contentRight < containerRight
      ? contentRight
      : Math.max(containerLeft, containerRight - fallbackEdgeStrip);
  return clientX > threshold;
}
