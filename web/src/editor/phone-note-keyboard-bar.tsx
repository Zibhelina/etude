import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { Bold, ChevronDown, Code, Heading2, Italic, List, ListTodo, Redo2, Undo2 } from "lucide-react";
import { t as tr } from "@/lib/i18n";
import { usePhoneViewport } from "@/lib/phone";
import { isNativeApp } from "@/lib/platform";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/** Safe DOM lookup for a Tiptap editor whose view may not be mounted yet or may have already unmounted. */
export function editorDom(editor: Editor | null | undefined): HTMLElement | null {
  if (!editor || editor.isDestroyed) return null;
  try {
    return editor.view.dom as HTMLElement;
  } catch {
    // Tiptap throws when accessing view.dom before mount or after unmount.
    return null;
  }
}

/** Phone only: floating glass formatting + keyboard-dismiss ("Done") bar pinned above the iOS keyboard while editing a note. */
export function PhoneNoteKeyboardBar({ editor }: { editor: Editor }) {
  const [focusKind, setFocusKind] = useState<"none" | "title" | "body">("none");
  const [, tick] = useState(0);
  const nativeApp = isNativeApp();
  const vp = usePhoneViewport(focusKind !== "none" && !nativeApp);

  useEffect(() => {
    let raf = 0;
    const syncFocus = () => {
      const dom = editorDom(editor);
      const a = document.activeElement as HTMLElement | null;
      if (!dom || !a) return setFocusKind("none");
      if (dom.contains(a) || a === dom) return setFocusKind("body");
      if (a.classList.contains("note-title") && a.closest(".note-page")?.contains(dom)) return setFocusKind("title");
      setFocusKind("none");
    };
    const onBlur = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(syncFocus);
    };
    const onTx = () => tick((n) => n + 1);
    document.addEventListener("focusin", syncFocus, true);
    document.addEventListener("focusout", onBlur, true);
    editor.on("selectionUpdate", onTx);
    editor.on("transaction", onTx);
    syncFocus();
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("focusin", syncFocus, true);
      document.removeEventListener("focusout", onBlur, true);
      editor.off("selectionUpdate", onTx);
      editor.off("transaction", onTx);
    };
  }, [editor]);

  if (focusKind === "none" || typeof document === "undefined") return null;

  const dismiss = () => {
    haptic("light");
    editor.commands.blur();
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFocusKind("none");
  };

  const keepFocus = (e: React.PointerEvent) => e.preventDefault();
  const run = (fn: () => void) => {
    haptic("light");
    fn();
  };

  const bottomOffset = !nativeApp && vp.keyboardOpen ? Math.max(0, window.innerHeight - (vp.top + vp.height)) : 0;

  return createPortal(
    <div
      data-note-kbd-bar
      data-above-keyboard
      style={bottomOffset > 0 ? { bottom: bottomOffset } : undefined}
      className="m-note-kbd-bar fixed inset-x-0 bottom-0 z-50 px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] desktop:hidden"
    >
      <div className="m-glass-pill flex h-11 items-center gap-1 rounded-full px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {focusKind === "body" ? (
            <>
              <button
                type="button"
                aria-label={tr("shell.context.bold")}
                aria-pressed={editor.isActive("bold")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleBold().run())}
                className={cn("m-kbd-tool", editor.isActive("bold") && "is-on")}
              >
                <Bold className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("shell.context.italic")}
                aria-pressed={editor.isActive("italic")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleItalic().run())}
                className={cn("m-kbd-tool", editor.isActive("italic") && "is-on")}
              >
                <Italic className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.heading", { level: 2 })}
                aria-pressed={editor.isActive("heading")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleHeading({ level: 2 }).run())}
                className={cn("m-kbd-tool", editor.isActive("heading") && "is-on")}
              >
                <Heading2 className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.bulletList")}
                aria-pressed={editor.isActive("bulletList")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleBulletList().run())}
                className={cn("m-kbd-tool", editor.isActive("bulletList") && "is-on")}
              >
                <List className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.todoList")}
                aria-pressed={editor.isActive("taskList")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleTaskList().run())}
                className={cn("m-kbd-tool", editor.isActive("taskList") && "is-on")}
              >
                <ListTodo className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.code")}
                aria-pressed={editor.isActive("code")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleCode().run())}
                className={cn("m-kbd-tool", editor.isActive("code") && "is-on")}
              >
                <Code className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.common.undo")}
                disabled={!editor.can().undo()}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().undo().run())}
                className="m-kbd-tool disabled:opacity-30"
              >
                <Undo2 className="size-[16px]" />
              </button>
              <button
                type="button"
                aria-label={tr("editor.occlusion.redoAria")}
                disabled={!editor.can().redo()}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().redo().run())}
                className="m-kbd-tool disabled:opacity-30"
              >
                <Redo2 className="size-[16px]" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => {
                haptic("light");
                if (editorDom(editor)) {
                  editor.view.focus();
                  editor.commands.setTextSelection(1);
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13.5px] font-medium text-muted-foreground active:bg-foreground/10 active:text-foreground"
            >
              {tr("notes.phone.editBody")}
            </button>
          )}
        </div>
        <span className="h-5 w-px shrink-0 bg-border/80" aria-hidden />
        <button
          type="button"
          aria-label={tr("study.hideKeyboard")}
          onPointerDown={keepFocus}
          onClick={dismiss}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground/12 px-3 text-[13.5px] font-semibold text-foreground transition-transform active:scale-95"
        >
          <span>{tr("notes.editor.common.done")}</span>
          <ChevronDown className="size-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
