'use client'
import { useCurrentUser, useLogout } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'

const DashboardPage = () => {
  const { data: user } = useCurrentUser()
  const logout = useLogout()

  // The dashboard layout verifies the session before rendering this profile.
  if (!user) return null

  return (
    <main className="min-h-screen bg-muted/40 p-6">
      <section className="mx-auto w-full max-w-2xl rounded-xl border bg-card p-6 shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={`${user.displayName || user.githubUsername}'s GitHub avatar`}
                width={72}
                height={72}
                className="size-[72px] rounded-full object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex size-[72px] items-center justify-center rounded-full bg-muted text-2xl font-semibold"
              >
                {user.githubUsername.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-xl font-semibold">
                {user.displayName || user.githubUsername}
              </h1>
              <p className="text-sm text-muted-foreground">@{user.githubUsername}</p>
            </div>
          </div>
          <Button onClick={() => logout.mutate()} disabled={logout.isPending}>
            {logout.isPending ? 'Logging out...' : 'Log out'}
          </Button>
        </header>
        {logout.isError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            We couldn&apos;t log you out. Please try again.
          </p>
        )}
      </section>
    </main>
  )
}

export default DashboardPage
