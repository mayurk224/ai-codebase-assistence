package ai_codebase_assistence.server.services.ai;

import lombok.extern.slf4j.Slf4j;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import okio.BufferedSource;
import okio.ForwardingSource;
import okio.Okio;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Objects;

/** Applies to every SDK attempt, including asynchronous streaming and embeddings. */
@Slf4j
public final class OpenRouterHttpInterceptor implements Interceptor {
    private static final MediaType JSON = MediaType.get("application/json");
    private static final long MAX_JSON_BYTES = 16 * 1024 * 1024;
    private static final long MAX_EVENT_BYTES = 1024 * 1024;
    private final OpenRouterRateLimiter limiter;
    private final JsonMapper mapper;
    private final int timeoutMillis;

    public OpenRouterHttpInterceptor(OpenRouterRateLimiter limiter, JsonMapper mapper, Duration timeout) {
        this.limiter = limiter;
        this.mapper = mapper;
        if (timeout == null || timeout.isNegative() || timeout.toMillis() < 1) {
            throw new IllegalArgumentException("OPENROUTER_TIMEOUT must be at least 1ms");
        }
        this.timeoutMillis = (int) Math.min(timeout.toMillis(), Integer.MAX_VALUE);
    }

    @Override
    public Response intercept(Chain chain) throws IOException {
        Request request = chain.request();
        String operation = request.url().encodedPath().endsWith("/embeddings") ? "embeddings" : "chat";
        long started = System.nanoTime();
        long retryAfter = limiter.acquire();
        if (retryAfter > 0) {
            log.warn("OpenRouter operation={} status=429 outcome=local_limit retryAfterSeconds={}", operation, retryAfter);
            return failure(new Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                    .code(429).message("OpenRouter rate limit").build(), 429)
                    .newBuilder().header("Retry-After", Long.toString(retryAfter))
                    .header("x-should-retry", "false").build();
        }

        Response response;
        try {
            // SDK per-call options can replace the transport defaults. Enforce deployment
            // socket bounds here as well, preserving a caller's shorter timeout.
            chain = chain.withConnectTimeout(bound(chain.connectTimeoutMillis()), TimeUnit.MILLISECONDS)
                    .withReadTimeout(bound(chain.readTimeoutMillis()), TimeUnit.MILLISECONDS)
                    .withWriteTimeout(bound(chain.writeTimeoutMillis()), TimeUnit.MILLISECONDS);
            response = chain.proceed(request);
        } catch (IOException ex) {
            log.warn("OpenRouter operation={} outcome=transport_error durationMs={} errorType={}",
                    operation, elapsed(started), ex.getClass().getSimpleName());
            throw ex;
        }
        int status = response.code();
        if (!response.isSuccessful()) {
            if (status == 429 || status == 503 || status == 402) limiter.defer(response.header("Retry-After"));
            log.warn("OpenRouter operation={} status={} durationMs={} attempt={}",
                    operation, status, elapsed(started), Objects.requireNonNullElse(request.header("x-stainless-retry-count"), "0"));
            return failure(response, status);
        }
        ResponseBody body = response.body();
        if (body == null) return invalid(response, operation, started);
        String contentType = response.header("Content-Type", "");
        if (contentType.startsWith("text/event-stream")) {
            log.debug("OpenRouter operation={} status={} outcome=stream_started", operation, status);
            return response.newBuilder().body(monitoredStream(body, operation, started)).build();
        }
        try {
            String json;
            try (ResponseBody peek = response.peekBody(MAX_JSON_BYTES + 1)) {
                if (peek.contentLength() > MAX_JSON_BYTES) return invalid(response, operation, started);
                json = peek.string();
            }
            JsonNode root = mapper.readTree(json);
            int error = errorStatus(root);
            if (error != 0) {
                log.warn("OpenRouter operation={} status={} outcome=response_error durationMs={}",
                        operation, error, elapsed(started));
                return failure(response, error);
            }
            JsonNode result = root == null ? null : root.get(operation.equals("embeddings") ? "data" : "choices");
            if (result == null || !result.isArray() || result.isEmpty()) return invalid(response, operation, started);
            log.info("OpenRouter operation={} status={} durationMs={} attempt={}",
                    operation, status, elapsed(started), Objects.requireNonNullElse(request.header("x-stainless-retry-count"), "0"));
            return response;
        } catch (JacksonException ex) {
            return invalid(response, operation, started);
        } catch (IOException ex) {
            response.close();
            log.warn("OpenRouter operation={} outcome=read_error durationMs={}", operation, elapsed(started));
            throw ex;
        }
    }

    private Response invalid(Response response, String operation, long started) {
        log.warn("OpenRouter operation={} status=502 outcome=invalid_response durationMs={}", operation, elapsed(started));
        return failure(response, 502);
    }

    private Response failure(Response response, int status) {
        // Provider errors can echo prompts, source code, or keys. Only pass safe text to the SDK.
        if (response.body() != null) response.close();
        return response.newBuilder().code(status).message("OpenRouter request failed")
                .header("Content-Type", "application/json")
                .removeHeader("Content-Length").removeHeader("Content-Encoding")
                .body(ResponseBody.create("{\"error\":{\"message\":\"OpenRouter request failed\","
                        + "\"type\":\"openrouter_error\",\"code\":\"" + status + "\"}}", JSON)).build();
    }

    private int errorStatus(JsonNode root) {
        if (root == null) return 502;
        JsonNode error = root.get("error");
        if (error != null && !error.isNull()) return status(error);
        JsonNode choices = root.get("choices");
        if (choices != null && choices.isArray()) {
            for (JsonNode choice : choices) {
                error = choice.get("error");
                if (error != null && !error.isNull()) return status(error);
                if ("error".equals(choice.path("finish_reason").asText())) return 502;
            }
        }
        return 0;
    }

    private int status(JsonNode error) {
        int code = error.path("code").asInt(502);
        return code >= 400 && code <= 599 ? code : 502;
    }

    private ResponseBody monitoredStream(ResponseBody body, String operation, long started) {
        AtomicBoolean logged = new AtomicBoolean();
        BufferedSource source = Okio.buffer(new ForwardingSource(body.source()) {
            private final Buffer pending = new Buffer();
            private final StringBuilder data = new StringBuilder();
            private boolean done;

            @Override
            public long read(Buffer sink, long byteCount) throws IOException {
                try {
                    long read = super.read(sink, byteCount);
                    if (read == -1) {
                        if (!done) throw new StreamFailure(502);
                        return -1;
                    }
                    if (done) return read;
                    sink.copyTo(pending, sink.size() - read, read);
                    long newline;
                    while ((newline = pending.indexOf((byte) '\n')) >= 0) {
                        if (newline > MAX_EVENT_BYTES) throw new StreamFailure(502);
                        String line = pending.readUtf8LineStrict();
                        if (line.isEmpty()) {
                            if (!data.isEmpty()) {
                                String event = data.toString();
                                data.setLength(0);
                                if (event.equals("[DONE]")) {
                                    done = true;
                                    finish("complete", 200);
                                    pending.clear();
                                    break;
                                } else {
                                    int error;
                                    try {
                                        error = errorStatus(mapper.readTree(event));
                                    } catch (JacksonException ex) {
                                        throw new StreamFailure(502);
                                    }
                                    if (error != 0) throw new StreamFailure(error);
                                }
                            }
                        } else if (line.startsWith("data:")) {
                            if (!data.isEmpty()) data.append('\n');
                            String value = line.substring(5);
                            data.append(value.startsWith(" ") ? value.substring(1) : value);
                        }
                        if (data.length() > MAX_EVENT_BYTES) throw new StreamFailure(502);
                    }
                    if (pending.size() > MAX_EVENT_BYTES) throw new StreamFailure(502);
                    return read;
                } catch (IOException ex) {
                    finish("stream_error", ex instanceof StreamFailure failure ? failure.status() : 502);
                    // Do not include the raw provider event or replay a partially delivered answer.
                    throw ex;
                }
            }

            @Override
            public void close() throws IOException {
                try {
                    super.close();
                } finally {
                    finish(done ? "complete" : "cancelled", 200);
                }
            }

            private void finish(String outcome, int status) {
                if (logged.compareAndSet(false, true)) {
                    if (status >= 400) {
                        log.warn("OpenRouter operation={} status={} outcome={} durationMs={}", operation, status, outcome, elapsed(started));
                    } else {
                        log.info("OpenRouter operation={} status={} outcome={} durationMs={}", operation, status, outcome, elapsed(started));
                    }
                }
            }
        });
        return new ResponseBody() {
            @Override public MediaType contentType() { return body.contentType(); }
            @Override public long contentLength() { return -1; }
            @Override public BufferedSource source() { return source; }
        };
    }

    private static long elapsed(long started) {
        return (System.nanoTime() - started) / 1_000_000;
    }

    private int bound(int existing) {
        return existing == 0 ? timeoutMillis : Math.min(existing, timeoutMillis);
    }

    public static final class StreamFailure extends IOException {
        private final int status;

        StreamFailure(int status) {
            super("OpenRouter stream failed (status " + status + ")");
            this.status = status;
        }

        public int status() { return status; }
    }
}
