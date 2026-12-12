import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Input } from "./ui/input";
import { archivedPath, normalized, samePath, type Candidate, type Destination } from "@/lib/composer";
import { useI18n } from "@/lib/i18n";

/** A search string isn't a destination. Only an explicit choice can stage a create or select an existing deck. */
export function ComposerDeck({ decks, value, onChange, disabled }: {
  decks: Candidate[]; value: Destination; onChange(value: Destination): void; disabled: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const path = normalized(query);
  const conflict = archivedPath(path, decks);
  const existing = decks.find((d) => samePath(d.name, path));
  const matches = decks.filter((d) => !d.archived && d.mode === "study" && d.name.toLowerCase().includes(path.toLowerCase()));
  const choose = ({ name, id }: Destination) => { onChange({ name, id }); setOpen(false); };
  return <Popover open={open} onOpenChange={(next) => { setOpen(next); setQuery(""); }}>
    <PopoverTrigger asChild><button className="cc-deck" disabled={disabled} title={value.name} data-deck-picker>
      <span>{t("editor.common.deck")}</span><strong>{value.name || t("compose.choose")}</strong><ChevronDown size={15} />
    </button></PopoverTrigger>
    <PopoverContent align="start" className="cc-decks">
      <Input aria-label={t("compose.find")} placeholder={t("compose.find")} value={query} maxLength={500} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault(); e.stopPropagation();
          if (!path || conflict) return;
          if (!existing) choose({ name: path, id: null });
          else if (existing.mode === "study") choose(existing);
        }} />
      {conflict ? <p role="alert">{t("compose.archived")}</p> : existing?.mode === "watch" ? <p role="alert">{t("compose.watch")}</p>
        : path && !existing && <button onClick={() => choose({ name: path, id: null })}>{t("compose.create", { name: path })}</button>}
      {matches.map((d) => <button key={d.id} onClick={() => choose(d)}>{d.name}{d.id === value.id && <Check size={16} />}</button>)}
    </PopoverContent>
  </Popover>;
}
