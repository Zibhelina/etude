import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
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
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
        close: <XIcon className="size-3.5" strokeWidth={2} />,
      }}
      toastOptions={{
        classNames: {
          toast: "backdrop-blur-[18px] [box-shadow:var(--et-glass-shadow)]",
          title: "!text-foreground font-medium",
          description: "!text-muted-foreground",
          actionButton: "!h-7 !rounded-full !border !border-[var(--et-glass-border)] !bg-foreground/10 !px-3 !text-[12px] !font-medium !text-foreground hover:!bg-foreground/15 !whitespace-nowrap !shrink-0",
          cancelButton: "!rounded-full !bg-muted !text-foreground",
        },
      }}
      style={
        {
          "--normal-bg": "var(--et-glass-bg-strong)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--et-glass-border)",
          "--border-radius": "20px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
