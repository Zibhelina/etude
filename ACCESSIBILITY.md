# Accessibility

## Commitment

Etude aims to be usable by everyone, regardless of how they navigate, read, or interact with their study material. Accessibility bugs are treated as real bugs and prioritized alongside core functionality.

## What is supported today

- **Keyboard workflows.** Study sessions, navigation, and the command palette (`Ctrl+K` / `Cmd+K`) are built for keyboard use, and optional Vim bindings are available in editors. Every core operation exposed in the UI also has a matching `etude` CLI command with structured JSON output for terminal and screen-reader workflows.
- **Themes and visual comfort.** Built-in light and dark themes follow system preferences, custom themes can override any color or font token, and deck count indicators use distinct shapes in addition to color.
- **Reduced motion.** Animated UI transitions, expressive text effects, and Minimi clips respect the system `prefers-reduced-motion` setting.
- **Semantic controls.** Core dialogs, menus, tabs, and form controls are built on Radix UI primitives with keyboard navigation and ARIA roles and labels.

## Supported environments

- **Desktop app:** macOS, Windows, and Linux (Electron).
- **Web and self-hosted server:** Current versions of Chromium-based browsers, Firefox, and Safari.
- **CLI:** Node.js 24 or newer on macOS, Linux, and Windows.

## Known limitations

- Etude has not yet undergone a formal third-party WCAG 2.1 or 2.2 audit.
- Embedded whiteboards (Excalidraw canvases), drawing and image-occlusion cards, and user-authored or Market HTML/JS card types and widgets can have incomplete keyboard or screen-reader support depending on their implementation.
- Multi-pane notebook layouts and third-party UI plugins may still have focus-order or contrast edge cases.

## Reporting a barrier

If something in Etude blocks you from studying, writing notes, or navigating the app, please let us know by [opening an issue](https://github.com/Zibhelina/etude/issues/new/choose) or writing to hello@etude.study. Include the platform you were using, any assistive technology involved, and what got in the way so we can fix it.
