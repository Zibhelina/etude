import { X } from "lucide-react";

export interface ShortcutsPopoverProps {
  isMac: boolean;
  onClose(): void;
}

export function ShortcutsPopover({ isMac, onClose }: ShortcutsPopoverProps) {
  return (
    <div
      className="ag-shortcuts-pop"
      role="region"
      aria-label="Navigation shortcuts"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="ag-shortcuts-head">
        <span className="ag-shortcuts-title">Navigation</span>
        <button
          type="button"
          className="ag-comm-pop-close"
          aria-label="Close shortcuts"
          onClick={onClose}
        >
          <X size={12.5} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div className="ag-shortcuts-group">
        <span className="ag-shortcuts-label">Trackpad &amp; mouse</span>
        <div className="ag-shortcut-row">
          <span>Pan canvas</span>
          <span className="ag-shortcut-keys">
            <kbd>2-finger drag</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Zoom at cursor</span>
          <span className="ag-shortcut-keys">
            <kbd>Pinch</kbd>
            <span className="ag-shortcut-or">/</span>
            <kbd>{isMac ? "⌘" : "Ctrl"}+Scroll</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Hand pan</span>
          <span className="ag-shortcut-keys">
            <kbd>Space</kbd>
            <kbd>Drag</kbd>
            <span className="ag-shortcut-or">/</span>
            <kbd>Middle</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Move card or cluster</span>
          <span className="ag-shortcut-keys">
            <kbd>Drag card / header</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Fit / Zoom in</span>
          <span className="ag-shortcut-keys">
            <kbd>Double-click</kbd>
          </span>
        </div>
      </div>

      <div className="ag-shortcuts-group">
        <span className="ag-shortcuts-label">Keyboard</span>
        <div className="ag-shortcut-row">
          <span>Zoom in / out / 100%</span>
          <span className="ag-shortcut-keys">
            <kbd>+</kbd>
            <kbd>-</kbd>
            <kbd>0</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Fit all / Focus selected</span>
          <span className="ag-shortcut-keys">
            <kbd>F</kbd>
            <kbd>C</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Pan ({isMac ? "⇧" : "Shift"} faster)</span>
          <span className="ag-shortcut-keys">
            <kbd>Arrows</kbd>
            <span className="ag-shortcut-or">/</span>
            <kbd>WASD</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Prev / Next cluster</span>
          <span className="ag-shortcut-keys">
            <kbd>,</kbd>
            <kbd>.</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Nudge selected node</span>
          <span className="ag-shortcut-keys">
            <kbd>{isMac ? "⌥" : "Alt"}</kbd>
            <kbd>Arrows</kbd>
          </span>
        </div>
        <div className="ag-shortcut-row">
          <span>Filter nodes</span>
          <span className="ag-shortcut-keys">
            <kbd>/</kbd>
          </span>
        </div>
      </div>
    </div>
  );
}
