// The sidebar's menus: More, right-click on an item or a divider, and the page-creation list.
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { MoreIcon } from "@/components/nav-icons";
import { useMoreTools } from "@/components/more-tools";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { openNoteGraph } from "@/lib/note-graph-event";
import { navigate } from "@/lib/router";
import { openScreen, type ScreenOpen } from "@/lib/screen-tabs";
import { moreActive, shellDestination, shellSection } from "@/lib/shell-navigation";
import {
  SIDEBAR_ROUTES,
  WORKSPACE_PRESETS,
  applyWorkspacePreset,
  isDefaultSidebarLayout,
  removeSidebarEntry,
  resetSidebarItems,
  resetSidebarLayout,
  setShowAllTools,
  setSidebarItemVisible,
  toggleSidebarItem,
  useSidebarLayout,
  useSidebarPrefs,
  type SidebarRoute,
} from "@/lib/sidebar-prefs";
import { runNotesAction, setNotesPagesOpen, type NotesAction } from "@/lib/sidebar-slot";
import { isLocal } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { NAV_ITEM_BY_ROUTE, mac, type NavItem } from "./nav-items";
import { Tip } from "./tip";

export function NoteCreationItems({ run, context }: { run(action: NotesAction): void; context?: boolean }) {
  const { t } = useI18n();
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  return (
    <>
      <Item onSelect={() => run("new")}>
        {t("shell.sidebar.notes.newPage")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? "⌘⌥N" : "Ctrl+Alt+N"}</span>
      </Item>
      <Item onSelect={() => run("new-canvas")}>{t("shell.sidebar.notes.newCanvas")}</Item>
      <Item onSelect={() => run("new-web")}>{t("shell.sidebar.notes.newWebFile")}</Item>
      <Item onSelect={() => run("new-database")}>{t("notes.menu.newDatabase")}</Item>
      <Item onSelect={() => run("new-kanban")}>{t("shell.sidebar.notes.newKanban")}</Item>
      <Item onSelect={() => run("new-file")}>{t("shell.sidebar.notes.newFile")}</Item>
      <Item onSelect={() => run("new-folder")}>{t("shell.sidebar.notes.newFolder")}</Item>
      <Item onSelect={() => run("add-pdf")}>{t("shell.sidebar.notes.addPdf")}</Item>
      <Separator />
      <Item onSelect={() => run("import-md")}>{t("shell.sidebar.notes.importMd")}</Item>
      <Item onSelect={() => run("import-vault")}>{t("shell.sidebar.notes.importVault")}</Item>
      <Item onSelect={() => run("import-notion")}>{t("notes.notion.import")}</Item>
      {!isLocal() && <Item onSelect={() => run("open-folder")}>{t("shell.sidebar.notes.openFolder")}</Item>}
    </>
  );
}

export function SidebarMore({ collapsed, path, hidden, showAll, go, closePeek }: {
  collapsed: boolean;
  path: string;
  hidden: readonly SidebarRoute[];
  showAll: boolean;
  go(route: SidebarRoute): void;
  closePeek(): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { tools, actions, invoker, help, dialog } = useMoreTools(hidden, go);
  const overflowTools = tools.filter((item) => hidden.includes(item.id));
  const label = t("shell.more.title");
  const active = moreActive(path, hidden);
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      <DropdownMenu open={open} onOpenChange={(next) => {
        if (next) closePeek();
        setOpen(next);
      }}>
        <Tip show={collapsed && !open} label={label}>
          <DropdownMenuTrigger asChild>
            <button
              type="button" ref={invoker} data-sidebar-more data-tour="more" data-track="nav.more" aria-label={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "sb-item sb-more flex size-9 shrink-0 items-center justify-center rounded-[8px] whitespace-nowrap outline-ring hover:bg-sidebar-accent/65 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1",
                active || open ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              <MoreIcon className="size-5 shrink-0" />
              <span className="sb-fade sb-slide flex-1 text-left">{label}</span>
              <ChevronRight aria-hidden className="sb-fade size-3.5 shrink-0" />
            </button>
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent
          className="more-popover" side="right" sideOffset={10} align="start" collisionPadding={12} loop
          aria-label={label} onCloseAutoFocus={(e) => { if (help) e.preventDefault(); }}
        >
          {overflowTools.map(({ id, label, icon, hint, select }) => (
            <DropdownMenuItem key={id} data-more-action={id} onSelect={select} textValue={label}
              aria-label={label} aria-description={hint ?? undefined} aria-current={shellSection(path) === id ? "page" : undefined}>
              {icon}<span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
            </DropdownMenuItem>
          ))}
          {overflowTools.length > 0 && <DropdownMenuSeparator />}
          {actions.map(({ id, label, icon, select }) => (
            <DropdownMenuItem key={id} data-more-action={id} onSelect={select}>{icon}{label}</DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={showAll} onCheckedChange={(v) => setShowAllTools(v === true)}>
            {t("shell.more.showAll")}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </>
  );
}

function hideSidebarItemWithUndo(to: SidebarRoute, label: string) {
  if (!setSidebarItemVisible(to, false)) return;
  toast(`Hid ${label} from sidebar`, {
    description: "Right-click the sidebar anytime to bring it back.",
    action: {
      label: "Undo",
      onClick: () => void setSidebarItemVisible(to, true),
    },
  });
}

/** Multi-click checkbox list shared by the sidebar background context menu and per-item submenu. */
export function SidebarItemsMenuBody({
  showHeader = true,
  showPresets = false,
  onAddSpace,
}: {
  showHeader?: boolean;
  showPresets?: boolean;
  onAddSpace?: () => void;
}) {
  const { t } = useI18n();
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const hiddenSet = new Set<SidebarRoute>(prefs.hidden);
  const visibleCount = SIDEBAR_ROUTES.length - hiddenSet.size;
  const layoutCustomized = !isDefaultSidebarLayout(layout);
  const orderedItems = useMemo(() => {
    const out: NavItem[] = [];
    for (const entry of layout) {
      if (entry.type === "route") {
        const item = NAV_ITEM_BY_ROUTE[entry.route];
        if (item) out.push(item);
      }
    }
    return out;
  }, [layout]);
  return (
    <>
      {showHeader && <ContextMenuLabel>{t("settings.appearance.workspace.items")}</ContextMenuLabel>}
      {orderedItems.map((n) => {
        const route = n.to as SidebarRoute;
        const checked = !hiddenSet.has(route);
        const locked = checked && visibleCount <= 1;
        const label = n.labelKey ? t(n.labelKey) : n.label;
        return (
          <ContextMenuCheckboxItem
            key={n.to}
            checked={checked}
            disabled={locked}
            title={locked ? t("settings.appearance.workspace.locked") : undefined}
            onSelect={(e) => {
              // Keep menu open so multiple checkboxes can be toggled rapidly in one pass.
              e.preventDefault();
              if (!locked) toggleSidebarItem(route);
            }}
          >
            <n.icon className="size-4 shrink-0 text-muted-foreground group-data-[state=checked]/cb:text-foreground/80" />
            <span className="flex-1 truncate">{label}</span>
            {locked && <span className="ml-auto text-[11px] text-muted-foreground">{t("settings.appearance.workspace.last")}</span>}
          </ContextMenuCheckboxItem>
        );
      })}
      {onAddSpace && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem className="text-[13.5px]" onSelect={onAddSpace}>
            {t("settings.appearance.workspace.divider")}
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      {showPresets && (
        <ContextMenuSub>
          <ContextMenuSubTrigger className="text-[13.5px]">{t("settings.appearance.workspace.preset")}</ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-48">
            {WORKSPACE_PRESETS.map((preset) => (
              <ContextMenuItem key={preset.id} className="text-[13.5px]" onSelect={() => applyWorkspacePreset(preset.id)}>
                <span className="flex-1 truncate">{t(`settings.appearance.workspace.${preset.id}.name`)}</span>
                {prefs.mode === preset.id && <Check className="size-3.5 shrink-0 text-foreground!" strokeWidth={2.5} />}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      <ContextMenuItem
        className="text-[13.5px]"
        disabled={prefs.hidden.length === 0 && !layoutCustomized}
        onSelect={(e) => {
          e.preventDefault();
          resetSidebarItems();
        }}
      >
        {layoutCustomized ? t("settings.appearance.workspace.reset") : t("settings.appearance.workspace.showAll")}
      </ContextMenuItem>
    </>
  );
}

function SidebarItemVisibilityActions({
  to,
  label,
  onAddSpaceAbove,
}: {
  to: SidebarRoute;
  label: string;
  onAddSpaceAbove(): void;
}) {
  const prefs = useSidebarPrefs();
  const visibleCount = SIDEBAR_ROUTES.length - prefs.hidden.length;
  const locked = !prefs.hidden.includes(to) && visibleCount <= 1;
  return (
    <>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onAddSpaceAbove}>
        Add divider above
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        disabled={locked}
        title={locked ? "Keep at least one sidebar item visible" : undefined}
        onSelect={() => hideSidebarItemWithUndo(to, label)}
      >
        Hide from sidebar
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger>Customize sidebar</ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-56">
          <SidebarItemsMenuBody showHeader={false} />
        </ContextMenuSubContent>
      </ContextMenuSub>
    </>
  );
}

/** Right-click a custom divider: remove it or reset layout. */
export function SpacerMenu({
  id,
  layoutCustomized,
  onOpenMenu,
  children,
}: {
  id: string;
  layoutCustomized: boolean;
  onOpenMenu(): void;
  children: React.ReactElement;
}) {
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
        <ContextMenuItem onSelect={() => void removeSidebarEntry(id)}>Remove divider</ContextMenuItem>
        {layoutCustomized && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => resetSidebarLayout()}>Reset sidebar layout</ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Right-click an App Room (or Agents): opt-in split in Workbench, plus sidebar visibility & grouping controls. */
export function ScreenMenu({
  to,
  label,
  onOpenMenu,
  onAddSpaceAbove,
  children,
}: {
  to: SidebarRoute;
  label: string;
  onOpenMenu(): void;
  onAddSpaceAbove(): void;
  children: React.ReactElement;
}) {
  const { t } = useI18n();
  const go = (how: ScreenOpen) => void (openScreen(to, how) || navigate(shellDestination(to), { top: true }));
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        {to === "/agents" && (
          <ContextMenuItem onSelect={() => go("new")}>
            {t("agent.newChat")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? t("shell.sidebar.menu.modClickMac") : t("shell.sidebar.menu.modClick")}</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => go("side")}>
          {t("shell.sidebar.menu.openToSide")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? t("shell.sidebar.menu.modShiftClickMac") : t("shell.sidebar.menu.modShiftClick")}</span>
        </ContextMenuItem>
        <SidebarItemVisibilityActions
          to={to}
          label={label}
          onAddSpaceAbove={onAddSpaceAbove}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Right-click Notes: what used to be the buttons on its row. From another screen, Notes opens and then does it. */
export function NotesMenu({
  docked,
  onToggleDock,
  label,
  onOpenMenu,
  onAddSpaceAbove,
  children,
}: {
  docked: boolean;
  onToggleDock(): void;
  label: string;
  onOpenMenu(): void;
  onAddSpaceAbove(): void;
  children: React.ReactElement;
}) {
  const { t } = useI18n();
  const run = (a: NotesAction) => {
    if (!runNotesAction(a)) {
      setNotesPagesOpen(true);
      navigate("/notes", { top: true });
    }
  };
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <NoteCreationItems run={run} context />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onToggleDock}>
          {docked ? t("shell.sidebar.notes.hidePages") : t("shell.sidebar.notes.showPages")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => run("fold-all")}>{t("shell.sidebar.notes.foldAll")}</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => openNoteGraph()}>{t("shell.sidebar.notes.viewGraph")}</ContextMenuItem>
        <ContextMenuItem onSelect={() => run("tutorial")}>{t("shell.sidebar.notes.tutorial")}</ContextMenuItem>
        <SidebarItemVisibilityActions
          to="/notes"
          label={label}
          onAddSpaceAbove={onAddSpaceAbove}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}
