import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Placeholder shown while repository metadata is loading.
 */
export function RepositoryCardSkeleton() {
  return (
    <Card aria-hidden="true">
      <CardHeader>
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 rounded-lg" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-1.5 w-full rounded-full" />
      </CardContent>

      <CardFooter className="mt-auto justify-between gap-2">
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="h-6 w-20 rounded-md" />
      </CardFooter>
    </Card>
  )
}
