"use client"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { useCurrentUser, useLogout } from "@/hooks/use-auth"
import { LogOutIcon, RefreshCwIcon } from "lucide-react"

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function NavUser() {
  const { data: user, isPending, isError, refetch } = useCurrentUser()
  const logout = useLogout()

  if (isPending) {
    return (
      <SidebarMenu aria-label="User profile">
        <SidebarMenuItem>
          <div
            role="status"
            className="flex h-12 items-center gap-2 rounded-md p-2"
          >
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="grid flex-1 gap-1.5 group-data-[collapsible=icon]:hidden">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-32" />
            </div>
            <span className="sr-only">Loading your profile…</span>
          </div>
        </SidebarMenuItem>
      </SidebarMenu>
    )
  }

  if (isError || !user) {
    return (
      <SidebarMenu aria-label="User profile">
        <SidebarMenuItem>
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-md p-2 text-xs text-muted-foreground"
          >
            <p className="group-data-[collapsible=icon]:hidden">
              We couldn&apos;t load your profile.
            </p>
            <SidebarMenuButton tooltip="Try again" onClick={() => refetch()}>
              <RefreshCwIcon />
              <span>Try again</span>
            </SidebarMenuButton>
          </div>
        </SidebarMenuItem>
      </SidebarMenu>
    )
  }

  return (
    <SidebarMenu aria-label="User profile">
      <SidebarMenuItem>
        <div className="flex h-12 items-center gap-2 rounded-md p-2 group-data-[collapsible=icon]:justify-center">
          <Avatar>
            <AvatarImage src={user.avatarUrl ?? undefined} alt={user.displayName} />
            <AvatarFallback>{getInitials(user.displayName)}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
            <h3 className="truncate font-medium">{user.displayName}</h3>
            <span className="truncate text-xs text-muted-foreground">
              {`@${user.githubUsername}`}
            </span>
          </div>
          <Badge
            variant="secondary"
            className="group-data-[collapsible=icon]:hidden"
          >
            Active
          </Badge>
        </div>
        <SidebarMenuButton
          tooltip="Log out"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          <LogOutIcon />
          <span>Log out</span>
        </SidebarMenuButton>
        {logout.isError && (
          <p
            role="alert"
            className="px-2 pt-1 text-xs text-destructive group-data-[collapsible=icon]:hidden"
          >
            We couldn&apos;t log you out. Please try again.
          </p>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
