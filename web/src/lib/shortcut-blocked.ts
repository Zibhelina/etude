/** Leave the keystroke to the text editor, composition or overlay that owns it. */
export function shortcutBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return true;
  const target = e.target instanceof HTMLElement ? e.target : document.activeElement;
  return (target instanceof HTMLElement && target.isContentEditable) ||
    !!target?.closest('input, textarea, select, [contenteditable=true], .cm-editor, iframe, .excalidraw, [data-screen-pane], [data-agent-panel]') ||
    !!document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]');
}
