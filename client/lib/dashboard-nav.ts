import {
    FolderGit2,
    LayoutGrid,
    Settings,
    type LucideIcon
} from "lucide-react";


export type DashboardNavItem = {
    title: string;
    href: string;
    icon: LucideIcon;
    exact?: boolean;
}

export type DashboardNavGroup = {
    label: string;
    items: DashboardNavItem[];
}

export const dashboardNavGroups: DashboardNavGroup[] = [
    {
        label: "Workspace",
        items: [
            {
                title: "Overview",
                href: "/dashboard/overview",
                icon: LayoutGrid,
            },
            {
                title: "Repositories",
                href: "/dashboard/repositories",
                icon: FolderGit2,
            },
            {
                title: "Settings",
                href: "/dashboard/settings",
                icon: Settings,
            },
        ],
    },
]

export function isDashboardNavActive(
    pathname: string,
    href: string,
    exact = false
) {
    // The original dashboard URL remains the repository landing page.
    if (pathname === "/dashboard" && href === "/dashboard/repositories") return true;
    if (exact) {
        return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
}
export default dashboardNavGroups;
