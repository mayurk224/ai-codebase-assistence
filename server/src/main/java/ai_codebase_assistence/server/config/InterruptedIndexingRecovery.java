package ai_codebase_assistence.server.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The Compose topology runs exactly one API process; never enable on a cluster. */
@Component
@Profile("prod")
public class InterruptedIndexingRecovery implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(InterruptedIndexingRecovery.class);
    private final JdbcTemplate jdbc;
    public InterruptedIndexingRecovery(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    @Override
    public void run(ApplicationArguments args) {
        int recovered = jdbc.update("""
                UPDATE repositories SET index_status = 'FAILED', indexing_stage = 'FAILED',
                    current_file = NULL, updated_at = CURRENT_TIMESTAMP,
                    error_message = 'Indexing was interrupted by a server restart. Please retry indexing.'
                WHERE index_status = 'INDEXING'
                """);
        if (recovered > 0) log.warn("Marked {} interrupted indexing jobs as retryable failures", recovered);
    }
}
