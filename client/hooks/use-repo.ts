"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type IndexStatusResponse, type Repository } from "@/lib/api";
import { queryKeys } from "@/hooks/query-keys";
import { toast } from "@/components/ui/toast";

const INDEXING_POLL_MS = 2000;

function hasIndexingRepos(repos: Repository[] | undefined) {
    return repos?.some((repo) => repo.indexStatus === "INDEXING") ?? false;
}

function updateRepoInListCache(
    queryClient: ReturnType<typeof useQueryClient>,
    repo: Repository) {

    queryClient.setQueryData<Repository[]>(queryKeys.repos.list(), (current) => {
        if (!current) return current;
        return current.map((item) => (item.id === repo.id ? repo : item));
    });
}

function applyIndexStatus(repo: Repository, status: IndexStatusResponse): Repository {
    return {
        ...repo,
        indexStatus: status.indexStatus,
        indexedAt: status.indexedAt,
        chunkCount: status.chunkCount,
        filesTotal: status.filesTotal,
        filesProcessed: status.filesProcessed,
        errorMessage: status.errorMessage,
    };
}

export function useRepos() {
    return useQuery({
        queryKey: queryKeys.repos.list(),
        queryFn: async () => {
            const repos = await api.listRepos(false);
            if (repos.length === 0) {
                return api.listRepos(true);
            }
            return repos;
        },
        staleTime: 30_000,
        refetchInterval: (query) =>
            hasIndexingRepos(query.state.data) ? INDEXING_POLL_MS : false,
    });
}

export function useRepository(repoId: string) {
    return useQuery({
        queryKey: queryKeys.repos.detail(repoId),
        queryFn: () => api.getRepo(repoId),
        enabled: Boolean(repoId),
        refetchInterval: (query) =>
            query.state.data?.indexStatus === "INDEXING" ? INDEXING_POLL_MS : false,
    });
}

export function useIndexStatus(repoId: string, enabled = false) {
    return useQuery({
        queryKey: queryKeys.repos.status(repoId),
        queryFn: () => api.indexStatus(repoId),
        enabled: Boolean(repoId) && enabled,
        refetchInterval: (query) =>
            query.state.data?.indexStatus === "INDEXING" ? 1500 : false,

    });
}

export function useStartIndexing() {
    const queryClient = useQueryClient();
    const controller = useRef<AbortController | null>(null);
    const monitoredRepo = useRef<string | null>(null);
    const previousIndexedAt = useRef<string | null | undefined>(undefined);
    const [progress, setProgress] = useState<IndexStatusResponse | null>(null);

    useEffect(() => () => controller.current?.abort(), []);

    const mutation = useMutation({
        mutationKey: ["repos", "index"],
        retry: false,
        networkMode: "always",
        mutationFn: async (repoId: string) => {
            controller.current?.abort();
            const request = new AbortController();
            controller.current = request;
            const { signal } = request;
            setProgress(null);

            const publish = (status: IndexStatusResponse) => {
                if (status.repositoryId !== repoId) {
                    throw new Error("The server returned an unexpected repository. Please refresh and try again.");
                }
                setProgress(status);
                queryClient.setQueryData(queryKeys.repos.status(repoId), status);
                const current =
                    queryClient.getQueryData<Repository>(queryKeys.repos.detail(repoId)) ??
                    queryClient.getQueryData<Repository[]>(queryKeys.repos.list())
                        ?.find((repo) => repo.id === repoId);

                if (current) {
                    const updated = applyIndexStatus(current, status);
                    queryClient.setQueryData(queryKeys.repos.detail(repoId), updated);
                    updateRepoInListCache(queryClient, updated);
                }
            };

            // A lost POST response may still have started a job. Check before
            // submitting again so Retry resumes monitoring that job safely.
            let status = await api.indexStatus(repoId, signal);
            if (status.indexStatus !== "INDEXING" &&
                !(status.indexStatus === "READY" && monitoredRepo.current === repoId &&
                    status.indexedAt !== previousIndexedAt.current)) {
                try {
                    monitoredRepo.current = repoId;
                    previousIndexedAt.current = status.indexedAt;
                    const repo = await api.startIndex(repoId, signal);
                    status = { ...repo, repositoryId: repo.id };
                } catch (error) {
                    // Another tab may have claimed the repository meanwhile.
                    if (!(error instanceof ApiError) || error.status !== 409) throw error;
                    status = await api.indexStatus(repoId, signal);
                    if (status.indexStatus !== "INDEXING") throw error;
                }
            }
            monitoredRepo.current = repoId;
            while (true) {
                signal.throwIfAborted();
                publish(status);
                if (status.indexStatus === "READY") return status;
                if (status.indexStatus === "FAILED") {
                    throw new Error("Repository indexing failed. Check your GitHub access and try again.");
                }
                if (status.indexStatus !== "INDEXING") {
                    throw new Error("Indexing did not start. Please try again.");
                }
                // Bound each HTTP request, not the whole job: large repositories
                // may legitimately take much longer than the request timeout.
                await new Promise<void>((resolve, reject) => {
                    const abort = () => { clearTimeout(timer); reject(signal.reason); };
                    const timer = setTimeout(() => {
                        signal.removeEventListener("abort", abort);
                        resolve();
                    }, INDEXING_POLL_MS);
                    signal.addEventListener("abort", abort, { once: true });
                    if (signal.aborted) abort();
                });
                status = await api.indexStatus(repoId, signal);
            }
        },
    });
    return { ...mutation, progress };
}

export function getIndexingError(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.status === 401) return "Your session expired. Sign in again to index this repository.";
        if (error.status === 403) return "Indexing was not authorized. Refresh the page and check your GitHub permissions.";
        if (error.status === 404) return "This repository is unavailable. Sync your repositories and check your GitHub access.";
        if (error.status === 400) return "The repository could not be indexed. Sync your repositories and try again.";
        if (error.status === 408) return "The request timed out. Retry to check whether indexing is still running.";
        return "The server could not complete the request. Please try again shortly.";
    }
    if (error instanceof TypeError) return "Connection interrupted. Retry to check indexing progress.";
    return error instanceof Error ? error.message : "Could not index this repository. Please try again.";
}

export function useRefreshRepos() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () =>
            toast.promise(api.listRepos(true), {
                loading: {
                    title: "Syncing repositories",
                    description: "Fetching the latest repos from GitHub ... ",
                    type: "loading",
                },
                success: (repos) => ({
                    title: "Sync successful",
                    description: `${repos.length} repositories loaded`,
                    type: "success",
                }),
                error: (error: Error) => ({
                    title: "Sync failed",
                    description: error instanceof Error ? error.message : "Could not sync repositories",
                    type: "error",
                }),
            }),
        onSuccess: (repos) => {
            queryClient.setQueryData(queryKeys.repos.list(), repos);
        },
    });
}

export function getRepoProgress(repo: Pick<Repository, "filesProcessed" | "filesTotal">) {
    if (!repo.filesTotal) return 0;
    return Math.min(100, Math.round((repo.filesProcessed / repo.filesTotal) * 100));
}
