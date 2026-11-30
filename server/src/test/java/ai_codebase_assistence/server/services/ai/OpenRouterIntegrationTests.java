package ai_codebase_assistence.server.services.ai;

import ai_codebase_assistence.server.config.OpenRouterConfig;
import ai_codebase_assistence.server.exceptions.GlobalExceptionHandler;
import com.openai.errors.OpenAIException;
import com.openai.errors.OpenAIServiceException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.model.openai.autoconfigure.OpenAiChatAutoConfiguration;
import org.springframework.ai.model.openai.autoconfigure.OpenAiEmbeddingAutoConfiguration;
import org.springframework.ai.model.tool.autoconfigure.ToolCallingAutoConfiguration;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.io.support.ResourcePropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

class OpenRouterIntegrationTests {
    static final String CHAT = """
            {"id":"gen-test","object":"chat.completion","created":1,"model":"test/chat",
             "choices":[{"index":0,"message":{"role":"assistant","content":"Router answer"},"finish_reason":"stop"}],
             "usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":12}}
            """;
    private final JsonMapper mapper = JsonMapper.builder().build();
    private final BlockingQueue<Reply> replies = new LinkedBlockingQueue<>();
    private final BlockingQueue<Captured> requests = new LinkedBlockingQueue<>();
    private HttpServer server;
    private volatile CountDownLatch streamGate;
    private volatile long responseDelayMs;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v1/", exchange -> {
            var headers = Map.copyOf(exchange.getRequestHeaders());
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            requests.add(new Captured(exchange.getRequestURI().getPath(), exchange.getRequestMethod(), headers, mapper.readTree(body)));
            try {
                Reply reply = replies.poll(3, TimeUnit.SECONDS);
                if (reply == null) reply = new Reply(500, "application/json", "{}", Map.of());
                if (responseDelayMs > 0) Thread.sleep(responseDelayMs);
                exchange.getResponseHeaders().set("Content-Type", reply.contentType());
                reply.headers().forEach((name, value) -> exchange.getResponseHeaders().set(name, value));
                exchange.sendResponseHeaders(reply.status(), 0);
                if (streamGate != null) {
                    exchange.getResponseBody().write(chunk("first ").getBytes(StandardCharsets.UTF_8));
                    exchange.getResponseBody().flush();
                    streamGate.await(5, TimeUnit.SECONDS);
                }
                exchange.getResponseBody().write(reply.body().getBytes(StandardCharsets.UTF_8));
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            } finally {
                exchange.close();
            }
        });
        server.start();
    }

    @AfterEach
    void stop() { server.stop(0); }

    static ApplicationContextRunner models() {
        ResourcePropertySource properties;
        try {
            properties = new ResourcePropertySource("classpath:application.properties");
        } catch (java.io.IOException ex) {
            throw new java.io.UncheckedIOException(ex);
        }
        return new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(OpenAiChatAutoConfiguration.class,
                        OpenAiEmbeddingAutoConfiguration.class, ToolCallingAutoConfiguration.class))
                .withUserConfiguration(OpenRouterConfig.class)
                .withBean(JsonMapper.class, () -> JsonMapper.builder().build())
                .withInitializer(context -> context.getEnvironment().getPropertySources()
                        .addLast(properties));
    }

    private ApplicationContextRunner runner(String... overrides) {
        return models().withPropertyValues(
                "OPENROUTER_API_KEY=sk-or-test-secret",
                "OPENROUTER_BASE_URL=http://127.0.0.1:" + server.getAddress().getPort() + "/api/v1",
                "OPENROUTER_CHAT_MODEL=test/chat",
                "OPENROUTER_EMBEDDING_MODEL=test/embedding",
                "OPENROUTER_EMBEDDING_DIMENSIONS=3",
                "OPENROUTER_MAX_RETRIES=0",
                "OPENROUTER_TIMEOUT=2s",
                "OPENROUTER_SITE_URL=https://code.example",
                "OPENROUTER_APP_NAME=Codebase Test").withPropertyValues(overrides);
    }

    @Test
    void chatPreservesMessagesModelSelectionHeadersAndUsage() throws Exception {
        reply(200, CHAT);
        reply(200, CHAT);
        runner().run(context -> {
            assertNull(context.getStartupFailure());
            ChatModel chat = context.getBean(ChatModel.class);
            var response = chat.call(new Prompt(List.of(new SystemMessage("Use repository context."), new UserMessage("Explain café\ncode"))));
            assertEquals("Router answer", response.getResult().getOutput().getText());
            assertEquals(12, response.getMetadata().getUsage().getTotalTokens());
            chat.call(new Prompt("Override", OpenAiChatOptions.builder().model("another/model").build()));
        });
        Captured first = take();
        assertEquals("POST", first.method());
        assertEquals("/api/v1/chat/completions", first.path());
        assertEquals("Bearer sk-or-test-secret", first.header("Authorization"));
        assertEquals("https://code.example", first.header("HTTP-Referer"));
        assertEquals("Codebase Test", first.header("X-Title"));
        assertTrue(first.header("Content-Type").startsWith("application/json"));
        assertEquals("test/chat", first.body().path("model").asText());
        assertEquals("system", first.body().path("messages").get(0).path("role").asText());
        assertEquals("Use repository context.", first.body().path("messages").get(0).path("content").asText());
        assertEquals("Explain café\ncode", first.body().path("messages").get(1).path("content").asText());
        assertEquals("another/model", take().body().path("model").asText());
    }

    @Test
    void embeddingsPreserveBatchOrderModelAndDimensions() throws Exception {
        reply(200, """
                {"object":"list","model":"test/embedding","data":[
                {"object":"embedding","index":0,"embedding":[0.1,0.2,0.3]},
                {"object":"embedding","index":1,"embedding":[0.4,0.5,0.6]}],
                "usage":{"prompt_tokens":2,"total_tokens":2}}
                """);
        runner().run(context -> {
            var vectors = context.getBean(EmbeddingModel.class).embed(List.of("first chunk", "second chunk"));
            assertArrayEquals(new float[]{0.1f, 0.2f, 0.3f}, vectors.get(0));
            assertArrayEquals(new float[]{0.4f, 0.5f, 0.6f}, vectors.get(1));
        });
        var request = take();
        assertEquals("/api/v1/embeddings", request.path());
        assertEquals("Bearer sk-or-test-secret", request.header("Authorization"));
        assertEquals("test/embedding", request.body().path("model").asText());
        assertEquals(3, request.body().path("dimensions").asInt());
        assertEquals("float", request.body().path("encoding_format").asText());
        assertEquals("first chunk", request.body().path("input").get(0).asText());
    }

    @Test
    void streamingParsesCommentsContentAndDone() throws Exception {
        stream(": OPENROUTER PROCESSING\n\n" + chunk("Hello ") + chunk("café") + "data: [DONE]\n\n");
        runner().run(context -> {
            var results = context.getBean(ChatModel.class).stream(new Prompt("Stream this prompt"))
                    .collectList().block(Duration.ofSeconds(5));
            assertNotNull(results);
            String text = results.stream().filter(result -> result.getResult() != null)
                    .map(result -> result.getResult().getOutput().getText()).reduce("", String::concat);
            assertEquals("Hello café", text);
        });
        var request = take();
        assertTrue(request.body().path("stream").asBoolean());
        assertEquals("test/chat", request.body().path("model").asText());
        assertEquals("Bearer sk-or-test-secret", request.header("Authorization"));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"error\":{\"code\":429,\"message\":\"private prompt secret\"}}",
            "{\"choices\":[{\"error\":{\"code\":503,\"message\":\"private prompt secret\"},\"finish_reason\":\"error\"}]}",
            "{\"choices\":[{\"finish_reason\":\"error\"}]}",
            "invalid-json"
    })
    void midStreamErrorsPropagateAndAreNeverReplayed(String event) {
        stream(chunk("partial") + "data: " + event + "\n\n");
        runner("OPENROUTER_MAX_RETRIES=2").run(context -> {
            var error = assertThrows(RuntimeException.class, () -> context.getBean(ChatModel.class)
                    .stream(new Prompt("private prompt secret")).collectList().block(Duration.ofSeconds(5)));
            assertTrue(OpenRouterErrors.isOpenRouterFailure(error));
            assertFalse(OpenRouterErrors.message(error).contains("private prompt secret"));
        });
        assertEquals(1, requests.size());
    }

    @Test
    void truncatedStreamFailsInsteadOfReportingSuccessfulCompletion() {
        stream(chunk("partial"));
        runner().run(context -> assertThrows(RuntimeException.class, () -> context.getBean(ChatModel.class)
                .stream(new Prompt("question")).collectList().block(Duration.ofSeconds(5))));
    }

    @Test
    void streamDeliversTokensBeforeTheResponseFinishes() {
        streamGate = new CountDownLatch(1);
        var receivedFirst = new CountDownLatch(1);
        stream(chunk("second") + "data: [DONE]\n\n");
        try {
            runner().run(context -> {
                var future = context.getBean(ChatModel.class).stream(new Prompt("question"))
                        .doOnNext(response -> receivedFirst.countDown()).collectList().toFuture();
                assertTrue(receivedFirst.await(3, TimeUnit.SECONDS));
                assertFalse(future.isDone(), "First token should arrive before the provider completes");
                streamGate.countDown();
                assertFalse(future.get(3, TimeUnit.SECONDS).isEmpty());
            });
        } finally {
            streamGate.countDown();
        }
    }

    @Test
    void streamCanBeCancelledBeforeTheProviderCompletes() {
        streamGate = new CountDownLatch(1);
        stream(chunk("second") + "data: [DONE]\n\n");
        try {
            runner().run(context -> {
                var first = context.getBean(ChatModel.class).stream(new Prompt("question"))
                        .next().block(Duration.ofSeconds(3));
                assertNotNull(first);
                assertEquals("first ", first.getResult().getOutput().getText());
                assertEquals(1, streamGate.getCount());
            });
        } finally {
            streamGate.countDown();
        }
    }

    @Test
    void slowProviderIsBoundedByConfiguredTimeout() {
        responseDelayMs = 1000;
        reply(200, CHAT);
        runner("OPENROUTER_TIMEOUT=100ms").run(context -> {
            var error = assertThrows(OpenAIException.class, () -> context.getBean(ChatModel.class).call("question"));
            assertTrue(OpenRouterErrors.isOpenRouterFailure(error));
            assertEquals(504, OpenRouterErrors.status(error));
            assertEquals(504, new GlobalExceptionHandler().handleOpenRouter(error).getStatusCode().value());
        });
    }

    @Test
    void logsContainOperationalMetadataAndExcludeSecretsAndContent() {
        var logger = (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger(OpenRouterHttpInterceptor.class);
        var appender = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        appender.start();
        logger.addAppender(appender);
        try {
            reply(200, CHAT);
            reply(401, "{\"error\":{\"message\":\"private provider secret\"}}");
            runner().run(context -> {
                context.getBean(ChatModel.class).call("private user prompt");
                assertThrows(OpenAIException.class, () -> context.getBean(ChatModel.class).call("private user prompt"));
            });
            String logs = appender.list.stream().map(event -> event.getFormattedMessage()).reduce("", String::concat);
            assertTrue(logs.contains("operation=chat"));
            assertTrue(logs.contains("status=200"));
            assertTrue(logs.contains("status=401"));
            assertTrue(logs.contains("durationMs="));
            for (String secret : List.of("sk-or-test-secret", "private user prompt", "private provider secret", "Router answer")) {
                assertFalse(logs.contains(secret));
            }
        } finally {
            logger.detachAppender(appender);
            appender.stop();
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 401, 402, 403, 404, 408, 429, 500, 502, 503, 504})
    void httpErrorsMapToSafeApplicationErrors(int status) {
        // OkHttp itself replays a 408 without a delay hint, independently of SDK retries.
        replies.add(new Reply(status, "application/json",
                "{\"error\":{\"code\":" + status + ",\"message\":\"private prompt secret\"}}",
                status == 408 ? Map.of("Retry-After", "1") : Map.of()));
        runner().run(context -> {
            var error = assertThrows(OpenAIServiceException.class, () -> context.getBean(ChatModel.class).call("question"));
            assertEquals(status, error.statusCode());
            assertFalse(error.getMessage().contains("private prompt secret"));
            var result = new GlobalExceptionHandler().handleOpenRouter(error);
            assertEquals(status == 429 ? 429 : status == 408 || status == 504 ? 504 : 502, result.getStatusCode().value());
            assertFalse(result.getBody().getDetail().contains("private prompt secret"));
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"error\":{\"code\":402,\"message\":\"secret\"}}",
            "{\"choices\":[{\"error\":{\"code\":402,\"message\":\"secret\"}}]}"})
    void successfulHttpStatusDoesNotHideProviderFailure(String json) {
        reply(200, json);
        runner().run(context -> {
            var error = assertThrows(OpenAIServiceException.class, () -> context.getBean(ChatModel.class).call("question"));
            assertEquals(402, error.statusCode());
            assertTrue(OpenRouterErrors.message(error).contains("credits"));
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"not-json", "null", "{}", "{\"choices\":[]}"})
    void malformedOrEmptyResponsesBecomeGatewayErrors(String json) {
        reply(200, json);
        runner().run(context -> {
            var error = assertThrows(OpenAIServiceException.class, () -> context.getBean(ChatModel.class).call("question"));
            assertEquals(502, error.statusCode());
        });
    }

    @Test
    void retriesAreBoundedAndTransientFailuresCanRecover() {
        reply(503, "{}");
        reply(200, CHAT);
        runner("OPENROUTER_MAX_RETRIES=1").run(context ->
                assertEquals("Router answer", context.getBean(ChatModel.class).call("question")));
        assertEquals(2, requests.size());
    }

    @Test
    void retryBudgetStopsPersistentFailures() {
        reply(503, "{}");
        reply(503, "{}");
        runner("OPENROUTER_MAX_RETRIES=1").run(context ->
                assertThrows(OpenAIServiceException.class, () -> context.getBean(ChatModel.class).call("question")));
        assertEquals(2, requests.size());
    }

    @Test
    void authenticationAndCreditFailuresAreNotRetried() {
        reply(401, "{}");
        reply(402, "{}");
        runner("OPENROUTER_MAX_RETRIES=2").run(context -> {
            ChatModel chat = context.getBean(ChatModel.class);
            assertThrows(OpenAIServiceException.class, () -> chat.call("first"));
            assertThrows(OpenAIServiceException.class, () -> chat.call("second"));
        });
        assertEquals(2, requests.size());
    }

    @Test
    void rateBudgetIsSharedByChatAndEmbeddingsAndLocalRejectionsAreNotRetried() {
        reply(200, CHAT);
        runner("OPENROUTER_REQUESTS_PER_MINUTE=1", "OPENROUTER_MAX_RETRIES=2").run(context -> {
            context.getBean(ChatModel.class).call("question");
            var error = assertThrows(OpenAIServiceException.class, () -> context.getBean(EmbeddingModel.class).embed("code"));
            assertEquals(429, error.statusCode());
            assertNotNull(new GlobalExceptionHandler().handleOpenRouter(error).getHeaders().getFirst("Retry-After"));
        });
        assertEquals(1, requests.size());
    }

    @Test
    void providerRetryAfterCreatesSharedCooldownAndReachesTheClient() {
        replies.add(new Reply(429, "application/json", "{}", Map.of("Retry-After", "120")));
        runner().run(context -> {
            ChatModel chat = context.getBean(ChatModel.class);
            var first = assertThrows(OpenAIServiceException.class, () -> chat.call("first"));
            assertEquals("120", new GlobalExceptionHandler().handleOpenRouter(first).getHeaders().getFirst("Retry-After"));
            var second = assertThrows(OpenAIServiceException.class, () -> chat.call("second"));
            assertEquals(429, second.statusCode());
        });
        assertEquals(1, requests.size());
    }

    @Test
    void missingKeyFailsAtStartupWithActionableMessage() {
        runner("OPENROUTER_API_KEY=").run(context -> {
            assertNotNull(context.getStartupFailure());
            Throwable error = context.getStartupFailure();
            while (error.getCause() != null) error = error.getCause();
            assertTrue(error.getMessage().contains("OPENROUTER_API_KEY must be configured"));
        });
        assertTrue(requests.isEmpty());
    }

    private static String chunk(String text) {
        return "data: {\"id\":\"gen-test\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":\"test/chat\","
                + "\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"" + text + "\"},\"finish_reason\":null}]}\n\n";
    }

    private void reply(int status, String body) { replies.add(new Reply(status, "application/json", body, Map.of())); }
    private void stream(String body) { replies.add(new Reply(200, "text/event-stream", body, Map.of())); }
    private Captured take() throws InterruptedException {
        Captured result = requests.poll(3, TimeUnit.SECONDS);
        assertNotNull(result);
        return result;
    }
    private record Reply(int status, String contentType, String body, Map<String, String> headers) { }
    private record Captured(String path, String method, Map<String, List<String>> headers, JsonNode body) {
        String header(String name) {
            return headers.entrySet().stream().filter(entry -> entry.getKey().equalsIgnoreCase(name))
                    .map(entry -> entry.getValue().getFirst()).findFirst().orElse("");
        }
    }
}
