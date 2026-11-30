"use client"

import * as React from "react"
import { useMutationState } from "@tanstack/react-query"
import { FolderGit2, RefreshCwIcon, SearchX, TriangleAlert } from "lucide-react"

import { AppSidebar } from "@/components/app-sidebar"
import { RepositoriesFilters } from "@/components/repositories/repositories-filters"
import { RepositoriesHeader } from "@/components/repositories/repositories-header"
import { RepositoryCard } from "@/components/repositories/repository-card"
import { RepositoryCardSkeleton } from "@/components/repositories/repository-card-skeleton"
import { getRepositoryStatus } from "@/components/repositories/status-badge"
import type { StatusFilterValue } from "@/components/repositories/status-filter"
import type { VisibilityFilterValue } from "@/components/repositories/visibility-filter"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { useRefreshRepos, useRepos } from "@/hooks/use-repo"

const SKELETON_COUNT = 6

const GRID_CLASSES = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"

export default function Page() {
  const { data: repositories, isPending, isError, error, isFetching, refetch } =
    useRepos()
  const refreshRepos = useRefreshRepos()
  const indexingMutations = useMutationState({
    filters: { mutationKey: ["repos", "index"] },
    select: (mutation) => ({
      id: mutation.mutationId,
      repoId: mutation.state.variables as string,
      status: mutation.state.status,
    }),
  })
  const [dismissedCompletions, setDismissedCompletions] = React.useState(() =>
    new Set(indexingMutations.filter((mutation) => mutation.status === "success")
      .map((mutation) => mutation.id)))
  const indexingRepoIds = React.useMemo(() => indexingMutations
    .filter((mutation) => mutation.status === "pending" ||
      (mutation.status === "success" && !dismissedCompletions.has(mutation.id)))
    .map((mutation) => mutation.repoId), [indexingMutations, dismissedCompletions])

  const [search, setSearch] = React.useState("")
  const [visibility, setVisibility] =
    React.useState<VisibilityFilterValue>("all")
  const [status, setStatus] = React.useState<StatusFilterValue>("all")

  const filteredRepositories = React.useMemo(() => {
    const list = repositories ?? []
    const query = search.trim().toLowerCase()

    return list.filter((repository) => {
      if (visibility === "public" && repository.isPrivate) return false
      if (visibility === "private" && !repository.isPrivate) return false

      // Keep active and newly completed cards visible so users can choose Chat
      // even under "New" or "Indexing". An explicit filter change clears this.
      if (status !== "all" && getRepositoryStatus(repository.indexStatus) !== status &&
          !indexingRepoIds.includes(repository.id)) {
        return false
      }

      if (query) {
        const haystack =
          `${repository.fullName} ${repository.description ?? ""}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }

      return true
    })
  }, [repositories, search, status, visibility, indexingRepoIds])

  const hasActiveFilters =
    search.trim().length > 0 || visibility !== "all" || status !== "all"

  const clearFilters = () => {
    setSearch("")
    setVisibility("all")
    setStatus("all")
  }

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="flex shrink-0 flex-col gap-4 px-4 py-4 sm:px-6">
          <RepositoriesHeader
            repositoryCount={repositories?.length ?? 0}
            isLoading={isPending}
            search={search}
            onSearchChange={setSearch}
            onSync={() => refreshRepos.mutate()}
            isSyncing={refreshRepos.isPending}
          />
          <RepositoriesFilters
            visibility={visibility}
            onVisibilityChange={setVisibility}
            status={status}
            onStatusChange={(value) => {
              setDismissedCompletions(new Set(indexingMutations
                .filter((mutation) => mutation.status === "success")
                .map((mutation) => mutation.id)))
              setStatus(value)
            }}
          />
        </header>

        <div className="flex flex-1 flex-col gap-4 p-4 sm:px-6">
          {isError ? (
            <Empty className="flex-1 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <TriangleAlert aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>Couldn&apos;t load repositories</EmptyTitle>
                <EmptyDescription>
                  {error instanceof Error
                    ? error.message
                    : "Something went wrong while loading your repositories."}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={() => refetch()} disabled={isFetching}>
                  <RefreshCwIcon
                    className={isFetching ? "animate-spin" : undefined}
                    aria-hidden="true"
                  />
                  Retry
                </Button>
              </EmptyContent>
            </Empty>
          ) : isPending ? (
            <div
              role="status"
              aria-busy="true"
              aria-label="Loading repositories"
              className={GRID_CLASSES}
            >
              <span className="sr-only">Loading repositories…</span>
              {Array.from({ length: SKELETON_COUNT }, (_, index) => (
                <RepositoryCardSkeleton key={index} />
              ))}
            </div>
          ) : filteredRepositories.length === 0 ? (
            <Empty className="flex-1 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {hasActiveFilters ? (
                    <SearchX aria-hidden="true" />
                  ) : (
                    <FolderGit2 aria-hidden="true" />
                  )}
                </EmptyMedia>
                <EmptyTitle>
                  {hasActiveFilters
                    ? "No repositories match your filters"
                    : "No repositories yet"}
                </EmptyTitle>
                <EmptyDescription>
                  {hasActiveFilters
                    ? "Try a different search term or clear the visibility and status filters."
                    : "Sync your GitHub account to load repositories."}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {hasActiveFilters ? (
                  <Button variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    onClick={() => refreshRepos.mutate()}
                    disabled={refreshRepos.isPending}
                  >
                    <RefreshCwIcon
                      className={refreshRepos.isPending ? "animate-spin" : undefined}
                      aria-hidden="true"
                    />
                    Sync repositories
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            <div className={GRID_CLASSES}>
              {filteredRepositories.map((repository) => (
                <RepositoryCard key={repository.id} repository={repository} />
              ))}
            </div>
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
