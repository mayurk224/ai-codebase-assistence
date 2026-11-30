package ai_codebase_assistence.server.services.ai;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayDeque;
import java.util.Deque;

/** One rolling request budget shared by chat, streaming, embeddings, and retries. */
public final class OpenRouterRateLimiter {
    private final int requestsPerMinute;
    private final Clock clock;
    private final Deque<Instant> requests = new ArrayDeque<>();
    private Instant blockedUntil = Instant.MIN;

    public OpenRouterRateLimiter(int requestsPerMinute) {
        this(requestsPerMinute, Clock.systemUTC());
    }

    OpenRouterRateLimiter(int requestsPerMinute, Clock clock) {
        if (requestsPerMinute < 1) {
            throw new IllegalArgumentException("OPENROUTER_REQUESTS_PER_MINUTE must be positive");
        }
        this.requestsPerMinute = requestsPerMinute;
        this.clock = clock;
    }

    /** Zero admits the attempt; otherwise return a Retry-After value without queueing threads. */
    public synchronized long acquire() {
        Instant now = clock.instant();
        while (!requests.isEmpty() && !requests.peekFirst().plusSeconds(60).isAfter(now)) {
            requests.removeFirst();
        }
        Instant next = blockedUntil;
        if (requests.size() >= requestsPerMinute) {
            Instant windowEnd = requests.peekFirst().plusSeconds(60);
            if (windowEnd.isAfter(next)) next = windowEnd;
        }
        if (next.isAfter(now)) {
            return Math.max(1, (Duration.between(now, next).toMillis() + 999) / 1000);
        }
        requests.addLast(now);
        return 0;
    }

    public synchronized void defer(String retryAfter) {
        if (retryAfter == null) return;
        try {
            Instant until;
            try {
                long seconds = Long.parseLong(retryAfter.trim());
                if (seconds < 0) return;
                until = clock.instant().plusSeconds(seconds);
            } catch (NumberFormatException ignored) {
                until = ZonedDateTime.parse(retryAfter, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
            }
            if (until.isAfter(blockedUntil)) blockedUntil = until;
        } catch (DateTimeParseException | ArithmeticException ignored) {
            // Invalid provider hints must not break inference or bypass our rolling budget.
        } catch (java.time.DateTimeException ignored) {
            // Also reject numeric delays outside Instant's supported range.
        }
    }
}
