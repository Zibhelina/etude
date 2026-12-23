import {
  CheckIcon,
  InfoIcon,
  Loader2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      closeButton
      icons={{
        success: <CheckIcon className="size-4 text-[var(--review)]" strokeWidth={2.1} />,
        info: <InfoIcon className="size-4 text-muted-foreground" strokeWidth={1.85} />,
        warning: <TriangleAlertIcon className="size-4 text-[var(--learn)]" strokeWidth={1.85} />,
        error: <span aria-hidden className="inline-block size-2 rounded-full bg-[var(--danger)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--danger)_18%,transparent)]" />,
        loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
        close: <XIcon className="size-3.5" strokeWidth={1.9} />,
      }}
      toastOptions={{
        classNames: {
          title: "!text-foreground font-medium",
          description: "!text-muted-foreground",
          actionButton: "!h-auto !rounded-md !border-0 !bg-transparent !px-1.5 !py-1 !text-[13px] !font-semibold !text-foreground hover:!bg-transparent hover:!opacity-75 !whitespace-nowrap !shrink-0",
          cancelButton: "!rounded-lg !bg-muted !text-foreground",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "12px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
