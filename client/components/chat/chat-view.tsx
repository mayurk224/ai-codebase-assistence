"use client";

import Link from "next/link";
import { ArrowLeftIcon, CheckCircle2Icon, GitBranchIcon } from "lucide-react";
import { useRepositoryIndexing, getIndexingError } from "@/hooks/use-repo";
import { Button } from "@/components/ui/button";
import { IndexingState } from "@/components/chat/indexing-state";
import { ChatConversation } from "@/components/chat/chat-conversation";

export default function ChatView({ repoId }: { repoId: string }) {
  const { repository, indexing, status } = useRepositoryIndexing(repoId);
  const repo = repository.data;
  const ready = status.isSuccess && status.isFetchedAfterMount && !indexing.isPending && !indexing.isError && status.data.indexStatus === "READY";
  const error = indexing.isError ? getIndexingError(indexing.error) : status.isError ? getIndexingError(status.error) : null;
  function retry() {
    if (indexing.isPending) return;
    indexing.reset();
    if (status.isError) void status.refetch();
    else indexing.mutate(repoId);
  }
  return <div className="flex h-dvh min-h-0 flex-col bg-background">
    <a href="#repository-chat" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:p-3 focus:ring-2">Skip to chat</a>
    <header className="z-30 flex h-18 shrink-0 items-center gap-3 border-b bg-background px-4 py-3 sm:px-8">
      <Link href="/dashboard" aria-label="Back to repositories" className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><ArrowLeftIcon aria-hidden="true" className="size-5" /></Link>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-base font-semibold" title={repo?.fullName}>{repo?.fullName ?? "Repository chat"}</h1>
        {repo ? <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"><GitBranchIcon aria-hidden="true" className="size-3 shrink-0" /><span className="truncate" title={repo.defaultBranch}>{repo.defaultBranch}</span></p> : null}
      </div>
      {ready ? <span role="status" className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2Icon aria-hidden="true" className="size-4" /><span className="hidden sm:inline">Indexing complete (100%) · </span>Ready</span> : null}
    </header>
    <main id="repository-chat" tabIndex={-1} className="flex min-h-0 flex-1 flex-col focus:outline-none">
      {repository.isError ? <div className="m-auto max-w-lg space-y-4 p-6"><h2 className="text-xl font-semibold">Couldn&apos;t load this repository</h2>
        <p role="alert" className="text-sm/6 text-destructive">{getIndexingError(repository.error)}</p>
        <Button variant="outline" className="min-h-11" disabled={repository.isFetching} onClick={() => void repository.refetch()}>Retry repository</Button>
      </div> : !repo ? <p role="status" className="m-auto p-8 text-sm text-muted-foreground">Loading repository…</p>
        : ready ? <ChatConversation repository={repo} />
          : <div className="min-h-0 flex-1 overflow-y-auto"><IndexingState status={status.data} error={error}
            busy={indexing.isPending || status.isFetching} onRetry={retry} /></div>}
    </main>
  </div>;
}
