"use client"

import type { LucideIcon } from "lucide-react"
import { CircleAlert, CircleCheck, LoaderCircle, Sparkles } from "lucide-react"
import { cn } from "cn"

import { Badge } from "@/components/ui/badge"
import type { IndexStatus } from "@/lib/api"

/** Status values surfaced by the status filter in the dashboard header. */
export type RepositoryStatus = "ready" | "indexing" | "new" | "failed"

interface StatusDescriptor {
  status: RepositoryStatus
  label: string
  icon: LucideIcon
  /** Status-specific color coding applied to the badge. */
  badgeClassName: string
  /** Extra classes for the icon (used to spin the indexing indicator). */
  iconClassName?: string
}

const STATUS_DESCRIPTORS: Record<IndexStatus, StatusDescriptor> = {
  READY: {
    status: "ready",
    label: "Ready",
    icon: CircleCheck,
    badgeClassName:
      "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  INDEXING: {
    status: "indexing",
    label: "Indexing",
    icon: LoaderCircle,
    badgeClassName:
      "border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-400",
    iconClassName: "animate-spin",
  },
  PENDING: {
    status: "new",
    label: "New",
    icon: Sparkles,
    badgeClassName:
      "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  FAILED: {
    status: "failed",
    label: "Failed",
    icon: CircleAlert,
    badgeClassName: "border-destructive/20 bg-destructive/10 text-destructive",
  },
}

/** Maps an API index status to the matching status filter value. */
export function getRepositoryStatus(indexStatus: IndexStatus): RepositoryStatus {
  return STATUS_DESCRIPTORS[indexStatus].status
}

export interface StatusBadgeProps {
  indexStatus: IndexStatus
  className?: string
}

/**
 * Color-coded badge describing a repository's indexing status.
 */
export function StatusBadge({ indexStatus, className }: StatusBadgeProps) {
  const descriptor = STATUS_DESCRIPTORS[indexStatus]
  const Icon = descriptor.icon

  return (
    <Badge
      variant="outline"
      aria-label={`Indexing status: ${descriptor.label}`}
      className={cn(descriptor.badgeClassName, className)}
    >
      <Icon aria-hidden="true" className={descriptor.iconClassName} />
      {descriptor.label}
    </Badge>
  )
}
