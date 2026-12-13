/** Leave the keystroke to the text editor, composition or overlay that owns it. */
export function shortcutBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return true;
  const target = e.target instanceof HTMLElement ? e.target : document.activeElement;
  return (target instanceof HTMLElement && target.isContentEditable) ||
    !!target?.closest('input, textarea, select, [role=textbox], [contenteditable=true], .cm-editor, iframe, .excalidraw, [data-screen-pane], [data-agent-panel]') ||
    !!document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]');
}

export function sidebarShortcut(e: KeyboardEvent): "rail" | "open" | "toggle" | "dismiss" | null {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey) return null;
  const mod = e.ctrlKey || e.metaKey;
  const comma = mod && (e.key === "<" || e.key === "," || e.code === "Comma" || e.code === "IntlBackslash");
  const bracket = mod && e.code === "BracketLeft" ? "[" : mod && e.code === "BracketRight" ? "]" : e.key;
  if (!comma && (e.shiftKey || (bracket !== "[" && bracket !== "]"))) return null;
  // Clearing notifications remains available while typing.
  if (comma && e.code === "Comma" && !e.shiftKey && document.querySelector("[data-sonner-toast]")) return "dismiss";
  if (shortcutBlocked(e) || !document.querySelector("[data-shell-sidebar]")) return null;
  if (!mod && document.querySelector('[data-app-room="/study"], [data-app-room="/watch"]')) return null;
  return comma ? "toggle" : bracket === "[" ? "rail" : "open";
}
