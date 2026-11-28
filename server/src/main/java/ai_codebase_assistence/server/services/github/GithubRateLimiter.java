package ai_codebase_assistence.server.services.github;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class GithubRateLimiter {
    private final long delayMs;

    public GithubRateLimiter(@Value("${app.github.api-delay-ms:50}") long delayMs) {
        this.delayMs = Math.max(0, delayMs);
    }

    public void pause() {
        if (delayMs <= 0) {
            return;
        }
        try {
            Thread.sleep(delayMs);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while waiting to call GitHub", exception);
        }
    }
}
