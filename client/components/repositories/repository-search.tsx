"use client"

import { SearchIcon, XIcon } from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export interface RepositorySearchProps {
  /** Current search query. */
  value: string
  onValueChange: (value: string) => void
  placeholder?: string
  className?: string
}

/**
 * Repository search field with a leading icon and a clear button.
 */
export function RepositorySearch({
  value,
  onValueChange,
  placeholder = "Search repositories",
  className,
}: RepositorySearchProps) {
  return (
    <div className={cn("relative min-w-0 flex-1 sm:w-56 sm:flex-none md:w-64", className)}>
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-2 my-auto size-3.5 text-muted-foreground"
      />
      <Input
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={placeholder}
        aria-label="Search repositories"
        className="pr-7 pl-7"
      />
      {value.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Clear search"
          onClick={() => onValueChange("")}
          className="absolute inset-y-0 right-1 my-auto text-muted-foreground"
        >
          <XIcon />
        </Button>
      )}
    </div>
  )
}
