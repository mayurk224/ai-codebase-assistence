import { SidebarTrigger } from "@/components/ui/sidebar"

export function DashboardPageHeader({ title }: { title: string }) {
  return (
    <header className="flex shrink-0 items-center gap-2 px-4 py-4 sm:px-6">
      <SidebarTrigger className="-ml-1" />
      <h1 className="text-base font-semibold tracking-tight">{title}</h1>
    </header>
  )
}
