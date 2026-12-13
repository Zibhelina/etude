import { useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import {
  Archive,
  File,
  GripVertical,
  Pencil,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  ExternalLink,
  ImagePlus,
  Link2,
  Maximize2,
  PanelRight,
  Plus,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { NoteIcon } from "../note-icon";
import { t as tr } from "@/lib/i18n";
import { AddProperty } from "./property";
import { toast } from "sonner";
import {
  addTemplate,
  databaseId,
  editTemplate,
  isComputed,
  removeRow,
  removeTemplate,
  type DatabaseTemplate,
} from "../../../../src/core/database.ts";
import type { NoteLinkOptions } from "../note-link";
import { Cell, copyLink, FilePicker } from "./cell";
import { Cover } from "./cards";
import {
  colors,
  dt,
  fieldOrder,
  Glyph,
  IconPicker,
  label,
  moved,
  message,
  Pop,
  Reorder,
  tone,
  useDb,
  type DatabaseRow,
  type Editor,
} from "./shared";

const gradients = [
  "linear-gradient(120deg,#395b69,#71bbaa)",
  "linear-gradient(145deg,#ba704b,#e5b887)",
  "linear-gradient(110deg,#626e9d,#b093ad)",
  "linear-gradient(140deg,#2f5148,#87a398)",
];
function CoverPicker({ set }: { set: (x: string | null) => void }) {
  return (
    <Pop
      label={dt("cover")}
      body={(close) => (
        <>
          <div className="db-chips">
            {[...colors, ...gradients].map((c, i) => (
              <button
                title={i < colors.length ? dt(c) : dt("gradient") + " " + (i - colors.length + 1)}
                key={c}
                style={{ background: c.startsWith("linear") ? c : tone(c) }}
                onClick={() => {
                  set(c);
                  close();
                }}
              />
            ))}
          </div>
          <FilePicker
            cover
            files={[]}
            change={(list) => {
              set(list[0]);
              close();
            }}
          />
          <button
            onClick={() => {
              set(null);
              close();
            }}
          >
            {dt("removeCover")}
          </button>
        </>
      )}
    >
      <ImagePlus size={16} />
      {dt("cover")}
    </Pop>
  );
}

type PeekMode = "side" | "center" | "full";
type Child = { links: NoteLinkOptions; renderEditor?: Editor };
function Frame({ children, actions, close, name, side }: { side?: boolean; children: ReactNode; actions: ReactNode; close: () => void; name: string }) {
  const [mode, setMode] = useState<PeekMode>(() => {
    if (side) return "side";
    const m = localStorage.getItem("etude.database.peek");
    return m === "center" || m === "full" ? m : "side";
  });
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="db-scrim" />
        <Dialog.Content
          className={"db-peek db-" + mode}
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            const suggestion = document.querySelector(".note-slash-host:not([data-closing])");
            if (suggestion || document.querySelector(".db-pop[data-state=open],.db-dialog[data-state=open]")) e.preventDefault();
            suggestion?.dispatchEvent(new Event("dismiss-suggestion"));
          }}
          onPointerDownOutside={(e) => {
            if ((e.target as HTMLElement)?.closest(".db-pop,.db-dialog,.note-slash-host")) e.preventDefault();
          }}
        >
          <Dialog.Title className="sr-only">{name}</Dialog.Title>
          <div className="db-ui db-peek-head">
            <div className="db-line">
              {(
                [
                  ["side", PanelRight],
                  ["center", Square],
                  ["full", Maximize2],
                ] as const
              ).map(([key, Icon]) => (
                <button
                  key={key}
                  aria-pressed={mode === key}
                  title={dt(key)}
                  onClick={() => {
                    setMode(key);
                    localStorage.setItem("etude.database.peek", key);
                  }}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
            {actions}
            <button title={dt("close")} onClick={close}>
              <X size={19} />
            </button>
          </div>
          <div className="db-peek-scroll">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Page({
  row,
  patch,
  links,
  renderEditor,
  template = false,
}: { row: DatabaseRow; patch: (patch: Partial<DatabaseRow>) => void; template?: boolean } & Child) {
  const { note, view, title, db, property, setView, readonly } = useDb();
  const [expanded, expand] = useState(false);
  const all = fieldOrder(db, view).filter((p) => p.type !== "title" && (!template || !isComputed(p.type)));
  const list = expanded || template ? all : all.filter((p) => !view.hidden?.includes(p.id));
  return (
    <>
      {row.cover && <Cover cover={row.cover} />}
      <div className="db-sheet">
        <div className="db-ui">
          <div className="db-line db-page-tools">
            <IconPicker icon={row.icon} size={36} locked={readonly} onPick={(icon) => patch({ icon })} />
            {!readonly && <CoverPicker set={(cover) => patch({ cover })} />}
          </div>
          <input
            className="db-page-title"
            aria-label={title.name}
            autoFocus={!row.props[title.id]}
            placeholder={dt("untitled")}
            readOnly={readonly}
            value={String(row.props[title.id] ?? "")}
            onChange={(e) => patch({ props: { [title.id]: e.target.value } })}
          />
          <div className="db-inspector">
            {list.map((p, i) => (
              <div className="db-prop" key={p.id}>
                <div className="db-line">
                  <button className="db-grow" disabled={readonly || template} title={p.name} onClick={() => property(p)}>
                    <Glyph p={p} />
                    <span className="truncate">{p.name}</span>
                  </button>
                  {!readonly && !template && (
                    <div className="db-line db-hover">
                      <Reorder
                        i={i}
                        n={list.length}
                        move={(j) => setView({ propertyOrder: [title.id, ...moved(list, i, j).map((p) => p.id)] })}
                      />
                    </div>
                  )}
                </div>
                <Cell p={p} row={row} empty change={(v) => patch({ props: { [p.id]: v } })} />
              </div>
            ))}
            <div className="db-line">
              {!template && !!view.hidden?.length && (
                <button className="db-add" aria-expanded={expanded} onClick={() => expand(!expanded)}>
                  <ChevronDown size={15} />
                  {dt(expanded ? "hide" : "show")} {view.hidden.length} · {dt("properties")}
                </button>
              )}
              {!readonly && !template && <AddProperty />}
            </div>
          </div>
        </div>
        <div className="note-body db-body">
          {renderEditor?.({
            doc: row.doc,
            onChange: (doc) => patch({ doc }),
            links,
            page: { id: note.id, title: label(row, title) },
            editable: !readonly,
          })}
        </div>
      </div>
    </>
  );
}
export function RowPeek({ row, links, renderEditor, side }: { row: DatabaseRow; side?: boolean } & Child) {
  const { open, title, note, result, db, readonly, update, duplicate, edit } = useDb();
  const [version, setVersion] = useState(0);
  const close = () => open(null);
  const index = result.rows.findIndex((r) => r.id === row.id);
  const apply = (t: DatabaseTemplate) => {
    if (row.doc.content?.some((n) => n.content?.length) && !confirm(dt("replaceBody"))) return;
    edit(row, { icon: t.icon, cover: t.cover, props: t.props, doc: t.doc });
    setVersion((x) => x + 1);
  };
  return (
    <Frame
      close={close}
      side={side}
      name={label(row, title)}
      actions={
        <>
          <div className="db-line">
            <button title={dt("previous")} disabled={index < 1} onClick={() => open(result.rows[index - 1].id)}>
              <ChevronLeft size={17} />
            </button>
            <button
              title={dt("next")}
              disabled={index < 0 || index >= result.rows.length - 1}
              onClick={() => open(result.rows[index + 1].id)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <span className="db-grow" />
          <button
            title={dt("copyLink")}
            onClick={() => void copyLink(note.id, row.id).then(() => toast.success(dt("copied")), message)}
          >
            <Link2 size={16} />
          </button>
          {!readonly && (
            <Pop
              label={dt("rowActions")}
              body={(done) => (
                <>
                  <button
                    onClick={() => {
                      duplicate([row]);
                      done();
                    }}
                  >
                    <Copy size={16} />
                    {dt("duplicate")}
                  </button>
                  <button
                    onClick={() => {
                      edit(row, { archived: !row.archived });
                      close();
                    }}
                  >
                    <Archive size={16} />
                    {dt(row.archived ? "restore" : "archive")}
                  </button>
                  <button
                    onClick={() => {
                      if (
                        update((d) =>
                          addTemplate(d, {
                            name: label(row, title),
                            props: row.props,
                            icon: row.icon,
                            cover: row.cover,
                            doc: row.doc,
                          })
                        )
                      )
                        done();
                    }}
                  >
                    <Plus size={16} />
                    {dt("saveTemplate")}
                  </button>
                  {!!db.templates.length && <div className="db-label">{dt("applyTemplate")}</div>}
                  {db.templates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        apply(t);
                        done();
                      }}
                    >
                      <ExternalLink size={15} />
                      {t.name}
                    </button>
                  ))}
                  <button
                    className="db-danger"
                    onClick={() => {
                      if (confirm(dt("deleteRows")) && update((d) => removeRow(d, row.id))) close();
                    }}
                  >
                    <Trash2 size={16} />
                    {dt("delete")}
                  </button>
                </>
              )}
            >
              <Ellipsis size={18} />
            </Pop>
          )}
        </>
      }
    >
      <Page key={row.id + ":" + version} row={row} patch={(patch) => edit(row, patch)} links={links} renderEditor={renderEditor} />
    </Frame>
  );
}
function Templates({ close, edit }: { close: () => void; edit: (t: DatabaseTemplate) => void }) {
  const { db, note, create, update } = useDb();
  const current = db.templates.find(t => t.isDefault);
  const choose = (id: string | null) => { close(); create({}, id); };
  const open = (t: DatabaseTemplate) => { close(); edit(t); };
  const badge = <small className="db-default">{dt("defaultBadge")}</small>;
  const menu = (item?: DatabaseTemplate) => (
    <Pop label={dt("more")} align="end" body={done => (
      <>
        {item && <button onClick={() => open(item)}><Pencil size={15} />{dt("editTemplate")}</button>}
        <button disabled={current === item} onClick={() => {
          if (item || current) update(d => editTemplate(d, (item ?? current)!.id, { isDefault: !!item }));
          done();
        }}>{dt("setDefault")}</button>
        {item && <>
          <button onClick={() => {
            const base = item.name + " " + dt("copy");
            let name = base;
            for (let i = 2; db.templates.some(t => t.name.toLowerCase() === name.toLowerCase()); i++) name = base + " " + i;
            update(d => addTemplate(d, { ...item, id: databaseId(), name, isDefault: false }));
            done();
          }}><Copy size={15} />{dt("duplicate")}</button>
          <button className="db-danger" onClick={() => {
            if (confirm(dt("deleteTemplate"))) update(d => removeTemplate(d, item.id));
            done();
          }}><Trash2 size={15} />{dt("delete")}</button>
        </>}
      </>
    )}><Ellipsis size={17} /></Pop>
  );
  return (
    <div className="db-templates">
      <div className="db-label">{tr("notes.database.templatesFor", { name: note.local?.pageTitle || note.title || dt("untitled") })}</div>
      {db.templates.map((item, i) => {
        const move = (from: number, to: number) => update(d => ({ ...d, templates: moved(d.templates, from, to) }));
        return (
          <div key={item.id} className="db-line" onDragOver={e => {
            if (e.dataTransfer.types.includes("application/x-db-template")) e.preventDefault();
          }} onDrop={e => {
            const id = e.dataTransfer.getData("application/x-db-template");
            if (id) { e.preventDefault(); move(db.templates.findIndex(t => t.id === id), i); }
          }}>
            <span className="db-grip" draggable tabIndex={0} aria-label={dt("order")}
              onDragStart={e => e.dataTransfer.setData("application/x-db-template", item.id)}
              onKeyDown={e => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                }
              }}><GripVertical size={15} /></span>
            <button className="db-grow" onClick={() => choose(item.id)}>
              {item.icon ? <NoteIcon icon={item.icon} /> : <File size={16} />}
              <span className="truncate">{item.name}</span>
              {item.isDefault && badge}
            </button>
            {menu(item)}
          </div>
        );
      })}
      <div className="db-line">
        <span className="db-grip" />
        <button className="db-grow" onClick={() => choose(null)}><File size={16} />{dt("empty")}{!current && badge}</button>
        {menu()}
      </div>
      <hr className="db-sep" />
      <button className="db-action" onClick={() => open({ id: databaseId(), name: "", cover: null, icon: null, props: {}, doc: { type: "doc", content: [] } })}>
        <Plus size={16} />{dt("newTemplate")}
      </button>
    </div>
  );
}

export function NewRows({ links, renderEditor }: Child) {
  const { db, create, update } = useDb();
  const [draft, set] = useState<DatabaseTemplate>();
  const existing = db.templates.some((t) => t.id === draft?.id);
  return (
    <>
      <div className="db-split">
        <button onClick={() => create()}>{dt("new")}</button>
        <Pop label={dt("templates")} align="end" contentClass="db-template-pop"
          body={(close) => <Templates close={close} edit={set} />}>
          <ChevronDown size={15} />
        </Pop>
      </div>
      {draft && (
        <Frame
          name={dt("templates")}
          close={() => set(undefined)}
          actions={
            <>
              <span className="db-grow" />
              {existing && (
                <button
                  title={dt("delete")}
                  onClick={() => {
                    if (confirm(dt("deleteTemplate")) && update((d) => removeTemplate(d, draft.id))) set(undefined);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
              <button
                className="db-primary"
                disabled={!draft.name.trim()}
                onClick={() => {
                  if (update((d) => (existing ? editTemplate(d, draft.id, draft) : addTemplate(d, draft)))) set(undefined);
                }}
              >
                {dt("save")}
              </button>
            </>
          }
        >
          <div className="db-ui db-template">
            <input
              autoFocus
              placeholder={dt("templateName")}
              value={draft.name}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
            <label>
              <input type="checkbox" checked={!!draft.isDefault} onChange={(e) => set({ ...draft, isDefault: e.target.checked })} />
              {dt("default")}
            </label>
          </div>
          <Page
            template
            row={{ ...draft, archived: false, created: "", updated: "", order: 0, uniqueId: 0 }}
            patch={(patch) => set((prev) => prev && { ...prev, ...patch, props: { ...prev.props, ...patch.props } })}
            links={links}
            renderEditor={renderEditor}
          />
        </Frame>
      )}
    </>
  );
}
