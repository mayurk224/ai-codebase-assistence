package ai_codebase_assistence.server.services.ai;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.embedding.EmbeddingModel;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;

/** Opt-in: uses a real OpenRouter key and can incur provider charges. */
@EnabledIfEnvironmentVariable(named = "OPENROUTER_LIVE_TESTS", matches = "true")
class OpenRouterLiveTests {
    @Test
    void configuredModelsSupportChatStreamingAndEmbeddings() {
        OpenRouterIntegrationTests.models().run(context -> {
            assertNull(context.getStartupFailure());
            var chat = context.getBean(ChatModel.class);
            String answer = chat.call("Reply with exactly ROUTER_OK and no other words.");
            assertNotNull(answer);
            assertTrue(answer.contains("ROUTER_OK"), "Chat should follow the supplied prompt");
            var streamed = chat.stream(new Prompt("Reply with exactly STREAM_OK and no other words."))
                    .collectList().block(Duration.ofSeconds(90));
            assertNotNull(streamed);
            String text = streamed.stream().filter(response -> response.getResult() != null)
                    .map(response -> response.getResult().getOutput().getText()).reduce("", String::concat);
            assertTrue(text.contains("STREAM_OK"), "Stream should deliver the supplied prompt's answer");
            float[] vector = context.getBean(EmbeddingModel.class).embed("A Java service indexes repository source code.");
            int dimensions = context.getEnvironment().getProperty("spring.ai.openai.embedding.dimensions", Integer.class);
            assertEquals(dimensions, vector.length);
            for (float value : vector) assertTrue(Float.isFinite(value));
        });
    }
}
