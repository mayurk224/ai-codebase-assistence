/**
 * Presentation metadata for programming languages.
 *
 * GitHub's REST API only exposes a single primary language per repository, so
 * this map is keyed by that language name and provides the devicon slug used to
 * build the icon URL plus the brand color used by the distribution indicator.
 */

export interface LanguageMeta {
  /** Devicon icon slug, or null when the language has no icon in the set. */
  slug: string | null
  /** Brand color (hex) used for the percentage indicator. */
  color: string
  /** Human readable label shown in the UI. */
  label: string
}

const DEVICON_BASE_URL =
  "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons"

const DEFAULT_LANGUAGE_COLOR = "#8b949e"

const LANGUAGE_METADATA: Record<string, LanguageMeta> = {
  javascript: { slug: "javascript", color: "#f1e05a", label: "JavaScript" },
  typescript: { slug: "typescript", color: "#3178c6", label: "TypeScript" },
  python: { slug: "python", color: "#3572a5", label: "Python" },
  java: { slug: "java", color: "#b07219", label: "Java" },
  go: { slug: "go", color: "#00add8", label: "Go" },
  rust: { slug: "rust", color: "#dea584", label: "Rust" },
  c: { slug: "c", color: "#555555", label: "C" },
  "c++": { slug: "cplusplus", color: "#f34b7d", label: "C++" },
  cpp: { slug: "cplusplus", color: "#f34b7d", label: "C++" },
  "c#": { slug: "csharp", color: "#178600", label: "C#" },
  csharp: { slug: "csharp", color: "#178600", label: "C#" },
  ruby: { slug: "ruby", color: "#701516", label: "Ruby" },
  php: { slug: "php", color: "#4f5d95", label: "PHP" },
  swift: { slug: "swift", color: "#f05138", label: "Swift" },
  kotlin: { slug: "kotlin", color: "#a97bff", label: "Kotlin" },
  dart: { slug: "dart", color: "#00b4ab", label: "Dart" },
  scala: { slug: "scala", color: "#c22d40", label: "Scala" },
  r: { slug: "r", color: "#198ce7", label: "R" },
  shell: { slug: "bash", color: "#89e051", label: "Shell" },
  bash: { slug: "bash", color: "#89e051", label: "Bash" },
  powershell: { slug: "powershell", color: "#012456", label: "PowerShell" },
  html: { slug: "html5", color: "#e34c26", label: "HTML" },
  css: { slug: "css3", color: "#563d7c", label: "CSS" },
  scss: { slug: "sass", color: "#c6538c", label: "SCSS" },
  sass: { slug: "sass", color: "#c6538c", label: "Sass" },
  less: { slug: "less", color: "#1d365d", label: "Less" },
  vue: { slug: "vuejs", color: "#41b883", label: "Vue" },
  svelte: { slug: "svelte", color: "#ff3e00", label: "Svelte" },
  astro: { slug: "astro", color: "#ff5a03", label: "Astro" },
  elixir: { slug: "elixir", color: "#6e4a7e", label: "Elixir" },
  erlang: { slug: "erlang", color: "#b83998", label: "Erlang" },
  haskell: { slug: "haskell", color: "#5e5086", label: "Haskell" },
  lua: { slug: "lua", color: "#000080", label: "Lua" },
  perl: { slug: "perl", color: "#0298c3", label: "Perl" },
  clojure: { slug: "clojure", color: "#db5855", label: "Clojure" },
  julia: { slug: "julia", color: "#a270ba", label: "Julia" },
  groovy: { slug: "groovy", color: "#4298b8", label: "Groovy" },
  nim: { slug: "nim", color: "#ffc200", label: "Nim" },
  zig: { slug: "zig", color: "#ec915c", label: "Zig" },
  crystal: { slug: "crystal", color: "#000100", label: "Crystal" },
  "f#": { slug: "fsharp", color: "#b845fc", label: "F#" },
  fsharp: { slug: "fsharp", color: "#b845fc", label: "F#" },
  ocaml: { slug: "ocaml", color: "#3be133", label: "OCaml" },
  "objective-c": { slug: "objectivec", color: "#438eff", label: "Objective-C" },
  dockerfile: { slug: "docker", color: "#384d54", label: "Dockerfile" },
  "jupyter notebook": { slug: "jupyter", color: "#da5b0b", label: "Jupyter Notebook" },
  coffeescript: { slug: "coffeescript", color: "#244776", label: "CoffeeScript" },
  solidity: { slug: "solidity", color: "#aa6746", label: "Solidity" },
  graphql: { slug: "graphql", color: "#e10098", label: "GraphQL" },
  matlab: { slug: "matlab", color: "#e16737", label: "MATLAB" },
  "vim script": { slug: "vim", color: "#199f4b", label: "Vim Script" },
  vim: { slug: "vim", color: "#199f4b", label: "Vim" },
  tex: { slug: "latex", color: "#3d6117", label: "TeX" },
  markdown: { slug: "markdown", color: "#083fa1", label: "Markdown" },
}

/**
 * Resolves the presentation metadata for a language, falling back to a neutral
 * entry (no icon, default color) for unknown or missing languages.
 */
export function resolveLanguageMeta(
  language: string | null | undefined
): LanguageMeta {
  const label = language?.trim() || "Unknown"
  const meta = language
    ? LANGUAGE_METADATA[language.trim().toLowerCase()]
    : undefined

  return meta ?? { slug: null, color: DEFAULT_LANGUAGE_COLOR, label }
}

/** Builds the devicon CDN URL for a slug, or null when no icon is available. */
export function getLanguageIconUrl(slug: string | null): string | null {
  return slug ? `${DEVICON_BASE_URL}/${slug}/${slug}-original.svg` : null
}
