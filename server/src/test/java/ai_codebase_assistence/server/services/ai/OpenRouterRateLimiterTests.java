package ai_codebase_assistence.server.services.ai;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;

class OpenRouterRateLimiterTests {
    private final MutableClock clock = new MutableClock();

    @Test
    void rollingBudgetExpiresAndRejectedCallsDoNotConsumeIt() {
        var limiter = new OpenRouterRateLimiter(2, clock);
        assertEquals(0, limiter.acquire());
        assertEquals(0, limiter.acquire());
        assertEquals(60, limiter.acquire());
        clock.now = clock.now.plusMillis(59_500);
        assertEquals(1, limiter.acquire());
        clock.now = clock.now.plusMillis(500);
        assertEquals(0, limiter.acquire());
    }

    @Test
    void cooldownHonorsSecondsAndHttpDatesWithoutShorteningAnExistingPause() {
        var limiter = new OpenRouterRateLimiter(10, clock);
        limiter.defer("120");
        limiter.defer("10");
        limiter.defer("invalid");
        limiter.defer("9223372036854775807");
        limiter.defer("-1");
        assertEquals(120, limiter.acquire());
        clock.now = clock.now.plusSeconds(120);
        assertEquals(0, limiter.acquire());
        limiter.defer("Mon, 30 Nov 2026 00:03:00 GMT");
        assertEquals(60, limiter.acquire());
    }

    @Test
    void concurrentCallsShareOneBudget() throws Exception {
        var limiter = new OpenRouterRateLimiter(7, clock);
        try (var executor = Executors.newFixedThreadPool(12)) {
            var tasks = IntStream.range(0, 100)
                    .<java.util.concurrent.Callable<Long>>mapToObj(i -> limiter::acquire).toList();
            long admitted = 0;
            for (var result : executor.invokeAll(tasks)) if (result.get() == 0) admitted++;
            assertEquals(7, admitted);
        }
    }

    @Test
    void rejectsInvalidLimits() {
        assertThrows(IllegalArgumentException.class, () -> new OpenRouterRateLimiter(0));
    }

    private static class MutableClock extends Clock {
        Instant now = Instant.parse("2026-11-30T00:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
