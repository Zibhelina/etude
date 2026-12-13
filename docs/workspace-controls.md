# Workspace controls

Use `@/components/ui/workspace` for ordinary page controls. The app imports `workspace.css` once, before plugin overrides. Pages own layout, copy, queries and shortcuts. The component owns its height, padding, corners and interaction states. Avoid geometry overrides in the page. If a repeated use case needs a new size, add it to the component and its reference first.

Run `npm run dev:web` and open `/workspace.html` on the Vite server. This local reference uses the real components, example data and built-in themes. It is not an app route and is not bundled into the shipped application.

| Role | Component | Desktop | Touch |
| --- | --- | --- | --- |
| Room heading (not a hero or item name) | `PageTitle` | 2–2.75rem by viewport, weight 520 | same scale |
| Room top inset | `ui-page` on the outer column; `ui-page-after-cover` below an existing cover | 36px, 20px on narrow windows | 20px on phones, plus 44px when there is navigation above the title |
| Database-style action | `Action` (or `icon` with `aria-label`) | 32px high, 8px corners | 44px |
| Short value | `Field` | 32px high, 10px corners | 44px |
| Toolbar filter | `SearchField` | 34px high, 10px corners | 44px |
| Catalogue search | `SearchField size="roomy"` | 44px high, 10px corners | 44px |
| Primary page search | `SearchField prominent` | 54px high, 10px corners | 54px |
| View switcher | `ViewTabs` inside `Tabs` | 34px tabs | 44px |
| Single choice within a view | `ViewOptions` with a label and `[value, text]` pairs | 34px radios, arrow keys | 44px |
| Property picker | `ChoiceTrigger` + `ChoiceContent` inside `Select` | 32px high, 10px corners | 44px |
| Floating tools | `ToolPopover` inside `Popover` | 12px corners | Same |
| Collapsible section | `ListGroup` with `label` and optional `tools` | 32px disclosure | 44px |
| Document or history row | `ListRow` with optional `icon`, `meta`, sibling `action` | 36px, action on hover or focus | 44px, action visible |
| Grouped commands | `CompactMenu` inside `DropdownMenu`, with `CommandItem` and Radix labels, separators and checks | 32px minimum | 44px minimum |
| Content card | `Panel` | 16px inset, 12px corners | Same |

```tsx
import { Action, SearchField } from "@/components/ui/workspace";

<div className="flex items-center gap-2">
  <SearchField containerClassName="flex-1" aria-label={label} value={query}
    onChange={e => setQuery(e.target.value)}
    clear={query ? { label: clearLabel, run: () => setQuery("") } : undefined} />
  <Action variant="outline" onClick={add}>{addLabel}</Action>
</div>
```

Search forwards native input props and its ref. The wrapper draws the only border and focus indicator (suppressed when `prominent` and empty). Use `size="roomy"` (`44px`) for Browse (`560px` single-row desktop toolbar) and Settings (full-width aligned with the content column), and `prominent` (`54px`) for the Notebook start hero. The optional clear button restores focus unless `restoreFocus: false` closes the search. Use `<Panel grouped>` for a list of rows that already provide their own inset. Use the existing Radix value, item, trigger and tab parts for selection and navigation. `ChoiceContent`, `CompactMenu` and `ToolPopover` render on solid `var(--card)` with `backdrop-filter: none` and style the overlay directly because portals do not inherit page selectors.

Keep keyboard shortcuts working without displaying keycaps inside action buttons or search inputs; use `aria-keyshortcuts` when applicable. In menus, `CommandItem` accepts an icon, optional second line (`detail`), badge and trailing metadata. Use `ListGroup` and `ListRow` for compact navigation, settings lists, Notebook's collapsible folder gallery below *Jump back in*, and the inline collapsible Archive below the Flashcards library (replacing the standalone `/archive` page). Keep secondary actions separate from the row target. Use `ViewOptions` for flat single-choice segmented controls (such as Card types *Group by*) instead of nested pill containers.

For Home and Notebook, use `NotePreviewCard` (`.ns-card`: square `1:1` aspect, `10px` corners, `0.76` scaled preview, `mask-image` bottom fade, pin button with `6px` corners, note-specific right-click menu, and no footer date strip — keep timestamps in the tooltip). Home stacks Pinned above Recent and keeps secondary tools in a top-right menu.

Canonical room conventions aligned with these controls:
- **Sidebar & drawers:** flat customizable sidebar by default, layered flashcards Decks icon, squared `40×40px` (`7px` corners) collapsed rail buttons, and room-scoped Notebook/Etudex Tonal Sheet drawers with a top-left `>>` expand toggle when collapsed.
- **Browse & Card types:** Browse uses a single desktop toolbar (`SearchField size="roomy"`, status filters inside Filter with active chips below) and squared `15px` (`3px` corners, `44px` hit target) checkboxes; Card types uses compact `.types-tile` cards and `ViewOptions`.
- **Decks & Study:** desktop/tablet Decks uses the illustrated `SessionSummary` (fanning deck covers, aligned 3-color counts, circular play CTA), optional album-cover Deck Skins (`140×188` desktop / `88×118` phone), and inline collapsible Archive; Study `fitScreen` games (`.st-game`) claim the full available stage with host-managed fullscreen.
- **Databases:** all dialogs, popovers, Row Peek, starter panel, and custom `MenuSelect` pickers use solid `var(--card)` overlays (zero native `<select>`), straight `<hr class="db-sep">` separators, and quiet focus on borderless inline inputs and cells.
- **Ask & Etudex:** compact `44px` default `AgentLauncher` with a 5-stop stepped `Slider` (`32–72px`) in its right-click menu, frame-1 docked Ask panel close, and straight `0px` clipped inline `ChatSidebar`.

Notebook keeps its original hero; keep intentional exceptions: prominent practice actions, circular play buttons, editable cells, rich text tools and navigation tabs. Do not change the default Button, Input or Tabs geometry to migrate one page.
