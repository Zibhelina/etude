import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Plus, X } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CompactMenu } from "@/components/ui/workspace";
import { moveSection, preset, sectionIds, views, type Layout, type SectionId } from "@/lib/desktop-home-layout";
import { useDeckCoverShape } from "@/lib/deck-cover-shape";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";

const viewKeys = {
  covers: "home.desktop.covers", list: "editor.schema.kind.list", summary: "home.desktop.summary",
  both: "home.desktop.both", cards: "decks.detail.tabCards", week: "stats.forecast.rangeWeek",
  ring: "home.desktop.ring", month: "notes.database.month", schedule: "home.desktop.schedule",
};
const links = {
  deck: ["stats.scope.allDecks", "/?library=1"], notes: ["settings.onboarding.openNotebook", "/notes"],
  agenda: ["settings.onboarding.openCalendar", "/agenda"], activity: ["shell.nav.stats", "/stats"],
};

export function DesktopLayout({ layout, change, editing, onEdit, children }: {
  layout: Layout;
  change(next: Layout): void;
  editing: boolean;
  onEdit(on: boolean): void;
  children(id: SectionId, full: boolean): ReactNode;
}) {
  const { t } = useI18n();
  const [coverShape, setCoverShape] = useDeckCoverShape();
  const dragged = useRef<SectionId | null>(null);
  const [target, setTarget] = useState<SectionId>();
  const [showAdd, setShowAdd] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const titles = {
    deck: t("settings.appearance.workspace.flashcards.name"), notes: t("notes.notebook"),
    agenda: t("settings.appearance.workspace.calendar.name") + " / " + t("decks.agenda.filterTasks"), activity: t("home.desktop.activity"),
  };
  const visible = layout.sections.filter(s => !s.hidden);
  const update = (id: SectionId, patch: { span?: 1 | 2; hidden?: boolean }) =>
    change({ ...layout, sections: layout.sections.map(s => s.id === id ? { ...s, ...patch } : s) });
  const endDrag = () => { dragged.current = null; setTarget(undefined); };

  return <>
    {editing && <div className="dh-editbar">
      <div className="dh-segments">
        {(["deck", "agenda", "notes"] as const).map(id => {
          const next = preset(id, layout.views);
          const active = next.sections.every((s, i) => {
            const other = layout.sections[i];
            return s.id === other.id && s.span === other.span && s.hidden === other.hidden;
          });
          return <button key={id} aria-pressed={active} onClick={() => change(next)}>{t(`home.desktop.${id}First`)}</button>;
        })}
      </div>
      <DropdownMenu open={showAdd} onOpenChange={setShowAdd}>
        <DropdownMenuTrigger ref={add} className="dh-ghost"><Plus size={15} />{t("home.desktop.addSection")}</DropdownMenuTrigger>
        <CompactMenu align="end">
          {sectionIds.map(id => <DropdownMenuCheckboxItem key={id} checked={visible.some(s => s.id === id)}
            onCheckedChange={checked => update(id, { hidden: !checked })} onSelect={e => e.preventDefault()}>
            {titles[id]}
          </DropdownMenuCheckboxItem>)}
        </CompactMenu>
      </DropdownMenu>
      <button className="dh-pill" onClick={() => onEdit(false)}>{t("decks.common.done")}</button>
    </div>}
    <div className="dh-grid" data-editing={editing}>
      {!visible.length && <div className="dh-clear">
        <h2>{t("home.desktop.clear")}</h2>
        <button className="dh-pill" onClick={() => editing ? setShowAdd(true) : onEdit(true)}>
          {t(editing ? "home.desktop.addSection" : "home.desktop.customize")}
        </button>
      </div>}
      {visible.map(({ id, span }, index) => {
        const [label, href] = links[id];
        const title = titles[id];
        return <section key={id} className="dh-section" data-section={id} data-span={span} aria-label={title}
          data-drop={editing && target === id}
          onDragOver={e => {
            if (!editing || !dragged.current || dragged.current === id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setTarget(id);
          }}
          onDragLeave={e => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setTarget(undefined); }}
          onDrop={e => {
            if (!editing || !dragged.current) return;
            e.preventDefault();
            change(moveSection(layout, dragged.current, id));
            endDrag();
          }}>
          <div className="dh-heading">
            {editing && <span className="dh-grip" title={t("notes.database.dragToReorder")} draggable
              onDragStart={e => {
                dragged.current = id;
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", title);
              }} onDragEnd={endDrag}><GripVertical size={17} /></span>}
            <h2>{title}</h2>
            {id === "deck" && layout.views.deck === "covers" && !editing && (
              <div className="dh-shape-seg" role="group" aria-label="Cover shape">
                <button type="button" aria-pressed={coverShape === "square"} onClick={() => setCoverShape("square")}>Square</button>
                <button type="button" aria-pressed={coverShape === "card"} onClick={() => setCoverShape("card")}>Card</button>
              </div>
            )}
            {id !== "activity" && <DropdownMenu>
              <DropdownMenuTrigger className="dh-vpick">{t(viewKeys[layout.views[id]])}<ChevronDown size={13} /></DropdownMenuTrigger>
              <CompactMenu align="end">
                {views[id].map(view => <DropdownMenuCheckboxItem key={view} checked={view === layout.views[id]}
                  onSelect={() => change({ ...layout, views: { ...layout.views, [id]: view } })}>
                  {t(viewKeys[view])}
                </DropdownMenuCheckboxItem>)}
              </CompactMenu>
            </DropdownMenu>}
            {editing ? <div className="dh-toolbar" role="group" aria-label={title}>
              <div className="dh-segments">
                {([2, 1] as const).map(size => <button key={size} aria-pressed={span === size}
                  onClick={() => update(id, { span: size })}>{t(size === 2 ? "home.desktop.full" : "home.desktop.half")}</button>)}
              </div>
              {([-1, 1] as const).map(delta => {
                const Icon = delta < 0 ? ArrowUp : ArrowDown;
                const action = t(delta < 0 ? "notes.menu.moveUp" : "notes.menu.moveDown");
                return <button key={delta} className="dh-ghost" disabled={!visible[index + delta]} title={action}
                  aria-label={action + " · " + title} onClick={() => change(moveSection(layout, id, visible[index + delta].id))}>
                  <Icon size={15} />
                </button>;
              })}
              <button className="dh-ghost" title={t("home.discovery.hide")} aria-label={t("home.discovery.hide") + " · " + title}
                onClick={() => { update(id, { hidden: true }); add.current?.focus(); }}><X size={16} /></button>
            </div> : <button className="dh-link" onClick={() => navigate(href)}>{t(label)}<ChevronRight size={14} /></button>}
          </div>
          {children(id, span === 2)}
        </section>;
      })}
    </div>
  </>;
}
