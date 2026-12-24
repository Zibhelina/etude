import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Hover help in a rail, nothing when the label is already showing. The Tooltip stays mounted either way (only its
 * content comes and goes), so the button inside isn't remounted on toggle and its own transitions get to play.
 */
export function Tip({ show, label, children }: { show: boolean; label: React.ReactNode; children: React.ReactElement }) {
  return (
    <Tooltip disabled={!show} delayDuration={120} disableHoverableContent>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} className="pointer-events-none">{label}</TooltipContent>
    </Tooltip>
  );
}
