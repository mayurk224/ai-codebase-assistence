"use client"

import { DashboardPageHeader } from "@/components/dashboard-page-header"
import { ModeToggle } from "@/components/ui/ModeToggle"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useCurrentUser } from "@/hooks/use-auth"

export default function SettingsPage() {
  const { data: user } = useCurrentUser()

  return (
    <>
      <DashboardPageHeader title="Settings" />
      <div className="flex flex-1 flex-col gap-4 p-4 sm:px-6">
        <Card>
          <CardHeader><CardTitle>Account</CardTitle></CardHeader>
          <CardContent className="grid gap-1 break-words">
            <p>{user?.displayName}</p>
            <p className="text-muted-foreground">@{user?.githubUsername}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Appearance</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-between gap-4">
            <p>Choose a light, dark, or system theme.</p>
            <ModeToggle />
          </CardContent>
        </Card>
      </div>
    </>
  )
}
