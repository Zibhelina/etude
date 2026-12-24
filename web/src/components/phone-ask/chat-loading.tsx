

export function ChatLoading() {
  return (
    <div className="m-reveal mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-6 pt-2" data-agent-loading aria-label="Loading conversation">
      {/* Simulated user bubble */}
      <div className="flex justify-end">
        <div className="m-shimmer h-10 w-[58%] rounded-[var(--et-r-lg)]" />
      </div>
      {/* Simulated assistant reply */}
      <div className="flex flex-col gap-2.5 pr-6">
        <div className="m-shimmer h-4 w-[92%] rounded-full" />
        <div className="m-shimmer h-4 w-[84%] rounded-full" />
        <div className="m-shimmer h-4 w-[66%] rounded-full" />
      </div>
      {/* Second user bubble */}
      <div className="flex justify-end pt-2">
        <div className="m-shimmer h-10 w-[44%] rounded-[var(--et-r-lg)]" />
      </div>
      {/* Second assistant reply */}
      <div className="flex flex-col gap-2.5 pr-4">
        <div className="m-shimmer h-4 w-[88%] rounded-full" />
        <div className="m-shimmer h-4 w-[95%] rounded-full" />
        <div className="m-shimmer h-4 w-[76%] rounded-full" />
        <div className="m-shimmer h-4 w-[52%] rounded-full" />
      </div>
    </div>
  );
}
