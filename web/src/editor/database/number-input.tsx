import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

/** The number a finished draft stands for: undefined when cleared, null when it is not a number. */
export function readNumberDraft(text: string): number | undefined | null {
  if (!text.trim()) return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | undefined;
  /** Runs once the person leaves the field or presses Enter, never for a half-typed value. */
  commit: (value: number | undefined) => void;
};

/** A number field that keeps what is being typed to itself. Escape brings back the saved value. */
export function NumberInput({ value, commit, ...input }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  // A lone "-" reads as an empty field, which must not clear the saved value.
  const unreadable = useRef(false);
  const finish = () => {
    if (draft === null) return;
    setDraft(null);
    const next = unreadable.current ? null : readNumberDraft(draft);
    if (next !== null && next !== value) commit(next);
  };
  // Closing the panel can remove a focused field without a blur.
  const latest = useRef(finish);
  latest.current = finish;
  useEffect(() => () => latest.current(), []);
  return (
    <input
      {...input}
      type="number"
      value={draft ?? value ?? ""}
      onChange={(e) => {
        unreadable.current = !!e.target.validity?.badInput;
        setDraft(e.target.value);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") finish();
        else if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}
