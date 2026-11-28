"use client"

import { cn } from "cn"

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export type FilterOption<Value extends string = string> = {
  value: Value
  label: string
}

export interface FilterToggleGroupProps<Value extends string> {
  /** Options rendered as toggle buttons, in display order. */
  options: readonly FilterOption<Value>[]
  /** Currently active option. */
  value: Value
  /** Called with the next value; never fires with the already active value. */
  onValueChange: (value: Value) => void
  /** Accessible name for the group, which has no visible label. */
  ariaLabel: string
  className?: string
}

/**
 * Single-select segmented control shared by the dashboard filter rows.
 */
export function FilterToggleGroup<Value extends string>({
  options,
  value,
  onValueChange,
  ariaLabel,
  className,
}: FilterToggleGroupProps<Value>) {
  return (
    <ToggleGroup
      aria-label={ariaLabel}
      value={[value]}
      onValueChange={(next) => {
        const [selected] = next
        // Single-select groups clear on re-click; a filter always stays active.
        if (selected && selected !== value) {
          onValueChange(selected as Value)
        }
      }}
      variant="outline"
      size="sm"
      className={cn("flex-wrap", className)}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
