import { PageTitle } from "@/components/ui/workspace";
import { Check, SlidersHorizontal, Plus, X } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { builtinTypeName } from "@/components/type-editor/starter";
import type { DeckNode, TypeSummary } from "@/lib/api";
import { FlashcardsDesktopNav } from "@/components/flashcards-subpages";
import { fmtNumber } from "@/lib/i18n";
import { CHIPS, FLAG } from "./query";
import type { Dispatch, JSX, SetStateAction } from "react";
import type { LucideIcon } from "lucide-react";
import type { TranslateParams } from "@/lib/i18n";

interface DesktopBrowseHeaderProps {
  t: (key: string, params?: TranslateParams) => string;
  chips: Set<string>;
  deckF: string;
  setDeckF: Dispatch<SetStateAction<string>>;
  typeF: string;
  setTypeF: Dispatch<SetStateAction<string>>;
  order: string;
  total: number;
  error: string | null;
  setCreating: Dispatch<SetStateAction<boolean>>;
  decks: DeckNode[];
  types: TypeSummary[];
  copy: (english: string, nearest: string) => string;
  filtered: boolean;
  typeName: Map<string, string>;
  loaded: boolean;
  showTools: boolean;
  clear: () => void;
  sortBy: (o: string) => void;
  Direction: LucideIcon;
  orders: { value: string; label: string }[];
  search: JSX.Element;
  toggleChip: (key: string) => void;
  fullInspector: boolean;
  chip: (key: string, label: string, term: string) => JSX.Element;
}

export function DesktopBrowseHeader({ t, chips, deckF, setDeckF, typeF, setTypeF, order, total, error, setCreating, decks, types, copy, filtered, typeName, loaded, showTools, clear, sortBy, Direction, orders, search, toggleChip, fullInspector, chip }: DesktopBrowseHeaderProps) {
  return (
    <header className="bu-head" inert={fullInspector}>
          <div className="bu-head-row">
            <PageTitle>{t("editor.browse.title")}</PageTitle>
            {showTools && (
              <div className="bu-actions">
                {search}
                <button type="button" className="bu-btn is-primary" aria-keyshortcuts="N" onClick={() => setCreating(true)} title={t("editor.browse.newCardTitle")}><Plus size={15} aria-hidden />{t("editor.browse.newCard")}</button>
              </div>
            )}
          </div>
          <div className="bu-head-row">
            <FlashcardsDesktopNav current="browse" />
            {showTools && (
              <div className="bu-controls">
                <div className="bu-chips" role="group" aria-label={t("notes.database.filter")}>
                  {deckF && <button type="button" className="bu-chip is-on" onClick={() => setDeckF("")} aria-label={t("editor.browse.clearDeckAria", { deck: deckF })}><span className="truncate">{deckF.split("::").pop()}</span><X size={12} aria-hidden /></button>}
                  {typeF && <button type="button" className="bu-chip is-on" onClick={() => setTypeF("")} aria-label={`${typeName.get(typeF) ?? typeF} · ${t("editor.common.remove")}`}><span className="truncate">{typeName.get(typeF) ?? typeF}</span><X size={12} aria-hidden /></button>}
                  {chips.has("today") && <button type="button" className="bu-chip is-on" onClick={() => toggleChip("today")}>{t("editor.filter.missedToday")}<X size={12} aria-hidden /></button>}
                  {CHIPS.filter(([key]) => key !== "today" && key !== "suspended").map(([key, label, term]) => chip(key, t(label), term))}
                  {chip(FLAG, copy("Flagged", FLAG), `tag:${FLAG}`)}
                  {chip("suspended", t("editor.filter.suspended"), "is:suspended")}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" className="bu-chip is-icon" aria-label={`${t("notes.database.filter")} · ${t("editor.browse.sortBy")}`} title={`${t("notes.database.filter")} · ${t("editor.browse.sortBy")}`}><SlidersHorizontal size={14} aria-hidden /></button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="browse-menu">
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.col.deck")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          <DropdownMenuItem onSelect={() => setDeckF("")}>{t("editor.browse.allDecks")}{!deckF && <Check className="ml-auto" />}</DropdownMenuItem>
                          {decks.filter((d) => !d.archived).map((d) => (
                            <DropdownMenuItem key={d.name} onSelect={() => setDeckF(d.name)} style={{ paddingLeft: 10 + Math.min(6, d.depth) * 14 }}>
                              <span className="truncate" title={d.name}>{d.name.split("::").pop()}</span>{deckF === d.name && <Check className="ml-auto" />}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.col.type")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          <DropdownMenuItem onSelect={() => setTypeF("")}>{t("editor.browse.anyType")}{!typeF && <Check className="ml-auto" />}</DropdownMenuItem>
                          {types.map((item) => <DropdownMenuItem key={item.id} onSelect={() => setTypeF(item.id)}>{builtinTypeName(item, t)}{typeF === item.id && <Check className="ml-auto" />}</DropdownMenuItem>)}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t("editor.browse.sortBy")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="browse-menu">
                          {orders.map(({ value, label }) => <DropdownMenuItem key={value} onSelect={() => sortBy(value)}>{label}{value === order && <Direction className="ml-auto" />}</DropdownMenuItem>)}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSeparator />
                      <DropdownMenuCheckboxItem checked={chips.has("today")} onCheckedChange={() => toggleChip("today")}>{t("editor.filter.missedToday")}</DropdownMenuCheckboxItem>
                      {filtered && <DropdownMenuItem onSelect={clear}>{t("editor.browse.clearSearchAndFilters")}</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <small className="bu-count" data-browse-count aria-live="polite">{loaded && !error && t("editor.common.cardCount", { count: total, n: fmtNumber(total) })}</small>
              </div>
            )}
          </div>
        </header>
  );
}
