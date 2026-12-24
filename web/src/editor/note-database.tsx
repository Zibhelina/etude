import "@/lib/database-locale";
import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { Plus, Table2 } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { missingEditorTarget } from "@/lib/local-save";
import { navigate } from "@/lib/router";
import type { DatabaseDoc, DatabaseLayout, DatabaseStarter } from "../../../src/core/database.ts";
import { api, type Note } from "@/lib/api";
import type { KanbanEmbedOptions } from "./note-kanban";
import type { NoteLinkOptions } from "./note-link";
import { flushDatabaseDraft } from "./database-events";
import { DatabaseEditor } from "./database";
import { createDatabaseFromJson, createFromPage, DatabaseSetup, JsonImportDialog, Starter } from "./database/setup";
import { dt, message, type Overrides } from "./database/shared";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    databaseEmbed: {
      createDatabase: (target: DatabaseLayout | "page") => ReturnType;
      insertDatabase: (attrs?: { id?: string; title?: string; viewOverrides?: Overrides }) => ReturnType;
    };
  }
}

const noLinks: NoteLinkOptions = {
  pages: () => [],
  create: async (title) => ({ id: "", title, icon: null, path: "" }),
  open: () => {},
  titleOf: () => null,
};

function copy(key: string, fallback: string): string {
  const full = "notes.database." + key;
  const out = t(full);
  return out === full ? fallback : out;
}

function InlineStarter({
  pageId,
  link,
  cancel,
}: {
  pageId?: string;
  link: (n: Pick<Note, "id" | "title">, csv?: string, focus?: boolean) => void;
  cancel: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");

  async function make(starter: DatabaseStarter, firstRow = false, file?: File) {
    if (busy) return;
    setBusy(true);
    try {
      const csv = await file?.text();
      const n = await createFromPage(pageId, starter, "table", firstRow, name);
      link(n, csv, firstRow);
    } catch (e) {
      setBusy(false);
      message(e);
    }
  }

  async function makeFromJson(doc: DatabaseDoc) {
    if (busy) return;
    setBusy(true);
    try {
      const n = await createDatabaseFromJson(pageId, doc, name);
      link(n);
    } catch (e) {
      setBusy(false);
      throw e;
    }
  }

  if (picker) return <DatabaseSetup pageId={pageId} startLinked onClose={() => setPicker(false)} onMade={link} onPick={link} />;
  return (
    <div className="db-ui db-inline-start">
      <div className="db-sample">
        <input
          placeholder={t("notes.menu.newDatabase")}
          aria-label={dt("database")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void make("blank");
          }}
        />
        <div className="db-line">
          <Table2 size={15} />
          {dt("table")}
        </div>
        <button type="button" className="db-add" disabled={busy} onClick={() => void make("blank", true)}>
          <Plus size={16} />
          {dt("newPage")}
        </button>
      </div>
      <Starter
        busy={busy}
        close={() => void make("blank")}
        choose={(key) => void make(key, key === "blank")}
        link={() => setPicker(true)}
        csv={() => {
          const file = document.createElement("input");
          file.type = "file";
          file.accept = ".csv,text/csv";
          file.onchange = () => {
            if (file.files?.[0]) void make("blank", false, file.files[0]);
          };
          file.click();
        }}
        json={() => setJsonOpen(true)}
      />
      <button type="button" className="db-cancel" onClick={cancel} disabled={busy}>
        {dt("cancel")}
      </button>
      {jsonOpen && (
        <JsonImportDialog
          open
          onClose={() => setJsonOpen(false)}
          allowMerge={false}
          onImport={(doc) => makeFromJson(doc)}
        />
      )}
    </div>
  );
}

function DatabaseBlock({ node, extension, updateAttributes, deleteNode, editor, getPos }: NodeViewProps) {
  const opts = extension.options as KanbanEmbedOptions;
  const { id, title, viewOverrides } = node.attrs;
  const [initial, start] = useState<{ csv?: string; focus?: boolean }>();
  const [note, set] = useState<Note | null>();
  useEffect(() => {
    if (!id) return;
    let live = true;
    let loaded = false;
    let loading = false;
    set((cur) => (cur?.id === id ? cur : undefined));
    const load = () => {
      // Once it's open the editor keeps itself current.
      if (loaded || loading) return;
      loading = true;
      void api
        .note(id)
        .then((n) => {
          if (!live) return;
          loaded = !!n.database;
          set(n.database ? n : null);
        })
        .catch((error) => {
          if (live && missingEditorTarget(error)) set(null);
        })
        .finally(() => {
          loading = false;
        });
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener("online", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
      window.removeEventListener("online", load);
    };
  }, [id]);
  const link = (n: { id: string; title: string }) => updateAttributes({ id: n.id, title: n.title, viewOverrides: null });

  const turnIntoPage =
    editor.isEditable && typeof getPos === "function" && note
      ? () => {
          const pos = getPos();
          if (typeof pos !== "number") return;
          void flushDatabaseDraft(note.id);
          const targetTitle = note.local?.pageTitle || note.title || dt("untitled");
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: pos, to: pos + node.nodeSize },
              { type: "paragraph", content: [{ type: "noteLink", attrs: { id: note.id, title: targetTitle } }] },
            )
            .run();
          toast.success(copy("convertedToFullPage", "Converted to full-page database"), {
            action: {
              label: dt("open"),
              onClick: () => navigate("/notes?id=" + encodeURIComponent(note.id)),
            },
          });
        }
      : undefined;

  return (
    <NodeViewWrapper className="db-embed" contentEditable={false}>
      {!id ? (
        editor.isEditable ? (
          <InlineStarter
            pageId={opts.page()?.id}
            cancel={deleteNode}
            link={(n, csv, focus) => {
              start({ csv, focus });
              link(n);
            }}
          />
        ) : (
          dt("database")
        )
      ) : note === null ? (
        dt("unavailable")
      ) : note?.id === id && note ? (
        <DatabaseEditor
          key={id}
          source={note}
          initial={initial}
          readOnly={!editor.isEditable}
          overrides={viewOverrides}
          onOverrides={(v) => updateAttributes({ viewOverrides: v })}
          onTurnIntoPage={turnIntoPage}
          onSaved={(n) => {
            if (editor.isEditable && n.title !== title) updateAttributes({ title: n.title });
          }}
          links={opts.links() ?? noLinks}
          renderEditor={opts.renderEditor}
        />
      ) : (
        dt("loading")
      )}
    </NodeViewWrapper>
  );
}

export const DatabaseEmbed = Node.create<KanbanEmbedOptions>({
  name: "databaseEmbed",
  group: "block",
  atom: true,
  draggable: false,
  selectable: true,
  addOptions() {
    return { page: () => null, links: () => null };
  },
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.dataset.database || null },
      title: { default: "", parseHTML: (el) => el.dataset.title || "" },
      viewOverrides: {
        default: null,
        parseHTML: (el) => {
          try {
            return JSON.parse(el.dataset.views ?? "null");
          } catch {
            return null;
          }
        },
      },
    };
  },
  parseHTML: () => [{ tag: "div[data-etude-database]" }],
  renderHTML: ({ node }) => [
    "div",
    {
      "data-etude-database": "",
      "data-database": node.attrs.id ?? "",
      "data-title": node.attrs.title ?? "",
      "data-views": JSON.stringify(node.attrs.viewOverrides),
    },
  ],
  addNodeView() {
    return ReactNodeViewRenderer(DatabaseBlock, {
      stopEvent: ({ event }) => !!(event.target as HTMLElement)?.closest?.(".db-embed"),
      ignoreMutation: () => true,
    });
  },
  addCommands() {
    return {
      createDatabase:
        (target) =>
        ({ editor, tr, dispatch }) => {
          if (!dispatch) return true;
          const opts = this.options;
          const pageId = opts.page()?.id;
          const full = target === "page";
          const origin = location.href;
          let pos = tr.selection.from;
          // Track the insertion point while the new note is being saved.
          const track = ({ transaction }: { transaction: typeof tr }) => {
            pos = transaction.mapping.map(pos, -1);
          };
          queueMicrotask(() => {
            if (editor.isDestroyed) return;
            editor.on("transaction", track);
            void createFromPage(pageId, "blank", full ? "table" : target)
              .then((note) => {
                if (editor.isDestroyed || opts.page()?.id !== pageId) return;
                if (full) {
                  const dom = editor.view.dom;
                  if (location.href === origin && dom.isConnected && !dom.closest(".is-backgrounded, [inert], [hidden]")) {
                    navigate("/notes?id=" + encodeURIComponent(note.id));
                  }
                } else {
                  editor.commands.insertContentAt(pos, { type: this.name, attrs: { id: note.id, title: note.title } });
                }
              })
              .catch(message)
              .finally(() => editor.off("transaction", track));
          });
          return true;
        },
      insertDatabase:
        (attrs = {}) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs }),
    };
  },
});
