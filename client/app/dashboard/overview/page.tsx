"use client"

import Link from "next/link"
import { DashboardPageHeader } from "@/components/dashboard-page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useRepos } from "@/hooks/use-repo"

export default function OverviewPage() {
  const { data: repositories, isPending, isError, refetch } = useRepos()

  return (
    <>
      <DashboardPageHeader title="Overview" />
      <div className="flex flex-1 flex-col gap-4 p-4 sm:px-6">
        {isError ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-sm">Couldn&apos;t load your repository overview.</p>
            <Button variant="outline" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : isPending ? (
          <p role="status" className="text-sm text-muted-foreground">Loading overview…</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              ["Repositories", repositories.length],
              ["Ready to chat", repositories.filter((repo) => repo.indexStatus === "READY").length],
              ["Indexing", repositories.filter((repo) => repo.indexStatus === "INDEXING").length],
            ].map(([title, count]) => (
              <Card key={title}>
                <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
                <CardContent className="text-2xl font-semibold">{count}</CardContent>
              </Card>
            ))}
          </div>
        )}
        <Button nativeButton={false} className="self-start" render={<Link href="/dashboard/repositories" />}>
          Browse repositories
        </Button>
      </div>
    </>
  )
}
