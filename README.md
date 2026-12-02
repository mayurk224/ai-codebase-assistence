# AI Codebase Assistance

For the complete production container workflow, see
[Docker deployment and operations](docs/DOCKER_DEPLOYMENT.md). The root
`docker-compose.yml` runs the production stack; local database-only development
uses `docker compose -f docker-compose.dev.yml up -d postgres`.

An AI-powered assistant that indexes your GitHub repositories and lets you chat with
their source code. Sign in with GitHub, pick a repository, and ask questions in
natural language — answers are grounded in your actual code through retrieval-augmented
generation (RAG) and come back with file citations.

The project is a monorepo with two independently deployable applications:

- **`server/`** — Spring Boot / Java backend that talks to GitHub and OpenRouter and
  stores vectors in PostgreSQL (pgvector).
- **`client/`** — Next.js web app for sign-in, repository management, and streaming chat.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
  - [1. Clone the repository](#1-clone-the-repository)
  - [2. Start PostgreSQL with pgvector](#2-start-postgresql-with-pgvector)
  - [3. Create a GitHub OAuth App](#3-create-a-github-oauth-app)
  - [4. Configure the backend](#4-configure-the-backend)
  - [5. Run the backend](#5-run-the-backend)
  - [6. Run the frontend](#6-run-the-frontend)
- [Usage](#usage)
- [Configuration Reference](#configuration-reference)
- [API Reference](#api-reference)
- [Testing](#testing)
- [Contributing](#contributing)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Overview

Reading an unfamiliar codebase is slow. AI Codebase Assistance removes that friction by
turning a repository into a searchable, conversational knowledge base:

1. You connect your GitHub account (OAuth).
2. The backend indexes a repository you own — it walks the Git tree, filters to
   indexable source files, splits them into overlapping chunks, generates embeddings,
   and stores them in a vector database.
3. When you ask a question, the most relevant chunks are retrieved and passed to an
   LLM, which answers strictly from that context and cites the files it used.

Everything runs against the **OpenRouter** inference gateway, so you can choose the chat
and embedding models that fit your budget. No OpenAI account is required — the
OpenAI-compatible SDK in Spring AI is used only as the wire-format transport.

---

## Key Features

- **GitHub OAuth sign-in** with session cookies (`ACA_SESSION`); GitHub access tokens are
  encrypted at rest and never exposed to the browser.
- **Repository sync & management** — lists your GitHub repositories with visibility,
  language, and indexing-status filters, plus search and a manual sync.
- **Asynchronous indexing** of large repositories on a dedicated thread pool, with
  live progress (`currentFile`, `indexingStage`) polled from the status endpoint.
- **Smart file selection** — skips `node_modules`, build output, lockfiles, binaries,
  and oversized files; indexes common source, config, and markup extensions.
- **RAG-powered chat** — top-K similarity retrieval over your code, streamed token by
  token over Server-Sent Events (SSE), with file/line citations.
- **Conversation history** — persisted sessions per repository with message previews
  and a restorable transcript.
- **Text/code attachments** in the composer (up to 3 files, 64 KB each, 20,000 chars
  total) folded into the prompt.
- **Hardened APIs** — CSRF protection on mutations, safe `ProblemDetail` errors,
  bounded retries, per-process rate limiting, and redacted logs (no prompts, code,
  tokens, or credentials).
- **Accessible UI** — WCAG A/AA checks via axe, dark mode, reduced-motion support, and
  responsive layouts from 320 px to 1440 px.

---

## Architecture

```text
Browser  (localhost:3000)
   │  Next.js App Router UI · React Query cache · SSE chat client
   │  rewrites /api, /oauth2, and /login/oauth2 to the backend
   ▼
Spring Boot API  (localhost:8080)
   │  Controllers → Services → JPA (Hibernate)
   │  Security: OAuth2 session cookie + CSRF on mutations
   ├──────────────► PostgreSQL 16 + pgvector   (localhost:5433)
   ├──────────────► OpenRouter API             (chat + embeddings)
   └──────────────► GitHub REST API            (tree + file contents)
```

**Indexing pipeline:** `GET /api/repos/{id}/index` → fetch repository tree
(`GithubApiClient`) → filter files (`CodeFileFilter`) → fetch file content → chunk
(`CodeChunker`, token-based splitter) → embed via OpenRouter → upsert into pgvector.

**Chat pipeline:** user message → similarity search over the repo's chunks
(`CodeContextRetriever`, top 8) → build system/user prompt (`ChatPromptBuilder`) →
stream the completion over SSE (`ChatStreamHandler`) → persist the reply and citations.

**Authentication:** GitHub OAuth2 → Spring Security session (`ACA_SESSION`, HttpOnly,
SameSite=Lax) → all `/api/**` routes require authentication. Mutating endpoints
(`POST /api/repos/{id}/index`, `POST /api/chat/**`) require a session-bound CSRF token.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend language | Java 25 |
| Backend framework | Spring Boot 4.1 (`spring-boot-starter-webmvc`, `-data-jpa`, `-security`, `-security-oauth2-client`) |
| AI integration | Spring AI 2.0 (`spring-ai-starter-model-openai`, `spring-ai-starter-vector-store-pgvector`) via OpenRouter |
| Database | PostgreSQL 16 + [pgvector](https://github.com/pgvector/pgvector) (HNSW index, cosine distance) |
| Frontend framework | Next.js 16 (App Router) + React 19 |
| Frontend data layer | TanStack React Query v5 |
| Styling / UI | Tailwind CSS v4, shadcn/ui components, lucide-react |
| Frontend testing | Playwright (Chromium, Firefox, WebKit) + axe-core |
| Backend build | Maven Wrapper (`mvnw`) |

---

## Project Structure

```text
ai-codebase-assistence/
├── client/                       # Next.js frontend
│   ├── app/                      # App Router pages (login, dashboard, chat)
│   ├── components/               # UI + product components (chat, repositories, ui)
│   ├── hooks/                    # React Query hooks (auth, repos, chat)
│   ├── lib/                      # API client, auth helpers, SSE, utilities
│   ├── tests/                    # Playwright end-to-end specs
│   ├── next.config.ts            # /api, /oauth2, /login/oauth2 → backend rewrites
│   ├── proxy.ts                  # Route protection middleware
│   └── package.json
├── server/                       # Spring Boot backend
│   ├── src/main/java/.../
│   │   ├── config/               # Security, CORS, AI/OpenRouter, async executor
│   │   ├── controllers/          # Auth, Repo, Chat REST controllers
│   │   ├── services/             # RepoService, ChatService, UserService
│   │   │   ├── ai/               # Retrieval, prompting, streaming, rate limiting
│   │   │   ├── github/           # GitHub API client + rate limiter
│   │   │   └── indexing/         # Indexing, chunking, file filtering
│   │   ├── entity/ repository/   # JPA entities and repositories
│   │   └── security/ exceptions/ # OAuth principal, error handling
│   ├── src/main/resources/application.properties
│   ├── src/test/java/            # Unit + integration tests
│   └── pom.xml
├── docker/
│   └── postgres/init-extensions.sql   # Enables vector / hstore / uuid-ossp
├── docker-compose.yml            # Production client, API, database, TLS, monitoring
├── docker-compose.dev.yml        # Local PostgreSQL + pgvector
└── README.md
```

---

## Prerequisites

Before you begin, make sure you have:

- **JDK 25** (`java -version`). The Maven Wrapper downloads Maven automatically — no
  global Maven installation is needed.
- **Node.js 20+** and npm.
- **Docker** (recommended) or an existing **PostgreSQL 16** instance with the
  `pgvector` extension available.
- A **GitHub account** able to create an OAuth App.
- An **OpenRouter API key** — see [OpenRouter keys](https://openrouter.ai/settings/keys).

> Note: the default **chat** model is free, but the default **embedding** model requires
> OpenRouter credits. Free chat access alone does not make repository indexing free.

---

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/mayurk224/ai-codebase-assistence.git
cd ai-codebase-assistence
```

### 2. Start PostgreSQL with pgvector

```bash
docker compose -f docker-compose.dev.yml up -d postgres
```

This starts `pgvector/pgvector:pg16` on host port **5433** (database `aca`, user/password
`postgres`/`postgres`) and runs `docker/postgres/init-extensions.sql` to enable the
`vector`, `hstore`, and `uuid-ossp` extensions.

To stop it later:

```bash
docker compose -f docker-compose.dev.yml down          # keep data
docker compose -f docker-compose.dev.yml down -v       # also delete the volume
```

### 3. Create a GitHub OAuth App

In GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**, set:

- **Homepage URL:** `http://localhost:3000`
- **Authorization callback URL:** `http://localhost:3000/login/oauth2/code/github`

Copy the generated **Client ID** and **Client Secret** for the next step. The backend
requests the `read:user` and `repo` scopes.

### 4. Configure the backend

Copy the example environment file and fill in your values:

```bash
# macOS / Linux
cp server/.env.example server/.env

# Windows (PowerShell)
Copy-Item server\.env.example server\.env
```

At minimum, set `OPENROUTER_API_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
`TOKEN_ENCRYPTOR_PASSWORD`, and `TOKEN_ENCRYPTOR_SALT`. See the
[Configuration Reference](#configuration-reference) for every option.

> The file uses Java properties syntax (`NAME=value`) — no `export` statements or quotes.
> `.env` is git-ignored. Run the backend from the `server/` directory so the optional
> `.env` import resolves.

### 5. Run the backend

```bash
cd server

# macOS / Linux
./mvnw spring-boot:run

# Windows
.\mvnw.cmd spring-boot:run
```

The API starts on `http://localhost:8080`. On first start, Hibernate creates the schema
(`spring.jpa.hibernate.ddl-auto=update`) and Spring AI initializes the pgvector table.

### 6. Run the frontend

```bash
cd client
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The frontend proxies `/api`,
`/oauth2`, and `/login/oauth2` to the backend so everything shares one browser origin
and the session cookie works without CORS friction.

---

## Usage

1. **Sign in** — from `/login`, click **Login with GitHub** and authorize the app.
2. **Pick a repository** — the dashboard lists your synced repositories. Use the search,
   visibility, and status filters to narrow them down.
3. **Index a repository** — open a repository card and start indexing (or open its chat
   page; pending repositories start automatically). Progress and the current file update
   in real time. Schema changes are applied through incremental DDL, so no manual
   migration is needed in local development.
4. **Chat** — once the status is `READY`, ask questions such as:
   - *"How does authentication work in this project?"*
   - *"Where is the rate limiter configured and what are its limits?"*
   - *"Summarize the indexing pipeline."*

   Replies stream token by token with Markdown and code formatting, and cite the files
   they were derived from. The answer is grounded **only** in the retrieved context; if
   the code does not contain enough information, the assistant says it is unsure.

### Example: run both services locally

```bash
docker compose -f docker-compose.dev.yml up -d postgres           # 1. database
cd server && ./mvnw spring-boot:run      # 2. API on :8080
cd client && npm run dev                 # 3. UI on :3000
```

---

## Configuration Reference

All backend settings are read from environment variables (with the defaults shown),
which populate `server/src/main/resources/application.properties`.

### AI / OpenRouter

| Variable | Default | Description |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | *(required)* | Backend-only OpenRouter credential. Never expose it to the frontend. Startup fails if it is blank. |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | API root, including `/api/v1`. Do not append endpoint paths. |
| `OPENROUTER_CHAT_MODEL` | `openrouter/free` | Chat model ID. Pick a specific slug for predictable behavior. |
| `OPENROUTER_EMBEDDING_MODEL` | `openai/text-embedding-3-small` | Embedding model ID, including its provider prefix. |
| `OPENROUTER_EMBEDDING_DIMENSIONS` | `1536` | Embedding dimension, matched by the pgvector column. |
| `OPENROUTER_SITE_URL` | `http://localhost:3000` | Attribution sent as `HTTP-Referer`. |
| `OPENROUTER_APP_NAME` | `AI Codebase Assistance` | Attribution sent as `X-Title`. |
| `OPENROUTER_TIMEOUT` | `60s` | Request timeout (Spring duration syntax). |
| `OPENROUTER_MAX_RETRIES` | `2` | Max SDK retry attempts for retryable failures. `0` disables retries. |
| `OPENROUTER_REQUESTS_PER_MINUTE` | `20` | Rolling per-process request budget shared by chat, streaming, and embeddings. |

### Database

| Variable | Default | Description |
| --- | --- | --- |
| `DB_URL` | `jdbc:postgresql://localhost:5433/aca` | JDBC URL. |
| `DB_USERNAME` | `postgres` | Database user. |
| `DB_PASSWORD` | `postgres` | Database password. |

### Authentication, security & CORS

| Variable | Default | Description |
| --- | --- | --- |
| `GITHUB_CLIENT_ID` | *(required)* | GitHub OAuth App client ID. |
| `GITHUB_CLIENT_SECRET` | *(required)* | GitHub OAuth App client secret. |
| `GITHUB_REDIRECT_URI` | `http://localhost:3000/login/oauth2/code/github` | Must exactly match the registered callback. |
| `TOKEN_ENCRYPTOR_PASSWORD` | *(required)* | Strong secret for encrypting stored GitHub tokens. |
| `TOKEN_ENCRYPTOR_SALT` | *(required)* | Hexadecimal salt of at least 8 bytes (16 hex chars). |
| `FRONTEND_URL` | `http://localhost:3000` | Post-login redirect origin. |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated list of allowed origins. |

### Frontend

| Variable | Default | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8080` | Backend origin used by the Next.js rewrites in `next.config.ts`. |
| `API_UPSTREAM_URL` | *(uses legacy variable above)* | Server-only build-time rewrite upstream; Docker defaults to `http://server:8080`. |

### Indexing tunables

Set directly in `server/src/main/resources/application.properties` (not environment
variables):

| Property | Default | Description |
| --- | --- | --- |
| `app.indexing.max-file-bytes` | `102400` | Largest file (bytes) eligible for indexing. |
| `app.indexing.chunk-size` | `800` | Target chunk size; converted to a token budget internally. |
| `app.indexing.chunk-overlap` | `100` | Overlap between adjacent chunks. |
| `app.github.api-delay-ms` | `50` | Pause between outbound GitHub calls. |

> **Changing models:** switching the embedding model requires re-indexing every
> repository. Changing the embedding **dimensions** additionally requires migrating or
> recreating the pgvector table and index before re-indexing.

---

## API Reference

All endpoints are served by the backend under `/api`. Except where noted, they require
an authenticated session. Mutating endpoints marked **CSRF** require the token returned
by `GET /api/auth/csrf`, sent in the header name that endpoint returns.

### Authentication

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/auth/me` | Returns the current user profile. |
| `GET` | `/api/auth/login-url` | Returns the GitHub authorization URL. |
| `GET` | `/api/auth/csrf` | Returns the CSRF token and header name (**CSRF**). |
| `POST` | `/api/auth/logout` | Invalidates the session and clears the cookie. |
| `GET` | `/oauth2/authorization/github` | Starts the GitHub OAuth flow (public). |
| `GET` | `/login/oauth2/code/github` | OAuth callback (public). |

### Repositories

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/repos?refresh={bool}` | Lists stored repositories; `refresh=true` re-syncs from GitHub first. |
| `GET` | `/api/repos/{id}` | Returns one owned repository. |
| `GET` | `/api/repos/{id}/status` | Returns indexing status, progress, `currentFile`, and `indexingStage`. |
| `POST` | `/api/repos/{id}/index` | Starts (or restarts) indexing; returns `202 Accepted` (**CSRF**). |

### Chat

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/chat/sessions` | Creates a session for an indexed repository (**CSRF**). |
| `GET` | `/api/chat/sessions?repositoryId={id}` | Lists sessions for a repository, newest activity first. |
| `GET` | `/api/chat/sessions/{id}` | Returns the message transcript for a session. |
| `POST` | `/api/chat/sessions/{id}/messages` | Sends a message and streams the reply as SSE (`text/event-stream`, **CSRF**). |

The chat stream emits `user_message`, `token`, `assistant_message`, and `done` events;
provider or persistence failures emit an `error` event instead.

---

## Testing

### Backend (`server/`)

```bash
cd server

# Full suite
./mvnw test               # macOS / Linux
.\mvnw.cmd test           # Windows

# Targeted suites
./mvnw -Dtest=IndexingServiceTests,RepoIndexingWebTests,ChatIntegrationTests test
./mvnw -Dtest=AuthFlowTests test
```

The OpenRouter contract tests start a loopback HTTP server and exercise the real
autoconfigured Spring AI clients **without** external credentials. Auth and indexing
tests run without PostgreSQL or provider access.

An **opt-in live smoke test** hits the real provider and can incur charges:

```powershell
$env:OPENROUTER_LIVE_TESTS = 'true'
# Provide OPENROUTER_API_KEY through your environment or secret manager.
.\mvnw.cmd '-Dtest=OpenRouterLiveTests' test
```

### Frontend (`client/`)

```bash
cd client
npx playwright install chromium firefox webkit   # one-time browser download
npm run test:e2e          # full end-to-end suite
npm run test:auth         # authentication regressions only
npm run lint              # ESLint
npx tsc --noEmit          # type check
npm run build             # production build
```

The browser suite runs the real Next.js pages with simulated OAuth, GitHub, and API
responses (no provider billing) and includes axe WCAG A/AA checks.

---

## Contributing

Contributions are welcome. Please follow these guidelines:

1. **Fork and branch.** Create a feature branch off `main` with a descriptive name
   (e.g. `feat/stream-citations`).
2. **Keep changes focused.** One logical change per pull request, with a clear
   description of the motivation.
3. **Match the existing style.** The backend uses Java conventions with Lombok; the
   frontend uses TypeScript, the Next.js App Router, and existing `components/ui`
   primitives. Prefer editing existing files over adding new ones.
4. **Add or update tests.** Cover new behavior with backend tests and/or Playwright
   specs.
5. **Verify before opening a PR:**
   ```bash
   cd server && ./mvnw test
   cd client && npm run lint && npx tsc --noEmit && npm run test:e2e && npm run build
   ```
6. **Use clear commit messages** in the conventional style already used in this
   repository (e.g. `feat: …`, `fix: …`, `docs: …`).

> **Frontend note:** `client/AGENTS.md` documents that this project uses a Next.js
> version with breaking changes relative to older releases. Read the guides in
> `client/node_modules/next/dist/docs/` before writing frontend code.

Please do **not** commit secrets: `.env` files, API keys, OAuth secrets, or encryption
passwords. Report security issues privately rather than in a public issue.

---

## Troubleshooting

| Symptom | Likely cause & fix |
| --- | --- |
| Backend fails to start with `OPENROUTER_API_KEY must be configured` | The key is blank. Set `OPENROUTER_API_KEY` in `server/.env` (or your environment). |
| Embeddings fail but chat works | The default embedding model requires OpenRouter **credits**. Add credit or choose a cheaper embedding model. |
| Local database startup fails or connection refused | Confirm PostgreSQL is healthy on port **5433** (`docker compose -f docker-compose.dev.yml ps`), and that `DB_URL` matches. See the Docker deployment guide for the production stack. |
| `relation "vector" does not exist` / pgvector errors | The extension was not created. Ensure `docker/postgres/init-extensions.sql` ran, or run `CREATE EXTENSION vector;` manually. |
| GitHub login redirects to an error page | The callback URL in the GitHub OAuth App must exactly match `GITHUB_REDIRECT_URI` (`http://localhost:3000/login/oauth2/code/github`). |
| Chat returns 401 even after signing in | The browser must share one origin. Access the app via `http://localhost:3000` (not the API port directly) so the `ACA_SESSION` cookie is sent. Check `NEXT_PUBLIC_API_BASE_URL` and `CORS_ALLOWED_ORIGINS`. |
| Mutating requests return 403 | Missing/expired CSRF token. The client fetches it from `/api/auth/csrf`; ensure cookies and `credentials: "include"` are enabled. |
| Indexing produces no results | The repository may be empty or contain only filtered file types. Check `app.indexing.max-file-bytes` and `CodeFileFilter` rules. |
| Search results look stale after changing embedding models | Vectors must be rebuilt. Re-index the repository (and migrate the table if the dimension changed). |
| Port already in use | `3000` (frontend), `8080` (backend), `5433` (postgres). Free the port or override it. |
| `mvnw` not executable on Windows | Use `.\mvnw.cmd` instead of `./mvnw`. |

---

## License

This project does **not** currently include a `LICENSE` file. Without an explicit
license, default copyright applies and others may not legally reuse, modify, or
distribute the code.

If you intend to open-source it, add a `LICENSE` file at the repository root — for
example [MIT](https://choosealicense.com/licenses/mit/),
[Apache-2.0](https://choosealicense.com/licenses/apache-2.0/), or
[GPL-3.0](https://choosealicense.com/licenses/gpl-3.0/) — and update this section with
the chosen license and copyright holder.
