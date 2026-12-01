"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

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
        queryFn: async ({ signal }) => {
            const repository = await api.getRepo(repoId, signal);
            if (repository.id !== repoId) throw new Error("Unexpected repository. Refresh and try again.");
            return repository;
        },
        enabled: Boolean(repoId),
        retry: false,
        networkMode: "always",
    });
}

export function useIndexStatus(repoId: string, enabled = false) {
    const queryClient = useQueryClient();
    return useQuery({
        queryKey: queryKeys.repos.status(repoId),
        queryFn: async ({ signal }) => {
            const status = await api.indexStatus(repoId, signal);
            if (status.repositoryId !== repoId) throw new Error("Unexpected repository status. Refresh and try again.");
            const current = queryClient.getQueryData<Repository>(queryKeys.repos.detail(repoId));
            if (current) {
                const updated = applyIndexStatus(current, status);
                queryClient.setQueryData(queryKeys.repos.detail(repoId), updated);
                updateRepoInListCache(queryClient, updated);
            }
            return status;
        },
        enabled: Boolean(repoId) && enabled,
        retry: false,
        networkMode: "always",
        // Stop on transport failure and offer an explicit reconnect. Never unlock
        // chat from stale READY data after a failed status check.
        refetchInterval: (query) => !query.state.error &&
            ["PENDING", "INDEXING"].includes(query.state.data?.indexStatus ?? "")
            ? INDEXING_POLL_MS : false,
    });
}

export function useStartIndexing() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationKey: ["repos", "index"],
        retry: false,
        networkMode: "always",
        mutationFn: async (repoId: string) => {
            // Check again before POST: a lost response or another tab may have
            // already started or completed the job.
            let status = await api.indexStatus(repoId);
            if (status.repositoryId !== repoId) throw new Error("Unexpected repository status. Refresh and try again.");
            if (!["READY", "INDEXING"].includes(status.indexStatus)) {
                try {
                    const repo = await api.startIndex(repoId);
                    status = { ...repo, repositoryId: repo.id };
                } catch (error) {
                    if (!(error instanceof ApiError) || error.status !== 409) throw error;
                    status = await api.indexStatus(repoId);
                    if (!["READY", "INDEXING"].includes(status.indexStatus)) throw error;
                }
            }
            if (status.repositoryId !== repoId) throw new Error("Unexpected repository status. Refresh and try again.");
            if (status.indexStatus === "PENDING") throw new Error("Indexing did not start. Please try again.");
            queryClient.setQueryData(queryKeys.repos.status(repoId), status);
            const current = queryClient.getQueryData<Repository>(queryKeys.repos.detail(repoId));
            if (current) {
                const updated = applyIndexStatus(current, status);
                queryClient.setQueryData(queryKeys.repos.detail(repoId), updated);
                updateRepoInListCache(queryClient, updated);
            }
            return status;
        },
    });
}

export function useRepositoryIndexing(repoId: string) {
    const repository = useRepository(repoId);
    const indexing = useStartIndexing();
    const status = useIndexStatus(repoId, Boolean(repository.data) && !indexing.isPending && !indexing.isError);
    const attempted = useRef(false);
    const { mutate } = indexing;
    useEffect(() => {
        if (status.data?.indexStatus === "PENDING" && !status.isFetching && !status.isError && !attempted.current) {
            attempted.current = true;
            mutate(repoId);
        }
    }, [repoId, status.data?.indexStatus, status.isFetching, status.isError, mutate]);
    return { repository, indexing, status };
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
