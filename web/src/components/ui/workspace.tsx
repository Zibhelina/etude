import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RadioGroup } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TabsList } from "@/components/ui/tabs";
import { SelectContent, SelectTrigger } from "@/components/ui/select";
import { PopoverContent } from "@/components/ui/popover";

export function PageTitle(props: ComponentProps<"h1">) {
  return <h1 {...props} data-ui="title" />;
}

export function Action({ icon, ...props }: Omit<ComponentProps<typeof Button>, "size"> &
  ({ icon: true; "aria-label": string } | { icon?: false })) {
  return <Button type="button" size={icon ? "icon-sm" : "sm"} data-ui="action" {...props} />;
}

export function Field(props: ComponentProps<typeof Input>) {
  return <Input data-ui="field" {...props} />;
}

type SearchProps = Omit<ComponentProps<"input">, "children" | "type" | "size"> & {
  "aria-label": string;
  containerClassName?: string;
  prominent?: boolean;
  size?: "roomy";
  clear?: { label: string; run(): void; restoreFocus?: boolean };
};

export function SearchField({ containerClassName, prominent, size, clear, ...input }: SearchProps) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div data-ui="search" data-size={size} data-prominent={prominent || undefined} role="search" className={containerClassName} ref={box}
      onClick={(e) => {
        if (!(e.target as Element).closest("button, input")) box.current?.querySelector("input")?.focus();
      }}>
      <Search size={prominent ? 20 : size === "roomy" ? 18 : 16} aria-hidden />
      <input type="search" {...input} />
      {clear && !input.disabled && !input.readOnly && (
        <button type="button" aria-label={clear.label} onClick={() => {
          clear.run();
          if (clear.restoreFocus !== false) box.current?.querySelector("input")?.focus();
        }}><X size={15} aria-hidden /></button>
      )}
    </div>
  );
}

export function Panel({ grouped, ...props }: ComponentProps<"div"> & { grouped?: boolean }) {
  return <div data-ui="panel" data-grouped={grouped || undefined} {...props} />;
}

export function ViewTabs(props: Omit<ComponentProps<typeof TabsList>, "variant">) {
  return <TabsList data-ui="views" {...props} />;
}

export function ViewOptions<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange(value: T): void;
}) {
  return (
    <RadioGroup.Root data-ui="views" orientation="horizontal" aria-label={label} value={value}
      onValueChange={(key) => {
        const option = options.find(([id]) => id === key);
        if (option) onChange(option[0]);
      }}>
      {options.map(([id, text]) => <RadioGroup.Item key={id} value={id}>{text}</RadioGroup.Item>)}
    </RadioGroup.Root>
  );
}

export function ChoiceTrigger(props: Omit<ComponentProps<typeof SelectTrigger>, "size">) {
  return <SelectTrigger data-ui="choice" size="sm" {...props} />;
}

export function ChoiceContent(props: ComponentProps<typeof SelectContent>) {
  return <SelectContent position="popper" align="start" data-ui="choices" {...props} />;
}

export function ToolPopover(props: ComponentProps<typeof PopoverContent>) {
  return <PopoverContent data-ui="popover" {...props} />;
}

export function CompactMenu(props: ComponentProps<typeof DropdownMenuContent>) {
  return <DropdownMenuContent data-ui="compact-menu" collisionPadding={8} {...props} />;
}

export function CommandItem({ icon, detail, badge, trailing, children, ...props }: ComponentProps<typeof DropdownMenuItem> & {
  icon?: ReactNode; detail?: string; badge?: string; trailing?: ReactNode;
}) {
  return <DropdownMenuItem {...props}>
    {icon}<span className="ui-command-name">{children}{detail && <span>{detail}</span>}</span>
    {badge && <span className="ui-command-badge">{badge}</span>}
    {trailing && <span className="ui-command-end">{trailing}</span>}
  </DropdownMenuItem>;
}

export function ListGroup({ label, children, tools }: { label: string; children: ReactNode; tools?: ReactNode }) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  return <section data-ui="list-group" aria-label={label}>
    <div className="ui-group-heading">
      <h3><button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        <ChevronRight size={14} aria-hidden />{label}
      </button></h3>
      {tools}
    </div>
    <div id={id} hidden={!expanded}>{children}</div>
  </section>;
}

/** Keep the secondary action outside the primary target so both are keyboard reachable. */
export function ListRow({ icon, meta, action, children, ...props }: ComponentProps<"button"> & {
  icon?: ReactNode; meta?: ReactNode; action?: ReactNode;
}) {
  return <div data-ui="list-row">
    <button type="button" {...props}>
      {icon}<span className="ui-row-name">{children}</span>
      {meta && <span className="ui-row-meta">{meta}</span>}
    </button>
    {action}
  </div>;
}
