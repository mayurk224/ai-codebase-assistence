"use client"

import { ModeToggle } from "@/components/ui/ModeToggle"
import { RepositorySearch } from "@/components/repositories/repository-search"
import { RepositoriesTitle } from "@/components/repositories/repositories-title"
import { SyncButton } from "@/components/repositories/sync-button"
import { SidebarTrigger } from "@/components/ui/sidebar"

export interface RepositoriesHeaderProps {
  /** Total number of repositories shown under the title. */
  repositoryCount: number
  isLoading?: boolean
  search: string
  onSearchChange: (value: string) => void
  onSync: () => void
  isSyncing?: boolean
}

/**
 * Main dashboard sub-header: title and count on the left, actions on the right.
 */
export function RepositoriesHeader({
  repositoryCount,
  isLoading = false,
  search,
  onSearchChange,
  onSync,
  isSyncing = false,
}: RepositoriesHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-center gap-2">
        <SidebarTrigger className="-ml-1" />
        <RepositoriesTitle count={repositoryCount} isLoading={isLoading} />
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <RepositorySearch value={search} onValueChange={onSearchChange} />
        <SyncButton onSync={onSync} isSyncing={isSyncing} />
        <ModeToggle />
      </div>
    </div>
  )
}
