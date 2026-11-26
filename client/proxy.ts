import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { AUTH_COOKIE } from "./lib/auth";

export function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const isAuthed = request.cookies.get(AUTH_COOKIE)?.value == "1";

    // Allow OAuth return path through without the frontend cookie yet
    if (pathname.startsWith("/auth/callback")) {
        return NextResponse.next();
    }

    if (pathname.startsWith("/dashboard") || pathname.startsWith("/chat")) {
        if (!isAuthed) {
            const loginUrl = request.nextUrl.clone();
            loginUrl.pathname = "/login";
            loginUrl.search = "";
            loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
            return NextResponse.redirect(loginUrl);
        }
    }

    // A hint can outlive the backend session. Login must always be reachable
    // so /me can verify it instead of bouncing an expired session in a loop.
    return NextResponse.next();
}

export const config = {
    matcher: ["/auth/callback", "/login", "/dashboard/:path*", "/chat/:path*"]
}
