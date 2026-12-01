import type { Citation, Repository } from "@/lib/api";

export function CitationChips({ citations, repository }: { citations: Citation[]; repository: Repository }) {
  if (!citations.length) return null;
  return <ul className="mt-3 flex flex-wrap gap-2" aria-label="Referenced files">
    {citations.map((citation, index) => {
      const path = citation.filePath.split("/").map(encodeURIComponent).join("/");
      const href = `https://github.com/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/blob/${encodeURIComponent(repository.defaultBranch)}/${path}${citation.startLine ? `#L${citation.startLine}${citation.endLine ? `-L${citation.endLine}` : ""}` : ""}`;
      return <li key={`${citation.filePath}-${index}`} className="min-w-0 max-w-full">
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 max-w-full items-center rounded-md border px-3 py-2 font-mono text-xs underline-offset-4 hover:bg-muted hover:underline focus-visible:outline-2 focus-visible:outline-ring">
          <span className="break-all">{citation.filePath}{citation.startLine ? `:${citation.startLine}` : ""}</span><span className="sr-only"> (opens in a new tab)</span>
        </a>
      </li>;
    })}
  </ul>;
}
