'use client'

import { api, ApiError } from "@/lib/api";
import { AUTH_COOKIE } from "@/lib/auth";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "./query-keys";
import { useRouter } from "next/navigation";

export { AUTH_COOKIE } from "@/lib/auth";

export function setAuthCookie(authed: boolean) {
    if (typeof document === "undefined") return;
    if (authed) {
        document.cookie = `${AUTH_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;
    } else {
        document.cookie = `${AUTH_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    }
}

export function useCurrentUser() {
    return useQuery({
        queryKey: queryKeys.auth.me(),
        // Only a 401 proves the session is missing. Transport failures remain
        // recoverable and must not be treated as a logout.
        retry: false,
        queryFn: async ({ signal }) => {
            try {
                const user = await api.me(signal)
                setAuthCookie(true)
                return user
            } catch (error) {
                if (error instanceof ApiError && error.status === 401) {
                    setAuthCookie(false)
                    return null
                }
                throw error
            }
        }
    })
}

export function useLogout() {
    const queryClient = useQueryClient()
    const router = useRouter()

    return useMutation({
        mutationFn: async () => {
            await api.logout()
        },
        onSuccess: async () => {
            // Stop an in-flight /me request before clearing its cached user. Otherwise
            // it can finish after logout and make the login page treat stale data as
            // an authenticated session.
            await queryClient.cancelQueries({ queryKey: queryKeys.auth.all })
            setAuthCookie(false)
            queryClient.setQueryData(queryKeys.auth.me(), null)
            router.replace('/login')
        }
    })
}
