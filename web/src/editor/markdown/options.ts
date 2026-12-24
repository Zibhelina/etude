import type { Katex } from "../markdown-editor";

export interface RichMarkdownOptions {
  katex?: Katex;
  /** A link was clicked: a [[wiki]] target, a path in the folder, or a web address. */
  onLink?(link: { kind: "wiki" | "href"; target: string }, newTab: boolean): void;
  /** Require Ctrl/⌘+click (or middle-click) to follow links; plain click places the cursor for editing. */
  modClickLinks?: boolean;
  /** Where a picture named in the file loads from (null: it can't be shown here). */
  imageUrl?(target: string): string | null;
  /** A table's Markdown as safe HTML. */
  renderTable?(markdown: string): string;
  /** A `<details>` block's Markdown/HTML as safe HTML (defaults to `renderTable`). */
  renderDetails?(markdown: string): string;
  /** The file's name as a title above the text, the way a page has one (left out: no title is drawn). Asked each time it's drawn. */
  title?: () => string;
  /** The title was changed. */
  onTitle?(title: string): void;
  /** Only treat leading `--- ... ---` as YAML frontmatter when it holds valid `key: value` lines (avoids false positives on horizontal rules). */
  strictFrontmatter?: boolean;
}

export interface MarkdownFileOptions extends RichMarkdownOptions {
  value: string;
  katex: Katex;
  vim?: boolean;
  readOnly?: boolean;
  onChange?(value: string): void;
  /** Ctrl/⌘+S, and :w in Vim. */
  onSave?(): void;
  onVimMode?(mode: string | null): void;
}
