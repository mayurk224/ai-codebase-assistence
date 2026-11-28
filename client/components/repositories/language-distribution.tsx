"use client"

import { cn } from "cn"

import { resolveLanguageMeta } from "@/components/repositories/language-meta"

export interface LanguageStat {
  /** Language name as reported by GitHub. */
  name: string
  /** Share of the repository, 0-100. */
  percentage: number
}

export interface LanguageDistributionProps {
  /** Languages broken down by share, ordered from largest to smallest. */
  languages: LanguageStat[]
  className?: string
}

function formatPercentage(value: number, total: number) {
  const percentage = total > 0 ? (value / total) * 100 : 0
  const decimals = percentage > 0 && percentage < 10 ? 1 : 0
  return `${percentage.toFixed(decimals)}%`
}

/**
 * Stacked bar plus legend describing the languages used by a repository.
 */
export function LanguageDistribution({
  languages,
  className,
}: LanguageDistributionProps) {
  if (languages.length === 0) {
    return (
      <p className={cn("text-xs/relaxed text-muted-foreground italic", className)}>
        No language detected
      </p>
    )
  }

  const total = languages.reduce((sum, language) => sum + language.percentage, 0)
  const summary = languages
    .map((language) => {
      const meta = resolveLanguageMeta(language.name)
      return `${meta.label} ${formatPercentage(language.percentage, total)}`
    })
    .join(", ")

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div
        role="img"
        aria-label={`Language distribution: ${summary}`}
        className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        {languages.map((language) => {
          const meta = resolveLanguageMeta(language.name)
          return (
            <span
              key={language.name}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{
                width: `${(language.percentage / total) * 100}%`,
                backgroundColor: meta.color,
              }}
            />
          )
        })}
      </div>

      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {languages.map((language) => {
          const meta = resolveLanguageMeta(language.name)
          return (
            <li
              key={language.name}
              className="flex min-w-0 items-center gap-1.5 text-xs/relaxed text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: meta.color }}
              />
              <span className="truncate font-medium text-foreground">
                {meta.label}
              </span>
              <span className="tabular-nums">
                {formatPercentage(language.percentage, total)}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
