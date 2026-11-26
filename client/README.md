This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Authentication

GitHub OAuth creates Spring's HttpOnly `ACA_SESSION` cookie. The frontend
proxies `/oauth2/*`, `/login/oauth2/*`, and `/api/*` to the same backend
(`NEXT_PUBLIC_API_BASE_URL`, default `http://localhost:8080`) so login and
profile requests share the same browser origin and cookie. Register
`http://localhost:3000/login/oauth2/code/github` as the local GitHub callback.

After OAuth returns to `/auth/callback`, `/api/auth/me` verifies the session
and sets `acs_auth_cookie`, a routing hint shared with `proxy.ts`. This fixes
the previous mismatch where the proxy looked for `aca_auth` and rejected
successful logins. The hint is not a credential: the dashboard guard verifies
the session and Spring protects every private API. A 401 clears the hint and
cached user; a 403 displays an access error; transport errors allow retry.
Login stays reachable even when the hint outlives the real session.

All current GitHub accounts receive `ROLE_USER`; the dashboard has no
additional role restriction. GitHub access tokens stay encrypted in the
backend database and are never used as browser credentials. Logs record
failure status or type without cookies, tokens, or profile data.

Run the authentication regressions from `client`:

```bash
npx playwright install chromium
npm run test:auth
npx tsc --noEmit
```

Browser tests exercise the real Next.js routes with simulated OAuth and API
responses, including cookie persistence, redirects, expiry, forbidden access,
network errors, timeouts, and logout. They do not contact GitHub. From `server`,
run `./mvnw -Dtest=AuthFlowTests test` (or `mvnw.cmd` on Windows) for the real
Spring Security filter tests, which do not require PostgreSQL or provider
credentials. These verify persisted sessions, USER/ADMIN authorities,
credentialed CORS, public profile fields, OAuth handlers, and logout.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
