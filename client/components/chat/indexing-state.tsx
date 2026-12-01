"use client";

import { CheckIcon, CircleIcon, LoaderCircleIcon, TriangleAlertIcon } from "lucide-react";
import type { IndexStatusResponse } from "@/lib/api";
import { Button } from "@/components/ui/button";

export function IndexingState({ status, error, busy, onRetry }: {
  status?: IndexStatusResponse; error?: string | null; busy: boolean; onRetry: () => void;
}) {
  const failed = status?.indexStatus === "FAILED";
  const total = Math.max(0, status?.filesTotal ?? 0);
  const processed = Math.max(0, Math.min(total, status?.filesProcessed ?? 0));
  const inferredStage = status?.currentFile || (total && processed < total) ? "PROCESSING" : total ? "FINALIZING" : "DISCOVERING";
  const stage = status?.indexingStage === "FAILED" ? inferredStage : status?.indexingStage ?? inferredStage;
  // File processing can finish before vector writes do. Reserve 100% for READY.
  const percent = total ? Math.min(99, Math.floor(processed / total * 100)) : 0;
  const activeStep = stage === "FINALIZING" ? 2 : stage === "PROCESSING" ? 1 : 0;
  const steps = ["Discover repository files", "Read files and build embeddings", "Save the searchable index"];
  return (
    <section aria-labelledby="indexing-title" className="mx-auto my-auto w-full max-w-xl px-4 py-10 sm:px-8">
      <div className="mb-6 flex size-12 items-center justify-center rounded-xl border bg-muted/40">
        {error || failed ? <TriangleAlertIcon aria-hidden="true" className="size-6 text-destructive" />
          : <LoaderCircleIcon aria-hidden="true" className="size-6 animate-spin motion-reduce:animate-none" />}
      </div>
      <h2 id="indexing-title" className="text-2xl font-semibold tracking-tight">{error || failed ? "Indexing needs attention" : "Preparing your repository"}</h2>
      <p className="mt-2 text-sm/6 text-muted-foreground">We read your code and build a searchable index so answers can refer to your files. Large repositories may take a few minutes.</p>
      <div className="mt-8 flex items-center justify-between gap-4 text-sm" role="status" aria-live="polite" aria-atomic="true">
        <span>{total ? `${processed.toLocaleString()} of ${total.toLocaleString()} files processed` : "Discovering files…"}</span>
        <span className="font-mono tabular-nums">{percent}%</span>
      </div>
      <div role="progressbar" aria-label="Repository indexing progress" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={total ? percent : undefined} aria-valuetext={total ? `${percent}% complete` : "Discovering repository files"}
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${total ? percent : 0}%` }} />
      </div>
      <p className="mt-3 min-h-10 break-all font-mono text-xs/5 text-muted-foreground" aria-live="polite">
        {status?.currentFile ? `Processing: ${status.currentFile}` : stage === "FINALIZING" ? "Saving embeddings and finalizing the index…" : "Waiting for the next progress update…"}
      </p>
      <ol className="my-6 space-y-4" aria-label="Indexing stages">
        {steps.map((step, index) => (
          <li key={step} aria-current={index === activeStep ? "step" : undefined} className="flex items-center gap-3 text-sm">
            {index < activeStep ? <CheckIcon className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              : index === activeStep && !error && !failed ? <LoaderCircleIcon className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                : <CircleIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <span className={index > activeStep ? "text-muted-foreground" : undefined}>{step}</span>
            <span className="sr-only">{index < activeStep ? "Complete" : index === activeStep ? failed || error ? "Interrupted" : "In progress" : "Waiting"}</span>
          </li>
        ))}
      </ol>
      {error || failed ? <div className="space-y-3 rounded-lg border border-destructive/30 p-4">
        <p role="alert" className="text-sm/6 text-destructive">{error || "Repository indexing failed. Check your GitHub access and try again."}</p>
        <Button variant="outline" className="min-h-11" onClick={onRetry} disabled={busy}>{busy ? "Checking indexing…" : "Retry indexing"}</Button>
      </div> : null}
      <p id="indexing-disabled" className="mt-6 text-sm text-muted-foreground">Chat becomes available after indexing completes successfully.</p>
      <fieldset disabled aria-describedby="indexing-disabled" className="mt-3">
        <label htmlFor="locked-message" className="sr-only">Message repository</label>
        <textarea id="locked-message" className="w-full resize-none rounded-lg border bg-muted/30 p-3 text-sm disabled:cursor-not-allowed" placeholder="Waiting for indexing to complete…" rows={2} />
      </fieldset>
    </section>
  );
}
