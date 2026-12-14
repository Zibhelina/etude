import { useRef, useState } from "react";
import { t as tr } from "@/lib/i18n";
import { getWorkspaceHome } from "@/lib/sidebar-prefs";
import { isStartTab } from "@/components/note-start";
import { isWebTab, webBridge, webTabs } from "@/lib/web-tabs";
import { editGroup, findPane, groupOf, groupTabs, isPinned, newGroupId, pinTab, setTabIcon, ungroup, ungroupTab } from "@/lib/note-layout";
import { canOpenWindows, openNewWindow } from "@/lib/window-store";
import { canOpenSplit, GROUP_DRAG } from "./helpers";
import { type MenuEntry } from "./tree";
import { groupLabel, type GroupActions, type IconActions } from "./note-tabs";
import type { WorkspaceLayout, WorkspaceNavigation } from "./use-workspace-layout";
import type { TabDrag } from "./use-tab-drag";

export function useTabMenus(workspace: WorkspaceLayout, navigation: WorkspaceNavigation, drag: TabDrag) {
  const { layout, layoutRef, setLayout, multi, writes } = workspace;
  const { closeTabIn, closeOthers, openSide } = navigation;
  const { startGroupDrag, dragEnded, tabDrag } = drag;
  // A tab's right-click menu.
  // Tab groups: the one whose card is open (a group just made opens its card, to be named).
  const [editingGroup, setEditingGroupNow] = useState<string | null>(null);
  // A card opened from a tab's menu isn't shut by that menu's own closing (focus going back), which can come late on a busy machine.
  const cardOpened = useRef(0);
  const setEditingGroup = (id: string | null) => {
    if (id) cardOpened.current = performance.now();
    setEditingGroupNow(id);
  };
  const groupActs = (pane: string): GroupActions => ({
    editing: editingGroup,
    setEditing: setEditingGroup,
    edit: (gid, patch) => setLayout((l) => editGroup(l, pane, gid, patch)),
    ungroup: (gid) => setLayout((l) => ungroup(l, pane, gid)),
    // Its chats and pages close one by one, so the last tab of all still leaves a New tab behind.
    close: async (gid) => {
      const tabs = findPane(layoutRef.current.root, pane)?.groups?.find((g) => g.id === gid)?.tabs ?? [];
      if (await writes.ready(tabs)) for (const t of tabs) void closeTabIn(pane, t);
    },
    drag: (g, e) => startGroupDrag(pane, g, e),
    clickable: () => performance.now() - dragEnded.current > 250,
    settled: () => performance.now() - cardOpened.current > 450,
    target: tabDrag?.into ?? null,
    moving: tabDrag?.note.startsWith(GROUP_DRAG) ? tabDrag.note.slice(GROUP_DRAG.length) : null,
  });
  // A pinned tab's icon picker: which tab's is open ("pane\ntab").
  const [iconFor, setIconForNow] = useState<string | null>(null);
  const setIconFor = (v: string | null) => {
    if (v) cardOpened.current = performance.now();
    setIconForNow(v);
  };
  const iconActs = (pane: string): IconActions => ({
    editing: iconFor?.startsWith(pane + "\n") ? iconFor.slice(pane.length + 1) : null,
    setEditing: (t) => setIconFor(t ? `${pane}\n${t}` : null),
    set: (t, icon) => setLayout((l) => setTabIcon(l, pane, t, icon)),
    settled: () => performance.now() - cardOpened.current > 450,
  });
  const tabMenu = (pane: string, tid: string): MenuEntry[] => {
    const p = findPane(layout.root, pane);
    const others = (p?.tabs.length ?? 0) > 1;
    const pinned = isPinned(p, tid);
    const mine = groupOf(p, tid);
    return [
      { label: pinned ? tr("notes.menu.unpin") : tr("notes.menu.pin"), onSelect: () => setLayout((l) => pinTab(l, pane, tid, !pinned)) },
      // After the menu has closed, or its closing would shut the picker.
      ...(pinned ? [{ label: p?.icons?.[tid] ? tr("notes.menu.changeIcon") : tr("notes.menu.setIcon"), onSelect: () => void setTimeout(() => setIconFor(`${pane}\n${tid}`), 180) }] : []),
      {
        label: tr("notes.menu.addToNewGroup"),
        onSelect: () => {
          const gid = newGroupId();
          setLayout((l) => groupTabs(l, pane, [tid], gid));
          // After the menu has closed, or its closing would shut the card.
          setTimeout(() => setEditingGroup(gid), 180);
        },
      },
      ...(p?.groups ?? []).filter((g) => g.id !== mine?.id).map((g) => ({ label: tr("notes.menu.addToGroup", { group: groupLabel(g) }), dot: g.color, onSelect: () => setLayout((l) => groupTabs(l, pane, [tid], g.id)) })),
      ...(mine ? [{ label: tr("notes.menu.removeFromGroup"), onSelect: () => setLayout((l) => ungroupTab(l, pane, tid)) }] : []),
      "sep",
      { label: tr("notes.menu.splitRight"), disabled: !canOpenSplit(layoutRef.current, tid, pane), onSelect: () => void openSide(tid, "right", pane) },
      { label: tr("notes.menu.splitDown"), disabled: !canOpenSplit(layoutRef.current, tid, pane), onSelect: () => void openSide(tid, "bottom", pane) },
      // A page or file (web pages live in this window).
      ...(canOpenWindows() && !isWebTab(tid) && !isStartTab(tid) ? [{ label: tr("notes.menu.openInNewWindow"), onSelect: () => openNewWindow(`/notes?id=${encodeURIComponent(tid)}`) }] : []),
      ...(isWebTab(tid) && webTabs.get(tid)?.url ? [{ label: tr("notes.web.openInBrowser"), onSelect: () => void webBridge()?.outside(webTabs.get(tid)!.url) }] : []),
      "sep",
      { label: tr("notes.menu.close"), disabled: !multi && !others && getWorkspaceHome() === "/notes" && isStartTab(tid), onSelect: () => closeTabIn(pane, tid) },
      {
        label: tr("notes.menu.closeOtherTabs"),
        disabled: !others,
        // Pinned tabs stay, like in a browser.
        onSelect: () => void closeOthers(pane, tid),
      },
    ];
  };

  return { groupActs, iconActs, tabMenu };
}
