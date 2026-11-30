package ai_codebase_assistence.server.services.indexing;

import ai_codebase_assistence.server.entity.IndexStatus;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.exceptions.ConflictException;
import ai_codebase_assistence.server.repository.RepoRepository;
import ai_codebase_assistence.server.services.UserService;
import ai_codebase_assistence.server.services.github.GithubApiClient;
import ai_codebase_assistence.server.services.github.GithubRateLimiter;
import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.ai.vectorstore.VectorStore;

import javax.sql.DataSource;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

@SpringJUnitConfig(IndexingClaimTests.Config.class)
class IndexingClaimTests {
    @Configuration
    @EnableTransactionManagement
    @EnableJpaRepositories(basePackageClasses = RepoRepository.class)
    static class Config {
        @Bean DataSource dataSource() {
            return new DriverManagerDataSource("jdbc:h2:mem:indexing-claim;DB_CLOSE_DELAY=-1", "sa", "");
        }
        @Bean LocalContainerEntityManagerFactoryBean entityManagerFactory(DataSource source) {
            var factory = new LocalContainerEntityManagerFactoryBean();
            factory.setDataSource(source);
            factory.setPackagesToScan("ai_codebase_assistence.server.entity");
            factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "create-drop"));
            return factory;
        }
        @Bean JpaTransactionManager transactionManager(EntityManagerFactory factory) {
            return new JpaTransactionManager(factory);
        }
        @Bean IndexingService indexingService(RepoRepository repos) {
            return new IndexingService(repos, mock(UserService.class), mock(GithubApiClient.class),
                    new CodeFileFilter(), mock(CodeChunker.class), mock(GithubRateLimiter.class), mock(VectorStore.class));
        }
    }
    @Autowired RepoRepository repos;
    @Autowired IndexingService indexing;

    @Test
    void concurrentRequestsClaimExactlyOneJobUsingTheDatabaseLock() throws Exception {
        UUID userId = UUID.randomUUID();
        Repository repo = repos.saveAndFlush(Repository.builder().userId(userId).githubRepoId(123L)
                .owner("owner").name("repo").fullName("owner/repo").build());
        var start = new CountDownLatch(1);
        try (var workers = Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Boolean> claim = () -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try {
                    indexing.startIndexing(repo.getId(), userId);
                    return true;
                } catch (ConflictException expected) {
                    return false;
                }
            };
            var first = workers.submit(claim);
            var second = workers.submit(claim);
            start.countDown();
            assertNotEquals(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }
        assertEquals(IndexStatus.INDEXING, repos.findById(repo.getId()).orElseThrow().getIndexStatus());
    }
}
