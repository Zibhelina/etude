import * as React from "react"
import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-18 w-full rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3.5 py-2.5 text-sm phone:text-base transition-[color,border-color,background-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
