// Keyboard reference. Keep in sync with the handlers in pages/study.tsx, pages/browse.tsx,
// runtime/runtime.js and the built-in card scripts in types/*/card.js.
import { toast } from "sonner";
import { BigSwitch, Block, Group, Kbd, Section, rich } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { setVimMode, useVimMode } from "@/lib/vim";
import { usePhone } from "@/lib/device";

const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

/** Each entry is one way to do it; "+" joins keys pressed together. */
type Row = { keys: string[]; whatKey: string };

const GROUPS: { id: string; titleKey: string; descriptionKey?: string; rows: Row[] }[] = [
  {
    id: "studying",
    titleKey: "settings.shortcuts.group.studying",
    rows: [
      { keys: [`${mod}+Enter`], whatKey: "settings.shortcuts.study.checkAnswer" },
      { keys: ["Space", "Enter"], whatKey: "settings.shortcuts.study.showAnswer" },
      { keys: ["1–4"], whatKey: "settings.shortcuts.study.rate" },
      { keys: ["Space", "Enter"], whatKey: "settings.shortcuts.study.takeSuggested" },
      { keys: ["R"], whatKey: "settings.shortcuts.study.replayAudio" },
      { keys: ["="], whatKey: "settings.shortcuts.study.buryNote" },
      { keys: ["-"], whatKey: "settings.shortcuts.study.buryCard" },
      { keys: ["!"], whatKey: "settings.shortcuts.study.suspendNote" },
      { keys: ["@"], whatKey: "settings.shortcuts.study.suspendCard" },
      { keys: ["U", `${mod}+Z`], whatKey: "settings.shortcuts.study.undoRating" },
      { keys: ["Esc"], whatKey: "settings.shortcuts.study.backToDecks" },
    ],
  },
  {
    id: "inside-cards",
    titleKey: "settings.shortcuts.group.insideCards",
    descriptionKey: "settings.shortcuts.group.insideCardsDesc",
    rows: [
      { keys: ["Enter"], whatKey: "settings.shortcuts.cards.submitBlank" },
      { keys: ["1–9", "A–H"], whatKey: "settings.shortcuts.cards.mcqPick" },
      { keys: ["Enter"], whatKey: "settings.shortcuts.cards.mcqSubmit" },
      { keys: ["1–9"], whatKey: "settings.shortcuts.cards.matchLeft" },
      { keys: ["A–Z"], whatKey: "settings.shortcuts.cards.matchRight" },
      { keys: ["↑", "↓"], whatKey: "settings.shortcuts.cards.orderFocus" },
      { keys: ["Alt+↑", "Alt+↓"], whatKey: "settings.shortcuts.cards.orderMove" },
      { keys: ["P", "E"], whatKey: "settings.shortcuts.cards.drawTools" },
      { keys: [`${mod}+Z`, `${mod}+Shift+Z`], whatKey: "settings.shortcuts.cards.drawUndoRedo" },
      { keys: ["Tab"], whatKey: "settings.shortcuts.cards.codeIndent" },
    ],
  },
  {
    id: "browse",
    titleKey: "settings.shortcuts.group.browse",
    rows: [
      { keys: [`${mod}+K`], whatKey: "settings.shortcuts.browse.search" },
      { keys: [`${mod}+S`], whatKey: "settings.shortcuts.browse.save" },
      { keys: ["Enter", "Space", "Comma"], whatKey: "settings.shortcuts.browse.addTag" },
      { keys: ["Backspace"], whatKey: "settings.shortcuts.browse.removeTag" },
    ],
  },
  {
    id: "settings",
    titleKey: "settings.shortcuts.group.settings",
    rows: [{ keys: [`${mod}+S`], whatKey: "settings.common.save" }],
  },
  {
    id: "notebook-pages",
    titleKey: "settings.shortcuts.group.notebookPages",
    rows: [
      { keys: [`${mod}+Enter`], whatKey: "settings.shortcuts.pages.toggleTodo" },
      { keys: ["Tab", "Shift+Tab"], whatKey: "settings.shortcuts.pages.indent" },
      { keys: [`${mod}+Shift+↑`, `${mod}+Shift+↓`], whatKey: "settings.shortcuts.pages.moveBlocks" },
      { keys: [`${mod}+F`], whatKey: "settings.shortcuts.pages.find" },
      { keys: mod === "⌘" ? ["⌘+Shift+H"] : ["Ctrl+H"], whatKey: "settings.shortcuts.pages.findReplace" },
    ],
  },
  {
    id: "notes-files",
    titleKey: "settings.shortcuts.group.notesFiles",
    descriptionKey: "settings.shortcuts.group.notesFilesDesc",
    rows: [
      { keys: [`${mod}+S`], whatKey: "settings.shortcuts.files.save" },
      { keys: [`${mod}+F`], whatKey: "settings.shortcuts.files.find" },
      { keys: mod === "⌘" ? ["⌘+Shift+H"] : ["Ctrl+H"], whatKey: "settings.shortcuts.files.findReplace" },
      { keys: [`${mod}+D`], whatKey: "settings.shortcuts.files.selectNext" },
      { keys: [`${mod}+/`], whatKey: "settings.shortcuts.files.comment" },
      { keys: ["Alt+↑", "Alt+↓"], whatKey: "settings.shortcuts.files.moveLine" },
      { keys: [`${mod}+Shift+[`, `${mod}+Shift+]`], whatKey: "settings.shortcuts.files.fold" },
      { keys: ["Tab", "Shift+Tab"], whatKey: "settings.shortcuts.files.indent" },
    ],
  },
  {
    id: "anywhere",
    titleKey: "settings.shortcuts.group.anywhere",
    rows: [
      { keys: [`${mod}+<`], whatKey: "settings.shortcuts.anywhere.toggleSidebar" },
    ],
  },
];

function Combo({ combo }: { combo: string }) {
  const parts = combo === "+" ? ["+"] : combo.split("+");
  return (
    <span className="flex items-center gap-0.5">
      {parts.map((k, i) => (
        <span key={i} className="flex items-center gap-0.5">
          {i > 0 && <span className="px-0.5 text-xs text-foreground/60">+</span>}
          <Kbd>{k}</Kbd>
        </span>
      ))}
    </span>
  );
}

/** Vim keys in Notes' file editor. Saved with the collection. */
function VimBlock() {
  const { t } = useI18n();
  const on = useVimMode();
  const flip = async (v: boolean) => {
    try {
      await setVimMode(v);
    } catch (e) {
      setVimMode(!v, { save: false });
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  return (
    <Block
      title={t("settings.shortcuts.vim.title")}
      description={rich(t("settings.shortcuts.vim.description"), {
        k1: (c) => <Kbd>{c}</Kbd>,
        k2: (c) => <Kbd>{c}</Kbd>,
        k3: (c) => <Kbd>{c}</Kbd>,
        k4: (c) => <Kbd>{c}</Kbd>,
      })}
      aside={<BigSwitch id="vim-keys" checked={on} onCheckedChange={flip} aria-label={t("settings.shortcuts.vim.title")} />}
    />
  );
}

export function ShortcutsSection() {
  const { t } = useI18n();
  const phone = usePhone();
  return (
    <Section id="keys" title={t("settings.shortcuts.title")} bare>
      <div className="flex flex-col gap-6">
      {/* Notes, its file editor, and desktop sidebar shortcuts aren't on phones. */}
      {!phone && <Group><VimBlock /></Group>}
      {GROUPS.filter((g) => !phone || (g.id !== "notes-files" && g.id !== "notebook-pages" && g.id !== "anywhere")).map((g) => (
        <Group key={g.id} title={t(g.titleKey)} note={g.descriptionKey ? t(g.descriptionKey) : undefined} landmark>
          <Block className="py-0">
          <dl className="-mx-[18px] flex flex-col">
            {g.rows.map((r, i) => (
              <div key={i} className="flex flex-col gap-1.5 border-t border-[var(--et-hairline)] px-[18px] py-2.5 first:border-t-0 sm:flex-row-reverse sm:items-center sm:justify-between sm:gap-6">
                <dt className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 sm:max-w-[55%] sm:justify-end">
                  {r.keys.map((k, j) => (
                    <span key={j} className="flex items-center gap-1.5">
                      {j > 0 && <span className="px-0.5 text-xs text-foreground/60">{t("settings.common.or")}</span>}
                      <Combo combo={k} />
                    </span>
                  ))}
                </dt>
                <dd className="min-w-0 text-[14px] text-foreground">{t(r.whatKey)}</dd>
              </div>
            ))}
          </dl>
          </Block>
        </Group>
      ))}
      </div>
    </Section>
  );
}
