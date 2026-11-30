package ai_codebase_assistence.server.repository;

import ai_codebase_assistence.server.entity.Repository;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import jakarta.persistence.LockModeType;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface RepoRepository extends JpaRepository<Repository, UUID> {
    List<Repository> findByUserIdOrderByFullNameAsc(UUID userId);

    Optional<Repository> findByIdAndUserId(UUID id, UUID userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Repository r where r.id = :id and r.userId = :userId")
    Optional<Repository> findOwnedForIndexing(UUID id, UUID userId);

    Optional<Repository> findByUserIdAndGithubRepoId(UUID userId, long githubRepoId);
}
