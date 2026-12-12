import { useId } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { builtinTypeName, cardTypeExample, cardTypeGroups, checkingLabel, isStockType, typeOrigin } from "@/components/type-editor/starter";
import type { TypeSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import "./card-type-picker.css";

export function CardTypePicker({ types, value, onChange, disabled }: {
  types: TypeSummary[];
  value: string;
  onChange(id: string): void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const selected = types.find((type) => type.id === value);
  const label = selected ? builtinTypeName(selected, t) : value;
  const selectionId = useId();
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled || !types.length}>
      <SelectTrigger className="card-type-trigger w-full min-w-0" aria-label={t("market.kind.type")} aria-describedby={selectionId}>
        <SelectValue><span id={selectionId} className="truncate">{label}</span></SelectValue>
      </SelectTrigger>
      <SelectContent className="card-type-menu" position="popper" align="start" collisionPadding={12}>
        {cardTypeGroups(types, t).map((group) => (
          <SelectGroup key={group.key}>
            <SelectLabel>
              <strong>{group.title}</strong>{group.sub && <> · {group.sub}</>}
            </SelectLabel>
            {group.types.map((type) => {
              const name = builtinTypeName(type, t);
              const example = cardTypeExample(type, t);
              return (
                <SelectItem key={type.id} value={type.id} textValue={name}>
                  <span className="card-type-option">
                    <span className="font-medium">{name}</span>
                    {!isStockType(type) && <span className="text-xs text-muted-foreground">{typeOrigin(type, t)}</span>}
                    <span className="card-type-check">{checkingLabel(type, t)}</span>
                    {example && <span className="basis-full text-xs text-muted-foreground">{example}</span>}
                  </span>
                </SelectItem>
              );
            })}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
