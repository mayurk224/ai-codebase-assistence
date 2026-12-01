"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { type DashboardNavItem, isDashboardNavActive } from "@/lib/dashboard-nav"

export function NavMain({ items, label }: { items: DashboardNavItem[]; label: string }) {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <nav aria-label="Dashboard navigation">
        <SidebarMenu>
          {items.map(({ title, href, icon: Icon, exact }) => {
            const isActive = isDashboardNavActive(pathname, href, exact)

            return (
              <SidebarMenuItem key={href}>
                <SidebarMenuButton
                  tooltip={title}
                  isActive={isActive}
                  aria-label={title}
                  aria-current={isActive ? "page" : undefined}
                  render={<Link href={href} onNavigate={() => setOpenMobile(false)} />}
                >
                  <Icon aria-hidden="true" />
                  <span>{title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </nav>
    </SidebarGroup>
  )
}
