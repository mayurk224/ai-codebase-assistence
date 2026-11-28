"use client"

import { RefreshCwIcon } from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"

export interface SyncButtonProps {
  /** Triggers a repository sync. */
  onSync: () => void
  /** Shows the spinner and blocks repeated clicks while a sync runs. */
  isSyncing?: boolean
  className?: string
}

/**
 * Syncs the repository list with GitHub.
 */
export function SyncButton({ onSync, isSyncing = false, className }: SyncButtonProps) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onSync}
      disabled={isSyncing}
      aria-busy={isSyncing}
      className={className}
    >
      <RefreshCwIcon className={cn(isSyncing && "animate-spin")} />
      {isSyncing ? "Syncing…" : "Sync"}
    </Button>
  )
}
