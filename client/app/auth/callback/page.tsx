'use client'

import { Spinner } from '@/components/ui/spinner'
import { useCurrentUser } from '@/hooks/use-auth'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect } from 'react'
import { AUTH_RETURN_PATH, resolveNextPath } from '@/lib/auth'
import { Button } from '@/components/ui/button'

// Where the app surfaces failed sign-in attempts. Kept in sync with the
// backend OAuth2 failure handler (SecurityConfig#oauth2FailureHandler).
const OAUTH_ERROR_PATH = '/login?error=oauth_failed'

function CallbackLoading() {
  return (
    <div className="flex h-screen items-center justify-center">
      <Spinner className="size-8" />
      <span className="sr-only">Completing sign-in, please wait.</span>
    </div>
  )
}

function CallbackContent() {
  const router = useRouter()
  const params = useSearchParams()

  const requestedNext = params.get('next')
  const providerError = params.get('error')

  // The backend only redirects here after GitHub has established the session
  // cookie, so the hook verifies it via /api/auth/me and records the result.
  const { data: user, isPending, isError, refetch } = useCurrentUser()

  useEffect(() => {
    // The provider rejected the request (e.g. the user denied access), so there
    // is no session to verify.
    if (providerError) {
      router.replace(OAUTH_ERROR_PATH)
      return
    }

    if (isPending) return

    // A transient failure must not redirect using a stale cached profile.
    if (isError) return

    if (user) {
      let storedNext: string | null = null
      try {
        storedNext = sessionStorage.getItem(AUTH_RETURN_PATH)
        sessionStorage.removeItem(AUTH_RETURN_PATH)
      } catch {
        console.warn('[auth] Return path storage unavailable; using dashboard after sign-in')
      }
      router.replace(resolveNextPath(requestedNext ?? storedNext))
      return
    }

    router.replace(OAUTH_ERROR_PATH)
  }, [providerError, isPending, user, isError, requestedNext, router])

  if (isError && !providerError) {
    return (
      <div role="alert">
        <p>We couldn&apos;t verify your sign-in. Please try again.</p>
        <Button onClick={() => refetch()}>Try again</Button>
        <a href="/login">Back to sign in</a>
      </div>
    )
  }

  return <CallbackLoading />
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<CallbackLoading />}>
      <CallbackContent />
    </Suspense>
  )
}
