"use client"

import { useRouter } from "next/navigation"
import { DatabaseIcon, ExternalLinkIcon, GitBranchIcon, LockIcon, MessageCircleIcon } from "lucide-react"
import { cn } from "cn"

import type { Repository } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  LanguageDistribution,
  type LanguageStat,
} from "@/components/repositories/language-distribution"
import { LanguageIcon } from "@/components/repositories/language-icon"
import { StatusBadge } from "@/components/repositories/status-badge"

/** Descriptions longer than this are clamped and previewed on hover. */
const DESCRIPTION_TRUNCATE_THRESHOLD = 120

export interface RepositoryCardProps {
  repository: Repository
  className?: string
}

/**
 * GitHub only reports a single primary language, so the distribution collapses
 * to one entry at 100%.
 */
function toLanguageStats(language: string | null): LanguageStat[] {
  return language ? [{ name: language, percentage: 100 }] : []
}

export function RepositoryCard({ repository, className }: RepositoryCardProps) {
  const router = useRouter()
  const isReady = repository.indexStatus === "READY"
  const isIndexing = repository.indexStatus === "INDEXING"

  const owner = repository.owner?.trim() || "unknown"
  const name = repository.name?.trim() || "Untitled repository"
  const description = repository.description?.trim() || null
  const defaultBranch = repository.defaultBranch?.trim() || "main"
  const languages = toLanguageStats(repository.language)
  const isTruncated = Boolean(
    description && description.length > DESCRIPTION_TRUNCATE_THRESHOLD
  )

  const descriptionNode = !description ? (
    <p className="text-xs/relaxed text-muted-foreground italic">
      No description provided.
    </p>
  ) : isTruncated ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <p
            tabIndex={0}
            className="line-clamp-2 cursor-help rounded-sm text-xs/relaxed text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          />
        }
      >
        {description}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm text-pretty">{description}</TooltipContent>
    </Tooltip>
  ) : (
    <p className="line-clamp-2 text-xs/relaxed text-muted-foreground">
      {description}
    </p>
  )

  return (
    <Card
      className={cn(
        "h-full transition duration-200 hover:shadow-md hover:ring-foreground/20 focus-within:ring-ring/40",
        className
      )}
    >
      <CardHeader>
        <div className="flex min-w-0 items-start gap-3">
          <LanguageIcon language={repository.language} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              {repository.isPrivate ? (
                <LockIcon aria-hidden="true" className="size-3 shrink-0" />
              ) : null}
              <span className="truncate" title={owner}>
                {owner}
              </span>
            </div>
            <CardTitle className="truncate" title={name}>
              {name}
            </CardTitle>
          </div>
        </div>
        <CardAction>
          <StatusBadge indexStatus={repository.indexStatus} />
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {descriptionNode}
        <LanguageDistribution languages={languages} />

      </CardContent>

      <CardFooter className="mt-auto flex-wrap justify-between gap-2">
        <Badge
          variant="outline"
          className="min-w-0 max-w-[55%] shrink gap-1 font-mono text-[0.625rem] text-muted-foreground"
          title={`Default branch: ${defaultBranch}`}
        >
          <GitBranchIcon aria-hidden="true" />
          <span className="truncate">{defaultBranch}</span>
        </Badge>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            className="min-h-11 min-w-20 sm:min-h-9"
            onClick={() => router.push(`/chat/${encodeURIComponent(repository.id)}`)}
            aria-label={`${isReady ? "Chat with" : isIndexing ? "View progress for" : "Index"} ${repository.fullName}`}
          >
            {isReady ? <MessageCircleIcon aria-hidden="true" /> : <DatabaseIcon aria-hidden="true" />}
            {isReady ? "Chat" : repository.indexStatus === "INDEXING" ? "View progress" : "Index"}
          </Button>
          {repository.htmlUrl ? (
            <a
              href={repository.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${repository.fullName} on GitHub (opens in a new tab)`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11 sm:min-h-9")}
            >
              <ExternalLinkIcon aria-hidden="true" />
              GitHub
            </a>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 sm:min-h-9"
              disabled
              aria-label="GitHub link unavailable"
              title="GitHub link unavailable"
            >
              <ExternalLinkIcon aria-hidden="true" />
              GitHub
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
  )
}
