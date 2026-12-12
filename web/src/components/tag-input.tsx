import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function TagInput({ value, known, onChange }: { value: string[]; known: string[]; onChange(v: string[]): void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const id = useMemo(() => `tags-${Math.random().toString(36).slice(2)}`, []);
  const add = (tagText: string) => {
    const tag = tagText.trim().replace(/\s+/g, "-");
    if (tag && !value.includes(tag)) onChange([...value, tag]);
    setText("");
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border bg-transparent px-2 py-1.5 focus-within:border-ring">
      {value.map((tag) => (
        <span key={tag} className="flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">
          {tag}
          <button onClick={() => onChange(value.filter((x) => x !== tag))} className="text-muted-foreground hover:text-foreground" aria-label={t("editor.tagInput.removeAria", { tag })}><X className="size-3" /></button>
        </span>
      ))}
      <input
        data-inline-input
        list={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" || e.key === "," || e.key === " ") {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => text && add(text)}
        className="min-w-24 flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground"
        placeholder={value.length ? "" : t("editor.tagInput.placeholder")}
      />
      <datalist id={id}>{known.map((tag) => <option key={tag} value={tag} />)}</datalist>
    </div>
  );
}
