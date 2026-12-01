export type IndexStatus = "PENDING" | "INDEXING" | "READY" | "FAILED";

export type User = {
    id: string;
    githubId: number;
    githubUsername: string;
    displayName: string;
    avatarUrl: string | null;
}

export type Repository = {
    id: string;
    githubRepoId: number;
    owner: string;
    name: string;
    fullName: string;
    isPrivate: boolean;
    defaultBranch: string;
    language: string | null;
    htmlUrl: string | null;
    description: string | null;
    indexStatus: IndexStatus;
    indexedAt: string | null;
    chunkCount: number;
    filesTotal: number;
    filesProcessed: number;
    errorMessage: string | null;
}

export type IndexStatusResponse = {
    repositoryId: string;
    indexStatus: IndexStatus;
    filesTotal: number;
    filesProcessed: number;
    chunkCount: number;
    indexedAt: string | null;
    errorMessage: string | null;
    currentFile?: string | null;
    indexingStage?: "DISCOVERING" | "PROCESSING" | "FINALIZING" | "COMPLETE" | "FAILED" | null;
}

export type ChatSession = {
    id: string;
    repositoryId: string;
    title: string;
    createdAt: string;
    lastMessagePreview?: string | null;
    lastMessageAt?: string | null;
}

export type Citation = {
    filePath: string;
    startLine: number | null;
    endLine: number | null;
    language: string | null;
}

export type ChatMessage = {
    id: string;
    role: "USER" | "ASSISTANT";
    content: string;
    citations: Citation[];
    createdAt: string;
};

export class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export function getApiBaseUrl() {
    // API and OAuth requests must share the browser origin and session cookie.
    return ""
}

export function getGitHubLoginUrl() {
    // Relative so the browser stays on the frontend origin (localhost:3000).
    // The registration id must match `spring.security.oauth2.client.registration.github`
    // in the backend, i.e. "github" (not "login").
    return "/oauth2/authorization/github"
}

async function parseError(res: Response): Promise<string> {
    try {
        const data = await res.json();
        return data.detail ?? data.message ?? data.error ?? res.statusText;
    } catch {
        return res.statusText || "Request failed";
    }
}

// Without a timeout a hung request leaves the UI stuck in a loading state
// forever, because the promise never settles.
const REQUEST_TIMEOUT_MS = 10_000;

export async function apiFetch<T>(
    path: string,
    init?: RequestInit
): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort(init?.signal?.reason);
    if (init?.signal?.aborted) abort();
    init?.signal?.addEventListener("abort", abort, { once: true });
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(`${getApiBaseUrl()}${path}`, {
            ...init,
            signal: controller.signal,
            credentials: "include",
            cache: "no-store",
            headers: {
                "Content-Type": "application/json",
                ...(init?.headers ?? {}),
            }
        });

        if (!res.ok) {
            throw new ApiError(res.status, await parseError(res));
        }

        if (res.status === 204) {
            return undefined as T;
        }

        return await res.json() as T;
    } catch (error) {
        // The timeout aborts the request; surface it as a normal ApiError so
        // callers can fail fast instead of spinning forever.
        if (controller.signal.aborted && !init?.signal?.aborted && !(error instanceof ApiError)) {
            error = new ApiError(408, "The request timed out. Please try again.");
        }
        if (!init?.signal?.aborted) {
            // Never log cookies, tokens, profile data, or raw server responses.
            console.warn("[auth-api] Request failed", {
                path: path.split("?")[0],
                status: error instanceof ApiError ? error.status : "network_error",
            });
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
        init?.signal?.removeEventListener("abort", abort);
    }
}

export const api = {
    me: (signal?: AbortSignal) => apiFetch<User>("/api/auth/me", { signal }),
    logout: () => apiFetch<void>("/api/auth/logout", {
        method: "POST",
    }),
    listRepos: (refresh = true) => apiFetch<Repository[]>("/api/repos?refresh=" + refresh, {
        method: "GET",
    }),
    getRepo: (id: string, signal?: AbortSignal) => apiFetch<Repository>(`/api/repos/${encodeURIComponent(id)}`, {
        method: "GET",
        signal,
    }),
    startIndex: async (id: string, signal?: AbortSignal) => {
        // Resolve owner, branch and file selection on the server from the owned ID.
        // The token is session-bound and never persisted in browser storage.
        const csrf = await apiFetch<{ token: string; headerName: string }>("/api/auth/csrf", { signal });
        return apiFetch<Repository>(`/api/repos/${encodeURIComponent(id)}/index`, {
            method: "POST",
            headers: { [csrf.headerName]: csrf.token },
            signal,
        });
    },
    indexStatus: (id: string, signal?: AbortSignal) => apiFetch<IndexStatusResponse>(`/api/repos/${encodeURIComponent(id)}/status`, {
        method: "GET",
        signal,
    }),
    createSession: async (repositoryId: string, title?: string, signal?: AbortSignal) => {
        const headers = await csrfHeaders(signal);
        return apiFetch<ChatSession>("/api/chat/sessions", {
            method: "POST",
            body: JSON.stringify({ repositoryId, title }),
            headers,
            signal,
        });
    },
    listSessions: (repositoryId: string, signal?: AbortSignal) =>
        apiFetch<ChatSession[]>(
            `/api/chat/sessions?repositoryId=${encodeURIComponent(repositoryId)}`, { signal }
        ),
    getMessages: (sessionId: string, signal?: AbortSignal) =>
        apiFetch<ChatMessage[]>(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, { signal }),
}

export async function csrfHeaders(signal?: AbortSignal): Promise<Record<string, string>> {
    const csrf = await apiFetch<{ token: string; headerName: string }>("/api/auth/csrf", { signal });
    return { [csrf.headerName]: csrf.token };
}
