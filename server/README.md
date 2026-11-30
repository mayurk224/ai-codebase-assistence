# Backend configuration

The Java 25+ / Spring Boot backend uses OpenRouter for chat, streaming chat, and
embeddings. Spring AI 2.x's OpenAI-compatible SDK remains as the wire-format adapter;
the `spring.ai.openai.*` property names and Maven starter name refer to that adapter.
No OpenAI account or OpenAI API key is required. Both chat and embeddings use
`Authorization: Bearer <OPENROUTER_API_KEY>` and the OpenRouter base URL.

## Local setup and deployment

1. Copy `.env.example` to `.env` inside `server/`, or inject the variables through
   your deployment secret manager. `.env` is ignored by Git. Start the backend from
   `server/` so its optional `.env` import resolves correctly. This file uses Java
   properties syntax (`NAME=value`); do not add shell `export` statements or quotes.
2. Set `OPENROUTER_API_KEY` to an actual key from
   [OpenRouter's key settings](https://openrouter.ai/settings/keys).
   For an existing configuration, rename `OPENAI_API_KEY` only if its value is
   already an OpenRouter key. Otherwise obtain an OpenRouter key. The old environment
   variable is no longer read, and a blank OpenRouter key prevents startup.
3. Configure PostgreSQL with the pgvector extension, GitHub OAuth credentials, and
   token encryption secrets using the variables below. For production, use your
   public frontend URL and registered GitHub callback URL.
4. Run `./mvnw spring-boot:run` (Windows: `.\mvnw.cmd spring-boot:run`) or deploy the
   packaged JAR with the same environment variables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Required | Backend-only OpenRouter credential. Never expose it through a frontend environment variable. |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | API root, including `/api/v1`; do not append `/chat/completions` or `/embeddings`. |
| `OPENROUTER_CHAT_MODEL` | `openrouter/free` | OpenRouter model ID. The free router chooses an available free model; select a specific model slug for predictable deployment behavior. |
| `OPENROUTER_EMBEDDING_MODEL` | `openai/text-embedding-3-small` | Embedding-capable model ID, including its provider prefix. It is accessed through OpenRouter with the same OpenRouter key. |
| `OPENROUTER_EMBEDDING_DIMENSIONS` | `1536` | Sent in embedding requests and used by pgvector. The selected model must support this dimension. |
| `OPENROUTER_SITE_URL` | `http://localhost:3000` | Application attribution via `HTTP-Referer`. Set to the public frontend URL in production. |
| `OPENROUTER_APP_NAME` | `AI Codebase Assistance` | Application attribution via `X-Title`. |
| `OPENROUTER_TIMEOUT` | `60s` | SDK request timeout; also bounds socket waits. Use Spring duration syntax. |
| `OPENROUTER_MAX_RETRIES` | `2` | Maximum additional SDK attempts for retryable failures. Set `0` to disable. |
| `OPENROUTER_REQUESTS_PER_MINUTE` | `20` | Positive rolling 60-second budget shared by chat, streaming, embeddings, and retry attempts in one backend process. |
| `DB_URL` | `jdbc:postgresql://localhost:5433/aca` | PostgreSQL JDBC URL. |
| `DB_USERNAME` / `DB_PASSWORD` | `postgres` / `postgres` | Database credentials; replace defaults in production. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Required | GitHub OAuth app credentials. |
| `GITHUB_REDIRECT_URI` | `http://localhost:3000/login/oauth2/code/github` | Must exactly match the registered OAuth callback. |
| `TOKEN_ENCRYPTOR_PASSWORD` | Required | Strong secret for stored GitHub access-token encryption. |
| `TOKEN_ENCRYPTOR_SALT` | Required | Hexadecimal salt of at least 8 bytes. Preserve encryption secrets across deployments. |
| `FRONTEND_URL` / `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Frontend redirect origin and comma-separated allowed origins. |

The default chat route is free, but the default embedding model requires OpenRouter
credits. Free chat access alone does not make repository indexing free. Model
availability, supported parameters, and account limits can change; use the
[model catalog](https://openrouter.ai/models) and
[embedding documentation](https://openrouter.ai/docs/api_reference/embeddings)
to select compatible models.

Changing an embedding model requires rebuilding repository vectors, even when the
dimension stays the same. When changing dimensions, migrate or recreate the existing
pgvector table/index and reindex repositories; `initialize-schema=true` does not
convert existing vectors or alter their dimensionality. Retaining the default
1536-dimensional model preserves the existing database configuration.

## API behavior and request controls

- Chat posts `model` and role-tagged `messages` to `/api/v1/chat/completions`.
  System prompts, user text, Unicode, and per-prompt Spring AI model overrides are
  preserved. Responses retain content and token-usage metadata.
- Embeddings post batched `input`, a model ID, dimensions, and
  `encoding_format: "float"` to `/api/v1/embeddings`. The same client is used by
  repository indexing and similarity retrieval; indexing batches remain bounded
  to 32 chunks.
- Streaming uses `stream: true` and SSE. The client accepts processing comments and
  `[DONE]`, checks top-level and choice-level errors, and fails truncated streams.
  A stream that has started is never automatically replayed. Cancellation closes
  the response body. The chat API exposes session creation/listing at
  `/api/chat/sessions`, history at `/api/chat/sessions/{id}`, and streamed replies at
  `/api/chat/sessions/{id}/messages`. Sessions require an owned, indexed repository.
  Chat POST requests require the session-bound CSRF token from `/api/auth/csrf`.
  Streams emit `user_message`, `token`, `assistant_message`, and `done`; provider or
  persistence failures emit a safe `error` event instead of `done`. Only complete,
  nonblank assistant replies are saved. Timeouts and disconnects cancel generation.
- An HTTP 200 containing an error is treated as a failure. Invalid/empty JSON
  responses become gateway failures. The SDK owns bounded exponential-backoff
  retries for transient HTTP/network failures, so there is no second retry loop.
  Authentication, permission, validation, and ordinary credit errors are not retried.
  The underlying HTTP client can also recover connections or replay a 408 without
  a delay hint; the local budget counts SDK attempts rather than socket-level
  recovery exchanges.
- `Retry-After` on 429, 503, and 402 responses establishes a shared cooldown;
  both seconds and HTTP-date values are accepted. The SDK honors its supported
  retry hints. Any attempt during the shared cooldown or after the local budget is
  exhausted fails immediately with 429 and `Retry-After`, without another SDK retry.
  This avoids tying up application threads in a local queue. A long cooldown can
  therefore end a retry sequence early; try again after the returned delay.
- The local budget is per process. For multiple replicas, divide the account's
  budget between replicas or add a shared gateway limiter. Provider token, daily,
  credit, and model-specific limits remain authoritative.
- Logs record operation, HTTP status, retry attempt, duration, local throttling,
  and stream completion/failure/cancellation. Request bodies, prompts, source code,
  credentials, raw provider errors, and generated content are excluded. Keep SDK
  HTTP/body tracing and Spring AI content observations disabled in production.
- MVC errors use safe `ProblemDetail` messages: 429 for throttling, 504 for provider
  timeouts, and 502 for other provider failures. Retry hints are forwarded when
  available. Indexing records actionable OpenRouter failures (credentials, credits,
  rate limits, availability) instead of attributing embedding failures to GitHub.

## Verification

From `server/`, run `./mvnw test` (Windows: `.\mvnw.cmd test`). The OpenRouter
contract tests start a loopback HTTP server and exercise the actual autoconfigured
Spring AI clients without external credentials. They verify endpoint paths,
authentication/attribution headers, configured and overridden models, prompt
preservation, response parsing, batched float embeddings, SSE, error redaction,
shared budgets/cooldowns, bounded retries, and missing-key validation. Rate limiter
tests use a controlled clock and concurrent callers.

For an actual provider smoke test, explicitly set `OPENROUTER_LIVE_TESTS=true` and
`OPENROUTER_API_KEY` in the test process environment, then run:

```powershell
$env:OPENROUTER_LIVE_TESTS = 'true'
# Set OPENROUTER_API_KEY through your secret manager or local process environment.
.\mvnw.cmd '-Dtest=OpenRouterLiveTests' test
```

This opt-in test sends two short chat prompts (one streamed) and one embedding
request and can incur provider charges. Tests using `ApplicationContextRunner` do
not import `.env`; supply the real key through the environment for the live test.
You can override model IDs through the same environment variables used in deployment.

API references: [authentication](https://openrouter.ai/docs/api_reference/authentication),
[streaming](https://openrouter.ai/docs/api_reference/streaming),
[errors and retry hints](https://openrouter.ai/docs/api_reference/errors-and-debugging),
[rate limits](https://openrouter.ai/docs/api_reference/limits),
[embedding request schema](https://openrouter.ai/docs/api/api-reference/embeddings/submit-an-embedding-request).
