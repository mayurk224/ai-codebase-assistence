"use client"

import { StatusFilter, type StatusFilterValue } from "@/components/repositories/status-filter"
import {
  VisibilityFilter,
  type VisibilityFilterValue,
} from "@/components/repositories/visibility-filter"

export interface RepositoriesFiltersProps {
  visibility: VisibilityFilterValue
  onVisibilityChange: (value: VisibilityFilterValue) => void
  status: StatusFilterValue
  onStatusChange: (value: StatusFilterValue) => void
}

/**
 * Filter sub-header: visibility filters on the left, status filters on the right.
 */
export function RepositoriesFilters({
  visibility,
  onVisibilityChange,
  status,
  onStatusChange,
}: RepositoriesFiltersProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <VisibilityFilter value={visibility} onValueChange={onVisibilityChange} />
      <StatusFilter value={status} onValueChange={onStatusChange} />
    </div>
  )
}
