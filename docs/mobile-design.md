# Etude on a phone: OLED Liquid Glass

Phones get their own layout (`usePhone()` in `web/src/lib/phone.ts`, decided once by device via `web/src/lib/device.ts`, never by desktop window width). Desktop and tablet layouts remain completely untouched.

## Rules

- **Theme-faithful Liquid Glass.** Every surface derives from the active Etude theme's live tokens (`--background`, `--card`, `--foreground`, `--primary`, `--highlight`, `--border`) via `color-mix`, never hardcoding palette colors. Elevated tiles, floating circular glass buttons (`backdrop-filter: blur(22–28px)`), tab pills, and user chat bubbles adapt automatically to Night, Dusk, Snow, custom accents, and Market themes.
- **Full-screen Ask.** Ask (`/ask`, `phone-ask.tsx`) opens with a centered time-of-day greeting (or the active agent's banner) and a morphing floating glass composer: a clean collapsed pill at rest that expands when focused, typing, attaching, or streaming to expose attachments, the Model/Effort trigger, **Permissions shield** (`PermissionPicker`), **Context window ring** (`ContextRing` with Session facts & extra controls), Mic, and **Send / Stop / Steer**. Tapping the Model/Effort trigger or top-right waveform opens a frosted overlay with real Harness/Agent segmented switching, a tactile detent slider for `thought_level`, agent profile chips, and a filterable model list. Active chats show theme-tinted user bubbles, borderless assistant responses with Copy / Read aloud / Undo / More actions, and a pull-up-at-bottom radial progress ring that snaps into a solid accent `New chat` disc.
- **Sheets, not menus.** `ActionSheet` is a frosted liquid-glass bottom sheet with a grab handle and grouped tactile rows.
- **Navigation.** Top-level screens use the floating glass menu button (`PhoneMenuButton`) and full-screen swipe-right drawer (`PhoneDrawerHost`). Browse, Stats and Card types live under Decks via `FlashcardsSubpageStrip` and `FlashcardsSubpageNav`, while More opens the tool hub and Settings. Desktop sidebar preferences only affect desktop navigation.

## Pieces

| File | What |
|---|---|
| `web/src/lib/phone.ts` | `usePhone()`, `useLongPress()` |
| `web/src/lib/phone-nav.ts` | Pinnable tab bar store, More hub catalog, drawer/chat events |
| `web/src/components/phone-icons.tsx` | Monochrome navigation glyphs and multi-tone More hub tile icons |
| `web/src/components/phone-shell.tsx` | `PhoneGlassButton`, `PhoneMenuButton`, `PhoneTitle`, `ActionSheet`, `Tally`, `Mark` |
| `web/src/components/flashcards-subpages.tsx` | `FlashcardsSubpageStrip`, `FlashcardsSubpageNav` (Decks subpages: Browse, Stats, Card types) |
| `web/src/components/phone-drawer.tsx` | Full-screen blur-transition drawer (`PhoneDrawerHost`) |
| `web/src/components/phone-ask.tsx` | Full-screen mobile Ask experience, morphing composer, effort slider overlay, pull-up new chat |
| `web/src/components/phone-decks.tsx` | Phone Library: Today session card, one-level `DeckList`, long-press action sheets |
| `web/src/pages/more.tsx` | 2-column pinnable More hub with floating glass search |
| `web/src/index.css` | Scoped `[data-device="phone"]` OLED Liquid Glass rules |
