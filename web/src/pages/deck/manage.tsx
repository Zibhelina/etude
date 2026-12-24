import { useState } from "react";
import { Archive, ArchiveRestore, ArrowUpToLine, BarChart3, ChevronRight, Download, FolderInput, Library, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DeckFull } from "@/components/deck-options";
import { api, type DeckNode } from "@/lib/api";
import { etudeDownload } from "@/lib/local-url";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { Block, LinkRow, Section } from "@/components/page";
import { childrenOf, clashes, leafOf, moveDeck, MoveDeckDialog, parentOf } from "@/components/move-deck";
import { useDeckActions } from "@/components/deck-actions";
import { haptic } from "@/lib/haptics";
import { deckTerm, enc, packName, rich } from "./status";

/** Manage on a phone: one hairline row per action. */
export function PhoneManage({ deck, decks, onSkin, onRename }: { deck: DeckFull; decks: DeckNode[]; onSkin(): void; onRename(): void }) {
  const { t } = useI18n();
  const [moving, setMoving] = useState(false);
  const parent = parentOf(deck.name);
  const deckActions = useDeckActions(() => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1"));
  const skin = deck.config.skin;
  const skinName = skin?.startsWith("skin:") ? t(`decks.skin.art.${skin.slice(5)}`) : skin ? t("decks.icon.tabImage") : "";
  const row = (label: string, onClick: () => void, value = "") => (
    <button type="button" className="pdr-line pdr-row-hl" disabled={deckActions.busy} onClick={() => { haptic("light"); onClick(); }}>
      <span>{label}</span>
      {value && <small>{value}</small>}
      <ChevronRight aria-hidden />
    </button>
  );
  return (
    <div>
      {row(t("decks.skin.change"), onSkin, skinName)}
      {row(t("decks.detail.renameDeckAria"), onRename)}
      {row(t("decks.detail.moveDeckTitle"), () => setMoving(true), parent ? leafOf(parent) : t("decks.phone.topLevel"))}
      {row(t("decks.detail.browseCardsTitle"), () => navigate(`/browse?q=${enc(deckTerm(deck.name))}`))}
      {row(t("decks.detail.statsTitle"), () => navigate(`/stats?deck=${enc(deck.name)}`))}
      <a className="pdr-line pdr-row-hl" href={api.exportUrl({ deck: deck.name })} onClick={etudeDownload} download={packName(deck.name)}>
        <span>{t("decks.detail.exportPackTitle")}</span>
        <Download aria-hidden />
      </a>
      {row(t(deck.archived ? "decks.detail.unarchiveTitle" : "decks.detail.archiveTitle"), () => void deckActions.archive(deck.name, !deck.archived))}
      <button type="button" className="pdr-line pdr-row-hl is-danger" disabled={deckActions.busy} onClick={() => { haptic("warning"); void deckActions.requestDelete(deck.name); }}>
        <span>{t("decks.detail.deleteDeckTitle")}</span>
      </button>
      <MoveDeckDialog deck={moving ? deck.name : null} decks={decks} onOpenChange={setMoving} onMoved={(to) => navigate(`/deck?name=${enc(to)}&tab=manage`, { replace: true })} />
      {deckActions.deleteDialog}
    </div>
  );
}

export function DangerZone({ deck, decks, hasChildren, onMoved }: { deck: DeckFull; decks: DeckNode[]; hasChildren: boolean; onMoved(to: string): void }) {
  const { t } = useI18n();
  const [moving, setMoving] = useState(false);
  const parent = parentOf(deck.name);
  const topClash = !!parent && clashes(decks, deck.name, "");
  const deckActions = useDeckActions(() => navigate(deck.archived ? "/?library=1&archive=1" : "/?library=1"));
  return (
    <div className="flex flex-col gap-8">
      <Section title={t("decks.detail.manageElsewhere")}>
        <LinkRow icon={Library} title={t("decks.detail.browseCardsTitle")} description={t("decks.detail.browseCardsBody")} onClick={() => navigate(`/browse?q=${enc(deckTerm(deck.name))}`)} />
        <LinkRow icon={BarChart3} title={t("decks.detail.statsTitle")} description={t("decks.detail.statsBody")} onClick={() => navigate(`/stats?deck=${enc(deck.name)}`)} />
      </Section>
      <Section title={t("decks.detail.placeInTree")}>
        <Block
          stackAside
          title={t("decks.detail.moveDeckTitle")}
          description={parent ? rich(t("decks.detail.moveDeckInside", { parent: "\0" }), <span className="text-foreground">{leafOf(parent)}</span>) : t("decks.detail.moveDeckTopLevel")}
          aside={
            <div className="flex flex-wrap gap-2">
              {parent && (
                <Button variant="outline" size="sm" className="gap-1.5" disabled={topClash} title={topClash ? t("decks.detail.topLevelClashTitle", { name: leafOf(deck.name) }) : undefined} onClick={async () => {
                  const to = await moveDeck(decks, deck.name, "", childrenOf(decks, "").indexOf(deck.name.split("::")[0]) + 1, () => {});
                  if (to) onMoved(to);
                }}>
                  <ArrowUpToLine className="size-4" />{t("decks.common.makeOwnDeck")}
                </Button>
              )}
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setMoving(true)}><FolderInput className="size-4" />{t("decks.common.moveTo")}</Button>
            </div>
          }
        />
      </Section>
      <MoveDeckDialog deck={moving ? deck.name : null} decks={decks} onOpenChange={setMoving} onMoved={onMoved} />
      <Section title={t("decks.detail.exportSection")}>
        <Block
          stackAside
          title={t("decks.detail.exportPackTitle")}
          description={t("decks.detail.exportPackBody")}
          aside={
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <a href={api.exportUrl({ deck: deck.name })} onClick={etudeDownload} download={packName(deck.name)}>
                <Download className="size-4" />{t("decks.detail.download")}
              </a>
            </Button>
          }
        />
      </Section>
      <Section title={t("decks.detail.dangerZone")} tone="danger">
        <Block
          stackAside
          title={deck.archived ? t("decks.detail.unarchiveTitle") : t("decks.detail.archiveTitle")}
          description={deck.archived ? t("decks.detail.unarchiveBody") : t("decks.detail.archiveBody")}
          aside={<Button variant="outline" size="sm" className="gap-1.5" disabled={deckActions.busy} onClick={() => deckActions.archive(deck.name, !deck.archived)}>{deck.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}{deck.archived ? t("decks.common.restore") : t("decks.common.archiveAction")}</Button>}
        />
        <Block
          stackAside
          title={t("decks.detail.deleteDeckTitle")}
          description={hasChildren ? t("decks.detail.deleteDeckWithSubdecksBody") : t("decks.detail.deleteDeckBody")}
          aside={
            <Button variant="outline" size="sm" className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={deckActions.busy} onClick={() => deckActions.requestDelete(deck.name)}>
              <Trash2 className="size-4" />{t("decks.common.delete")}
            </Button>
          }
        />
      </Section>
      {deckActions.deleteDialog}
    </div>
  );
}
