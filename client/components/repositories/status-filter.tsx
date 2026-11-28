"use client"

import {
  FilterToggleGroup,
  type FilterOption,
} from "@/components/repositories/filter-toggle-group"

export type StatusFilterValue = "all" | "ready" | "indexing" | "new" | "failed"

const STATUS_OPTIONS: readonly FilterOption<StatusFilterValue>[] = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "indexing", label: "Indexing" },
  { value: "new", label: "New" },
  { value: "failed", label: "Failed" },
]

export interface StatusFilterProps {
  value: StatusFilterValue
  onValueChange: (value: StatusFilterValue) => void
  className?: string
}

/**
 * Repository indexing status filter: All / Ready / Indexing / New / Failed.
 */
export function StatusFilter({
  value,
  onValueChange,
  className,
}: StatusFilterProps) {
  return (
    <FilterToggleGroup
      ariaLabel="Filter repositories by indexing status"
      options={STATUS_OPTIONS}
      value={value}
      onValueChange={onValueChange}
      className={className}
    />
  )
}
