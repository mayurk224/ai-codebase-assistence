'use client'

import { useCurrentUser } from '@/hooks/use-auth'
import { ApiError } from '@/lib/api'
import { usePathname, useRouter } from 'next/navigation'
import { ReactNode, useEffect } from 'react'
import { Button } from '@/components/ui/button'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { data: user, isPending, isError, error, refetch } = useCurrentUser()
  const router = useRouter()
  const pathname = usePathname()
  const signedOut = !isPending && !isError && !user

  useEffect(() => {
    if (signedOut) {
      const next = pathname + window.location.search
      router.replace(`/login?next=${encodeURIComponent(next)}`)
    }
  }, [signedOut, pathname, router])

  if (isPending) return <p role="status">Checking your session...</p>
  if (isError) {
    if (error instanceof ApiError && error.status === 403) {
      return <p role="alert">You do not have permission to view this page.</p>
    }
    return (
      <div role="alert">
        <p>We couldn&apos;t verify your session. Please try again.</p>
        <Button onClick={() => refetch()}>Try again</Button>
      </div>
    )
  }
  if (!user) return <p role="status">Redirecting to sign in...</p>
  return <>{children}</>
}

export default RequireAuth
