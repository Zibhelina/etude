import { useRef, type ComponentProps } from "react";
import { Search, X } from "lucide-react";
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
