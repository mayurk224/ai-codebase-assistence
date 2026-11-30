package ai_codebase_assistence.server.config;

import ai_codebase_assistence.server.services.ai.OpenRouterHttpInterceptor;
import ai_codebase_assistence.server.services.ai.OpenRouterRateLimiter;
import org.springframework.ai.model.openai.autoconfigure.OpenAiCommonProperties;
import org.springframework.ai.openai.http.okhttp.OpenAiHttpClientBuilderCustomizer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.Assert;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
public class OpenRouterConfig {
    @Bean
    OpenRouterRateLimiter openRouterRateLimiter(@Value("${app.openrouter.requests-per-minute:20}") int limit) {
        return new OpenRouterRateLimiter(limit);
    }

    @Bean
    OpenAiHttpClientBuilderCustomizer openRouterHttpClientCustomizer(
            OpenAiCommonProperties properties, OpenRouterRateLimiter limiter, JsonMapper mapper) {
        // An explicitly empty key would otherwise enable the SDK's unauthenticated mode.
        Assert.hasText(properties.getApiKey(), "OPENROUTER_API_KEY must be configured");
        var interceptor = new OpenRouterHttpInterceptor(limiter, mapper, properties.getTimeout());
        return builder -> builder.interceptor(interceptor);
    }
}
