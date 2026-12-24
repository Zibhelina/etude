import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Play, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { PhoneSheet } from "@/components/phone-decks-sheets";
import { haptic } from "@/lib/haptics";
import { deckTerm, enc, quoteQuery } from "./status";

export function PhoneCustomStudySheet({
  open,
  onClose,
  deck,
  tags,
  adaptive,
}: {
  open: boolean;
  onClose(): void;
  deck: string;
  tags: string[];
  adaptive?: boolean;
}) {
  const { t, fmtNumber: fn } = useI18n();
  const [q, setQ] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = (query: string) => {
    haptic("medium");
    onClose();
    navigate(`/study?deck=${enc(deck)}&q=${enc(query)}`);
  };

  useEffect(() => {
    if (!open) {
      setQ("");
      setCount(null);
      setErr(null);
      return;
    }
    if (!q.trim()) {
      setCount(null);
      setErr(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api
        .search(`${deckTerm(deck)} (${q})`, { limit: 1 })
        .then((r) => {
          if (!live) return;
          setCount(r.total);
          setErr(null);
        })
        .catch((e) => {
          if (!live) return;
          setCount(null);
          setErr((e as Error).message.replace(/^search: /, ""));
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, open, deck]);

  const presets: [string, string][] = [
    ["is:due", t("decks.detail.customDueOnly")],
    ["is:new", t("decks.detail.customNewOnly")],
    ["rated:1:1", t("decks.detail.customFailedToday")],
    ["prop:lapses>=2", t("decks.detail.customForgotten")],
  ];

  return (
    <PhoneSheet open={open} onClose={onClose} title={t("decks.detail.customStudy")}>
          <div>
            {presets.map(([query, label]) => (
              <button
                key={query}
                type="button"
                className="pdr-line pdr-row-hl"
                onClick={() => go(query)}
              >
                <span>{label}</span>
                <ChevronRight className="size-4 text-muted-foreground/65" />
              </button>
            ))}
            {adaptive && (
              <button
                type="button"
                className="pdr-line pdr-row-hl"
                onClick={() => {
                  haptic("medium");
                  onClose();
                  navigate(`/study?${new URLSearchParams({ deck, placement: String(Date.now()) })}`);
                }}
              >
                <span>{t("decks.detail.findMyLevel")}</span>
                <span className="text-xs text-muted-foreground">{t("decks.detail.placementBadge")}</span>
              </button>
            )}
          </div>

          {tags.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">{t("decks.detail.byTag")}</div>
              <div className="flex flex-wrap gap-1.5">
                {tags.slice(0, 16).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => go(`tag:${quoteQuery(tag)}`)}
                    className="min-h-[32px] rounded-full border border-[var(--et-hairline)] bg-card px-3 text-[12.5px] font-medium text-foreground active:opacity-70"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </div>
          )}

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim() && !err && count !== 0) go(q.trim());
        }}
      >
        <label className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-[var(--phone-sub)]">{t("decks.detail.anySearch")}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="tag:exam::core is:due" className="font-mono text-base outline-none" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
        </label>
        <p className={cn("mt-1.5 min-h-4 text-xs", err ? "text-destructive" : "text-muted-foreground")}>
          {err ?? (count != null ? t("decks.detail.matchingCards", { count, n: fn(count) }) : "is:due · is:new · tag:x · rated:1:1 · prop:lapses>=2")}
        </p>
        <button type="submit" disabled={!q.trim() || !!err || count === 0} className="pdr-btn is-primary is-wide mt-3">{t("decks.common.practice")}</button>
      </form>
    </PhoneSheet>
  );
}

export function CustomStudy({ deck, tags, disabled, quiet, adaptive }: { deck: string; tags: string[]; disabled?: boolean; quiet?: boolean; adaptive?: boolean }) {
  const { t, fmtNumber: fn } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = (query: string) => navigate(`/study?deck=${enc(deck)}&q=${enc(query)}`);

  useEffect(() => {
    if (!open || !q.trim()) {
      setCount(null);
      setErr(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .search(`${deckTerm(deck)} (${q})`, { limit: 1 })
        .then((r) => {
          if (!live) return;
          setCount(r.total);
          setErr(null);
        })
        .catch((e) => {
          if (!live) return;
          setCount(null);
          setErr((e as Error).message.replace(/^search: /, ""));
        });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open, deck]);

  // Group tags by their first segment so long tag lists stay navigable.
  const groups = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of tags) {
      const head = t.split("::")[0];
      m.set(head, [...(m.get(head) ?? []), t]);
    }
    return [...m.entries()];
  }, [tags]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {quiet ? (
            <button type="button" disabled={disabled} className="dk-stack-link">
              {t("decks.detail.customStudy")}
              <ChevronDown size={14} aria-hidden />
            </button>
          ) : (
            <Button variant="ghost" size="lg" className="flex-1 gap-1.5 px-4 sm:flex-none" disabled={disabled}>
              {t("decks.detail.customStudy")}
              <ChevronDown className="size-4" />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 sm:w-64" collisionPadding={16}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("decks.detail.customMenuLabel")}</DropdownMenuLabel>
          <DropdownMenuItem className="h-10" onClick={() => go("is:due")}>{t("decks.detail.customDueOnly")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("is:new")}>{t("decks.detail.customNewOnly")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("rated:1:1")}>{t("decks.detail.customFailedToday")}</DropdownMenuItem>
          <DropdownMenuItem className="h-10" onClick={() => go("prop:lapses>=2")}>{t("decks.detail.customForgotten")}</DropdownMenuItem>
          {adaptive && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-10" onClick={() => navigate(`/study?${new URLSearchParams({ deck, placement: String(Date.now()) })}`)}>
                {t("decks.detail.findMyLevel")}
                <span className="ml-auto text-xs text-muted-foreground">{t("decks.detail.placementBadge")}</span>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="h-10" disabled={!tags.length}>{t("decks.detail.byTag")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
              {groups.map(([head, list], gi) => (
                <div key={head}>
                  {gi > 0 && <DropdownMenuSeparator />}
                  {list.length > 1 && (
                    <DropdownMenuItem className="h-9 font-medium" onClick={() => go(`tag:${quoteQuery(head)}`)}>{head} <span className="ml-auto text-xs text-muted-foreground">{t("decks.detail.tagGroupAll")}</span></DropdownMenuItem>
                  )}
                  {list.map((tag) => (
                    <DropdownMenuItem key={tag} className={cn("h-9 font-mono text-[12.5px]", list.length > 1 && "pl-5")} onClick={() => go(`tag:${quoteQuery(tag)}`)}>{list.length > 1 ? tag.slice(head.length + 2) || tag : tag}</DropdownMenuItem>
                  ))}
                </div>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="h-10" onClick={() => setOpen(true)}><Search />{t("decks.detail.anySearch")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("decks.detail.customStudy")}</DialogTitle>
            <DialogDescription>{t("decks.detail.customDialogDescription")}</DialogDescription>
          </DialogHeader>
          <div>
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && !err && go(q.trim())} placeholder="tag:exam::core is:due" className="h-10 font-mono text-[13px]" />
            <p className={cn("mt-1.5 min-h-4 text-xs", err ? "text-destructive" : "text-muted-foreground")}>
              {err ?? (count != null ? t("decks.detail.matchingCards", { count, n: fn(count) }) : "is:due · is:new · tag:x · rated:1:1 · prop:lapses>=2 · type:numeric")}
            </p>
          </div>
          <DialogFooter>
            <Button className="h-10" disabled={!q.trim() || !!err || count === 0} onClick={() => go(q.trim())}><Play className="size-4" />{t("decks.common.practice")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
