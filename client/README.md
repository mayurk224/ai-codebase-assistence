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

## Repository indexing and chat

Repository card actions open `/chat/[repoId]` immediately. That page loads the
owned repository and polls `/api/repos/{id}/status` every two seconds while
indexing. Pending repositories start once; existing jobs resume. Retry checks
status before POSTing, including recovery from lost responses and 409 conflicts.
A failed status request locks chat until a successful reconnect. Requests time
out individually; large indexing jobs have no client-side job timeout.

The status endpoint includes `currentFile` and `indexingStage` (`DISCOVERING`,
`PROCESSING`, `FINALIZING`, `COMPLETE`, `FAILED`). File percentages reserve 100%
for a successful READY state, including empty repositories. The server publishes
filenames before file reads and remains INDEXING until final vector writes finish.
The additional nullable `repositories.current_file` and `indexing_stage` columns
are created by the existing Hibernate `ddl-auto=update` development setup; include
these additive columns in your database migration when deploying with schema
updates disabled.

Chat becomes interactive only after the authoritative status is READY. Sessions
and messages use repository/session-specific React Query keys. Conversations are
saved on the backend, the newest is restored on reload, and users can select older
conversations or start a new one. Chat POSTs use the session-bound CSRF token.
Replies stream as SSE, with Markdown, code, file citations, loading feedback and
recoverable errors. A 60-second stream inactivity timeout prevents a stuck composer.
No API keys or GitHub access tokens are stored in the browser.

Run the full browser and SSE regression suite from `client`:

```bash
npm run test:e2e
npm run test:auth
npx tsc --noEmit
npm run build
```

The browser suite runs real Next.js pages with mocked API responses (no provider
billing). It covers empty/small/10,000-file repositories, immediate redirects,
progress and finalization, CSRF, conflicts, lost responses, timeouts, reloads,
retries, history, AI failures, keyboard input, and 320–1440px layouts including dark
and reduced-motion modes. Automated axe checks cover WCAG A/AA requirements on
indexing, failure, and chat screens in light and dark modes. SSE tests split events and UTF-8 characters across byte
boundaries. These are deterministic API simulations, not live provider load tests.
Server integration tests cover persistence, session ownership, CSRF and indexing
stages without GitHub/OpenRouter credentials:

```bash
cd ../server
./mvnw -Dtest=IndexingServiceTests,RepoIndexingWebTests,ChatIntegrationTests test
```

## Chat UI components

The chat page uses the installed official shadcn `MessageScroller`, `Message`,
`Bubble`, `InputGroup`, `Attachment`, and `Sheet` components. Product components
live in `components/chat`; `chat-conversation.tsx` coordinates session selection,
query loading, the fixed desktop history sidebar, the mobile drawer, and sending.
The transcript follows streamed output while the reader is at the live edge,
preserves their position when they scroll away, and offers a keyboard-accessible
jump-to-latest action. Switching conversations resets the transcript position.

The session-list API returns nullable `lastMessagePreview` and `lastMessageAt`
fields. The server fetches the latest messages for owned sessions in one query,
sorts by activity, and keeps previews bounded to 160 characters. New replies also
update the client history cache immediately. No additional database columns are
needed for these history fields.

Attachment controls accept up to three UTF-8 text/code files, 64 KB per file and
20,000 characters total. Contents are read locally, previewed as removable file
cards, then included as fenced text in the persisted message. The UI does not
claim to upload binary files or images; those types are rejected with feedback.
Drafts and selected attachments survive send failures and clear after success.

`tests/chat-ui.spec.ts` runs in Chromium, Firefox, and WebKit. It covers history
previews/timestamps/selection, mobile focus trapping and Escape, formatted message
bubbles, file validation/removal/sending, streamed auto-scroll and reading position,
320/768/1440px layouts, and axe WCAG checks including the mobile drawer. The
existing authentication/indexing regressions run in Chromium.

```bash
npx playwright install chromium firefox webkit
npm run test:e2e
npx playwright test tests/chat-ui.spec.ts
```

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
