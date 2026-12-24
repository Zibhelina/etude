import type { ComponentType } from "react";

export type RadialIconComponent = ComponentType<{ className?: string; strokeWidth?: number }>;

export interface RadialMenuItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: RadialIconComponent;
  hint?: string;
  group?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect?: () => void;
  children?: RadialMenuItem[];
}
