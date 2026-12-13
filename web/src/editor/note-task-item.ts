// Extends TipTap's TaskItem with a `partial` ("in progress", `- [/]` / `* [/]`) state:
//   - Backward-compatible: `checked` stays boolean (`false` when partial), `partial` defaults to `false`.
//   - DOM: sets `data-partial="true"` on `<li>`, `checkbox.indeterminate = true`, and `aria-checked="mixed"`.
//   - Interaction: normal click on partial finishes it (`checked: true, partial: false`);
//     Alt+click on any checkbox toggles partial (`checked: false, partial: !partial`).
import { getRenderedAttributes, renderNestedMarkdownContent, wrappingInputRule } from "@tiptap/core";
import TaskItem from "@tiptap/extension-task-item";

const visuallyHiddenStyle =
  "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0";

const inputRegex = /^\s*(\[([ xX/])?\])\s$/;

const isPartial = (attrs: Record<string, unknown> | undefined) => !attrs?.checked && !!attrs?.partial;

export const NoteTaskItem = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      partial: {
        default: false,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-partial") === "true",
        renderHTML: (attributes: Record<string, unknown>) =>
          isPartial(attributes) ? { "data-partial": "true" } : {},
      },
    };
  },

  renderMarkdown: (node, h) => {
    const mark = node.attrs?.checked ? "x" : isPartial(node.attrs) ? "/" : " ";
    return renderNestedMarkdownContent(node, h, `- [${mark}] `, undefined, { indentMainContent: true });
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement("li");
      const checkboxWrapper = document.createElement("label");
      const checkboxStyler = document.createElement("span");
      const checkbox = document.createElement("input");
      const content = document.createElement("div");

      checkboxStyler.style.cssText = visuallyHiddenStyle;

      const updateA11Y = (currentNode: typeof node) => {
        const partial = isPartial(currentNode.attrs);
        const label =
          this.options.a11y?.checkboxLabel?.(currentNode, !!currentNode.attrs.checked) ||
          `Task item checkbox for ${currentNode.textContent || "empty task item"}`;
        checkbox.setAttribute("aria-label", label);
        checkbox.setAttribute("aria-checked", currentNode.attrs.checked ? "true" : partial ? "mixed" : "false");
        checkboxStyler.textContent = label;
      };

      const syncState = (currentNode: typeof node) => {
        const checked = !!currentNode.attrs.checked;
        const partial = isPartial(currentNode.attrs);
        listItem.dataset.checked = String(checked);
        if (partial) listItem.dataset.partial = "true";
        else delete listItem.dataset.partial;
        checkbox.checked = checked;
        checkbox.indeterminate = partial;
        updateA11Y(currentNode);
      };

      checkboxWrapper.contentEditable = "false";
      checkbox.type = "checkbox";
      checkbox.addEventListener("mousedown", (event) => event.preventDefault());

      const togglePartial = () => {
        if (!editor.isEditable || typeof getPos !== "function") return;
        editor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .command(({ tr }) => {
            const position = getPos();
            if (typeof position !== "number") return false;
            const currentNode = tr.doc.nodeAt(position);
            if (!currentNode) return false;
            tr.setNodeMarkup(position, undefined, {
              ...currentNode.attrs,
              checked: false,
              partial: !isPartial(currentNode.attrs),
            });
            return true;
          })
          .run();
      };

      // Alt+click or right-click on the circle toggles the partial ("half-done") state directly.
      checkbox.addEventListener("click", (event) => {
        if (!event.altKey) return;
        event.preventDefault();
        togglePartial();
        // A cancelled native click rolls the checkbox back after the listener returns.
        queueMicrotask(() => syncState(current));
      });
      checkbox.addEventListener("contextmenu", (event) => {
        if (!editor.isEditable) return;
        event.preventDefault();
        togglePartial();
      });

      checkbox.addEventListener("change", (event) => {
        if (!editor.isEditable && !this.options.onReadOnlyChecked) {
          syncState(current);
          return;
        }
        const checked = (event.target as HTMLInputElement).checked;
        if (editor.isEditable && typeof getPos === "function") {
          editor
            .chain()
            .focus(undefined, { scrollIntoView: false })
            .command(({ tr }) => {
              const position = getPos();
              if (typeof position !== "number") return false;
              const currentNode = tr.doc.nodeAt(position);
              if (!currentNode) return false;
              tr.setNodeMarkup(position, undefined, {
                ...currentNode.attrs,
                checked,
                partial: false,
              });
              return true;
            })
            .run();
        }
        if (!editor.isEditable && this.options.onReadOnlyChecked) {
          if (!this.options.onReadOnlyChecked(current, checked)) syncState(current);
        }
      });

      Object.entries(this.options.HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, value);
      });

      checkboxWrapper.append(checkbox, checkboxStyler);
      listItem.append(checkboxWrapper, content);

      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, value);
      });
      syncState(node);

      let prevRenderedAttributeKeys = new Set(Object.keys(HTMLAttributes));
      let current = node;

      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode) => {
          if (updatedNode.type !== this.type) return false;
          current = updatedNode;
          const extensionAttributes = editor.extensionManager.attributes;
          const newHTMLAttributes = getRenderedAttributes(updatedNode, extensionAttributes);
          const newKeys = new Set(Object.keys(newHTMLAttributes));
          const staticAttrs = this.options.HTMLAttributes;
          prevRenderedAttributeKeys.forEach((key) => {
            if (!newKeys.has(key)) {
              if (key in staticAttrs) listItem.setAttribute(key, staticAttrs[key]);
              else listItem.removeAttribute(key);
            }
          });
          Object.entries(newHTMLAttributes).forEach(([key, value]) => {
            if (value === null || value === undefined) {
              if (key in staticAttrs) listItem.setAttribute(key, staticAttrs[key]);
              else listItem.removeAttribute(key);
            } else listItem.setAttribute(key, value);
          });
          prevRenderedAttributeKeys = newKeys;
          syncState(current);
          return true;
        },
      };
    };
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: inputRegex,
        type: this.type,
        getAttributes: (match) => {
          const ch = match[match.length - 1] ?? "";
          return { checked: /x/i.test(ch), partial: ch === "/" };
        },
      }),
    ];
  },
});
