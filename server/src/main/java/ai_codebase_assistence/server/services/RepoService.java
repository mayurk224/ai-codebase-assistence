package ai_codebase_assistence.server.services;

import ai_codebase_assistence.server.dto.IndexStatusResponse;
import ai_codebase_assistence.server.dto.RepositoryResponse;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.exceptions.GithubApiException;
import ai_codebase_assistence.server.exceptions.NotFoundException;
import ai_codebase_assistence.server.repository.RepoRepository;
import ai_codebase_assistence.server.services.github.GithubApiClient;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class RepoService {
    private final UserService userService;
    private final GithubApiClient githubApiClient;
    private final RepoRepository repoRepository;

    @Transactional
    public List<RepositoryResponse> syncAndListRepos(UUID userId) {
        User user = userService.requireById(userId);
        String token = userService.decryptAccessToken(user);
        List<Map<String, Object>> remoteRepos = githubApiClient.listUserRepos(token);
        List<Repository> saved = new ArrayList<>();

        for (Map<String, Object> remote : remoteRepos) {
            if (remote == null) {
                throw invalidRepository();
            }
            long githubRepoId;
            try {
                githubRepoId = UserService.toLong(remote.get("id"));
            } catch (IllegalArgumentException exception) {
                throw invalidRepository();
            }
            if (githubRepoId <= 0) {
                throw invalidRepository();
            }

            String fullName = optionalString(remote.get("full_name"));
            if (fullName == null || fullName.isBlank()) {
                Object owner = remote.get("owner");
                String login = owner instanceof Map<?, ?> ownerMap
                        ? optionalString(ownerMap.get("login")) : null;
                String name = optionalString(remote.get("name"));
                if (login == null || login.isBlank() || name == null || name.isBlank()) {
                    throw invalidRepository();
                }
                fullName = login + "/" + name;
            }
            String[] parts = fullName.split("/", -1);
            if (parts.length != 2 || parts[0].isBlank() || parts[1].isBlank()
                    || !(remote.get("private") instanceof Boolean)) {
                throw invalidRepository();
            }

            Repository repo = repoRepository.findByUserIdAndGithubRepoId(userId, githubRepoId)
                    .orElseGet(Repository::new);
            repo.setUserId(userId);
            repo.setGithubRepoId(githubRepoId);
            repo.setOwner(parts[0]);
            repo.setName(parts[1]);
            repo.setFullName(fullName);
            repo.setPrivate(Boolean.TRUE.equals(remote.get("private")));
            String defaultBranch = optionalString(remote.get("default_branch"));
            repo.setDefaultBranch(defaultBranch == null || defaultBranch.isBlank() ? "main" : defaultBranch);
            repo.setLanguage(optionalString(remote.get("language")));
            repo.setHtmlUrl(optionalString(remote.get("html_url")));
            repo.setDescription(optionalString(remote.get("description")));
            repo.setUpdatedAt(Instant.now());
            saved.add(repoRepository.save(repo));
        }
        return saved.stream().sorted(Comparator.comparing(Repository::getFullName, String.CASE_INSENSITIVE_ORDER))
                .map(this::toResponse).toList();
    }

    @Transactional(readOnly = true)
    public List<RepositoryResponse> listStored(UUID userId) {
        return repoRepository.findByUserIdOrderByFullNameAsc(userId).stream()
                .map(this::toResponse).toList();
    }

    @Transactional(readOnly = true)
    public Repository requireOwned(UUID repoId, UUID userId) {
        return repoRepository.findByIdAndUserId(repoId, userId)
                .orElseThrow(() -> new NotFoundException("Repository not found"));
    }

    @Transactional(readOnly = true)
    public IndexStatusResponse status(UUID repoId, UUID userId) {
        Repository repo = requireOwned(repoId, userId);
        return new IndexStatusResponse(repo.getId(), repo.getIndexStatus(), repo.getFilesTotal(),
                repo.getFilesProcessed(), repo.getChunkCount(), repo.getIndexedAt(), repo.getErrorMessage(),
                repo.getCurrentFile(), repo.getIndexingStage());
    }

    public RepositoryResponse toResponse(Repository repo) {
        return new RepositoryResponse(repo.getId(), repo.getGithubRepoId(), repo.getOwner(), repo.getName(),
                repo.getFullName(), repo.isPrivate(), repo.getDefaultBranch(), repo.getLanguage(),
                repo.getHtmlUrl(), repo.getDescription(), repo.getIndexStatus(), repo.getIndexedAt(),
                repo.getChunkCount(), repo.getFilesTotal(), repo.getFilesProcessed(), repo.getErrorMessage());
    }

    private static String optionalString(Object value) {
        if (value != null && !(value instanceof String)) {
            throw invalidRepository();
        }
        return (String) value;
    }

    private static GithubApiException invalidRepository() {
        return new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned invalid repository metadata");
    }
}
