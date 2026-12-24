

/** One centred message on the open canvas: no match, or no connection. */
export function PhoneMarketState({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="pmk-state" role="status">
      <span className="pmk-state-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      <div>{children}</div>
    </div>
  );
}

/** An entry's page before the listing arrives: banner, icon and title, facts, then previews. */
export function PhoneDetailSkeleton({ label }: { label: string }) {
  return (
    <div className="m-market-phone m-reveal -mx-4" role="status" aria-label={label}>
      <div className="m-shimmer h-[270px]" />
      <div className="flex items-end gap-4 px-4 pt-5">
        <div className="m-shimmer size-24 shrink-0 rounded-[20px]" />
        <div className="flex flex-1 flex-col gap-2.5 pb-1">
          <div className="m-shimmer h-5 w-4/5 rounded-[6px]" />
          <div className="m-shimmer h-3.5 w-2/5 rounded-[5px]" />
          <div className="m-shimmer h-9 w-24 rounded-full" />
        </div>
      </div>
      <div className="mx-4 mt-6 h-16 border-y border-[var(--pmk-rule)]" />
      <div className="flex gap-3 overflow-hidden py-5 pl-4">
        <div className="m-shimmer h-[190px] w-[290px] shrink-0 rounded-[14px]" />
        <div className="m-shimmer h-[190px] w-[290px] shrink-0 rounded-[14px]" />
      </div>
    </div>
  );
}

/** The page's own shape while the listing loads: the featured poster with the next one peeking in, then rows. */
export function PhoneMarketSkeleton({ label }: { label: string }) {
  return (
    <div className="m-reveal" role="status" aria-label={label}>
      <div className="m-shimmer mx-5 mb-3 h-6 w-28 rounded-[6px]" />
      <div className="flex gap-3 overflow-hidden pl-5">
        <div className="m-shimmer h-[376px] w-[calc(100%-44px)] shrink-0 rounded-[var(--et-r-xl)]" />
        <div className="m-shimmer h-[376px] w-24 shrink-0 rounded-[var(--et-r-xl)]" />
      </div>
      <div className="mt-8 px-5">
        <div className="m-shimmer mb-2.5 h-5 w-24 rounded-[6px]" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3.5 py-3">
            <div className="m-shimmer size-12 shrink-0 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="m-shimmer h-3.5 rounded-[5px]" style={{ width: `${50 + ((i * 17) % 30)}%` }} />
              <div className="m-shimmer h-3 w-32 rounded-[5px]" />
            </div>
            <div className="m-shimmer h-[30px] w-[72px] shrink-0 rounded-[var(--et-r-sm)]" />
          </div>
        ))}
      </div>
    </div>
  );
}
