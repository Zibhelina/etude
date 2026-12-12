// The slash-command menu in Ask's message box: typing "/" lists the commands the chat's agent offers (or Etude's
// own, for a chat with a model), filtered as you type. Arrows move, Tab completes, Enter completes or, for a
// command that takes no words, sends it; Esc closes the menu.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ChatCommand } from "@/lib/agent";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { cn } from "@/lib/utils";

/** Commands matching what follows the "/": names that start with it, then names that contain it, then descriptions. */
export function rankCommands(commands: ChatCommand[], query: string): ChatCommand[] {
  const q = query.toLowerCase();
  if (!q) return [...commands].sort((a, b) => a.name.localeCompare(b.name));
  const starts: ChatCommand[] = [];
  const has: ChatCommand[] = [];
  const says: ChatCommand[] = [];
  for (const c of commands) {
    const n = c.name.toLowerCase();
    if (n.startsWith(q)) starts.push(c);
    else if (n.includes(q)) has.push(c);
    else if (c.description?.toLowerCase().includes(q)) says.push(c);
  }
  return [...starts, ...has, ...says];
}

export function useSlashMenu({ commands, text, setText, run, focus }: { commands: ChatCommand[]; text: string; setText(t: string): void; /** Sends a command that takes no words. Null while a reply is being written. */ run: ((text: string) => void) | null; focus(): void }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const query = /^\/(\S*)$/.exec(text)?.[1] ?? null;
  const shown = useMemo(() => (query === null ? [] : rankCommands(commands, query)), [commands, query]);
  const exact = shown.length === 1 && shown[0].name.toLowerCase() === query?.toLowerCase();
  const open = query !== null && shown.length > 0 && closedFor !== text && !exact;
  useEffect(() => {
    if (closedFor !== null && text !== closedFor) setClosedFor(null);
  }, [text, closedFor]);
  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector(`[data-slash-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index, open]);

  const pick = (c: ChatCommand, complete = false) => {
    if (!complete && !c.hint && run) run(`/${c.name}`);
    else setText(`/${c.name} `);
    focus();
  };

  /** Handles the keys the menu uses; true when it took the key. */
  const onKeyDown = (e: KeyboardEvent | React.KeyboardEvent): boolean => {
    const composing = "nativeEvent" in e ? e.nativeEvent.isComposing : e.isComposing;
    if (!open || composing) return false;
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    if (e.key === "ArrowDown") return setIndex((i) => (i + 1) % shown.length), take();
    if (e.key === "ArrowUp") return setIndex((i) => (i - 1 + shown.length) % shown.length), take();
    if (e.key === "Tab" && !e.shiftKey) return pick(shown[index], true), take();
    if (e.key === "Enter" && !e.shiftKey) return pick(shown[index]), take();
    if (e.key === "Escape") return setClosedFor(text), take();
    return false;
  };

  const presence = usePresence(open, EXIT_MS.pop);
  const displayItems = useRetainedValue(open ? shown : null, presence.mounted) ?? [];
  const displayIndex = useRetainedValue(open ? index : null, presence.mounted) ?? 0;

  const menu = presence.mounted && displayItems.length > 0 ? (
    <div
      ref={list}
      role="listbox"
      aria-label={t("agent.slash.aria")}
      data-agent-slash-menu
      className="et-pop absolute inset-x-0 bottom-full z-30 mb-2 max-h-72 overflow-y-auto rounded-[14px] border bg-popover p-1 text-popover-foreground shadow-md"
      style={{ "--et-pop-y": "6px", "--et-exit-y": "6px" } as CSSProperties}
      onMouseDown={(e) => e.preventDefault()}
      {...presence.props}
    >
      {displayItems.map((c, i) => (
        <button
          key={c.name}
          type="button"
          role="option"
          aria-selected={i === displayIndex}
          data-slash-index={i}
          data-slash-command={c.name}
          onMouseEnter={() => setIndex(i)}
          onClick={() => pick(c)}
          className={cn("flex w-full min-w-0 items-baseline gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-[13px]", i === displayIndex ? "bg-accent text-accent-foreground" : "text-foreground/90")}
        >
          <span className="shrink-0 font-mono text-[12.5px] font-medium">/{c.name}</span>
          {c.hint && <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">{c.hint}</span>}
          <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{c.builtin ? t(`agent.slash.builtin.${c.name}`) : c.description}</span>
        </button>
      ))}
    </div>
  ) : null;
  return { menu, onKeyDown, open };
}
