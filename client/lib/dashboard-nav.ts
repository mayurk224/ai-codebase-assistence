import { ReactNode } from "react";
import {
    Folder,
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
                title: "Repository",
                href: "/dashboard/repository",
                icon: Folder,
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
    if (exact) {
        return pathname === href;
    }
    return pathname === href || pathname.startsWith(`${href}/`);
}
export default dashboardNavGroups;