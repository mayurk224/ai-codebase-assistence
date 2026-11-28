import { Skeleton } from "@/components/ui/skeleton"

export interface RepositoriesTitleProps {
  /** Total number of repositories. */
  count: number
  /** Renders a placeholder caption while the repositories are loading. */
  isLoading?: boolean
}

/**
 * Heading block of the dashboard header: title with the repository count below.
 */
export function RepositoriesTitle({ count, isLoading = false }: RepositoriesTitleProps) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h1 className="truncate text-base font-semibold tracking-tight">Repositories</h1>
      {isLoading ? (
        <Skeleton className="h-3 w-24" />
      ) : (
        <p className="text-xs text-muted-foreground">
          {count} {count === 1 ? "repository" : "repositories"}
        </p>
      )}
    </div>
  )
}
