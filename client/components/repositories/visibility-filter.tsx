"use client"

import {
  FilterToggleGroup,
  type FilterOption,
} from "@/components/repositories/filter-toggle-group"

export type VisibilityFilterValue = "all" | "public" | "private"

const VISIBILITY_OPTIONS: readonly FilterOption<VisibilityFilterValue>[] = [
  { value: "all", label: "All" },
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
]

export interface VisibilityFilterProps {
  value: VisibilityFilterValue
  onValueChange: (value: VisibilityFilterValue) => void
  className?: string
}

/**
 * Repository visibility filter: All / Public / Private.
 */
export function VisibilityFilter({
  value,
  onValueChange,
  className,
}: VisibilityFilterProps) {
  return (
    <FilterToggleGroup
      ariaLabel="Filter repositories by visibility"
      options={VISIBILITY_OPTIONS}
      value={value}
      onValueChange={onValueChange}
      className={className}
    />
  )
}
