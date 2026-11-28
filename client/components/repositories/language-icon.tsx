"use client"

import * as React from "react"
import { cn } from "cn"

import { Skeleton } from "@/components/ui/skeleton"
import {
  getLanguageIconUrl,
  resolveLanguageMeta,
  type LanguageMeta,
} from "@/components/repositories/language-meta"

const SIZE_CLASSES = {
  sm: "size-8 rounded-md text-xs",
  default: "size-10 rounded-lg text-sm",
} as const

function LanguageIconFallback({ meta }: { meta: LanguageMeta }) {
  return (
    <span
      aria-hidden="true"
      className="font-heading font-semibold"
      style={{ color: meta.color }}
    >
      {meta.label.charAt(0).toUpperCase()}
    </span>
  )
}

/**
 * Loads the devicon for a language, showing a skeleton while it downloads and
 * falling back to the language initial when the icon is unavailable.
 */
function LanguageIconImage({ url, meta }: { url: string; meta: LanguageMeta }) {
  const [state, setState] = React.useState<"loading" | "loaded" | "error">(
    "loading"
  )

  if (state === "error") {
    return <LanguageIconFallback meta={meta} />
  }

  return (
    <>
      {state === "loading" && (
        <Skeleton className="absolute inset-0 rounded-none" />
      )}
      {/* Devicon ships SVGs which the Next.js image optimizer cannot process,
          so a plain <img> is used here. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onLoad={() => setState("loaded")}
        onError={() => setState("error")}
        className={cn(
          "absolute size-[60%] object-contain transition-opacity duration-200",
          state === "loaded" ? "opacity-100" : "opacity-0"
        )}
      />
    </>
  )
}

export interface LanguageIconProps {
  /** Primary language reported by GitHub for the repository. */
  language: string | null
  size?: keyof typeof SIZE_CLASSES
  className?: string
}

/**
 * Avatar-style badge showing the icon for a repository's primary language.
 */
export function LanguageIcon({
  language,
  size = "default",
  className,
}: LanguageIconProps) {
  const meta = resolveLanguageMeta(language)
  const iconUrl = getLanguageIconUrl(meta.slug)

  return (
    <div
      role="img"
      aria-label={`Primary language: ${meta.label}`}
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden border border-border/60 bg-muted/40",
        SIZE_CLASSES[size],
        className
      )}
    >
      {iconUrl ? (
        // Keying on the URL resets the load state when the language changes.
        <LanguageIconImage key={iconUrl} url={iconUrl} meta={meta} />
      ) : (
        <LanguageIconFallback meta={meta} />
      )}
    </div>
  )
}
