package ai_codebase_assistence.server.services.indexing;

import ai_codebase_assistence.server.entity.IndexStatus;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.exceptions.ConflictException;
import ai_codebase_assistence.server.exceptions.NotFoundException;
import ai_codebase_assistence.server.repository.RepoRepository;
import ai_codebase_assistence.server.services.UserService;
import ai_codebase_assistence.server.services.ai.RagSettings;
import ai_codebase_assistence.server.services.ai.OpenRouterErrors;
import ai_codebase_assistence.server.services.github.GithubApiClient;
import ai_codebase_assistence.server.services.github.GithubRateLimiter;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.filter.FilterExpressionBuilder;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class IndexingService {
    private static final int VECTOR_BATCH_SIZE = 32;

    private final RepoRepository repoRepository;
    private final UserService userService;
    private final GithubApiClient githubApiClient;
    private final CodeFileFilter fileFilter;
    private final CodeChunker codeChunker;
    private final GithubRateLimiter rateLimiter;
    private final VectorStore vectorStore;

    @Value("${app.indexing.max-file-bytes:102400}")
    private long maxFileBytes;

    @Transactional
    public Repository startIndexing(UUID repoId, UUID userId) {
        Repository repo = repoRepository.findOwnedForIndexing(repoId, userId)
                .orElseThrow(() -> new NotFoundException("Repository not found"));

        if (repo.getIndexStatus() == IndexStatus.INDEXING) {
            throw new ConflictException("Indexing is already started");
        }

        repo.setIndexStatus(IndexStatus.INDEXING);
        repo.setIndexingStage("DISCOVERING");
        repo.setCurrentFile(null);
        repo.setFilesProcessed(0);
        repo.setFilesTotal(0);
        repo.setChunkCount(0);
        repo.setIndexedAt(null);
        repo.setErrorMessage(null);
        repo.setUpdatedAt(Instant.now());
        return repoRepository.save(repo);
    }

    @Async("indexingExecutor")
    public void indexAsync(UUID repoId, UUID userId) {
        try {
            doIndex(repoId, userId);
        } catch (Exception ex) {
            if (OpenRouterErrors.isOpenRouterFailure(ex)) {
                log.warn("OpenRouter indexing failed repo={} status={}", repoId, OpenRouterErrors.status(ex));
                markFailed(repoId, OpenRouterErrors.message(ex));
            } else {
                log.error("Error while indexing repo {} ", repoId, ex);
                markFailed(repoId, "Repository indexing failed. Check your GitHub access and try again.");
            }
        }
    }

    private void doIndex(UUID repoId, UUID userId) {
        Repository repo = repoRepository.findByIdAndUserId(repoId, userId)
                .orElseThrow(() -> new NotFoundException("Repository not found"));
        String token = userService.decryptAccessToken(userService.requireById(userId));

        deleteExistingVectors(repoId.toString());

        Map<String, Object> tree = githubApiClient.getRepoTree(
                token, repo.getOwner(), repo.getName(), repo.getDefaultBranch());
        List<String> filePaths = listIndexableFiles(tree);

        updateProgress(repoId, filePaths.size(), 0, 0, null, "PROCESSING");

        List<Document> batch = new ArrayList<>();
        int processed = 0;
        int totalChunks = 0;

        for (String path : filePaths) {
            // Publish before fetching/embedding so even one slow file is visible.
            updateProgress(repoId, filePaths.size(), processed, totalChunks, path, "PROCESSING");
            String content = githubApiClient.getFileContent(
                    token, repo.getOwner(), repo.getName(), path, repo.getDefaultBranch());
            List<Document> chunks = codeChunker.chunkFile(repoId.toString(), path, content);
            for (Document chunk : chunks) {
                batch.add(chunk);
                if (batch.size() == VECTOR_BATCH_SIZE) {
                    vectorStore.add(List.copyOf(batch));
                    batch.clear();
                }
            }
            totalChunks += chunks.size();
            processed++;
            updateProgress(repoId, filePaths.size(), processed, totalChunks, path, "PROCESSING");

            rateLimiter.pause();
        }

        updateProgress(repoId, filePaths.size(), processed, totalChunks, null, "FINALIZING");
        if (!batch.isEmpty()) {
            vectorStore.add(List.copyOf(batch));
        }

        markReady(repoId, filePaths.size(), processed, totalChunks, repo.getFullName());
    }

    @SuppressWarnings("unchecked")
    private List<String> listIndexableFiles(Map<String, Object> tree) {
        if (tree == null || tree.get("tree") == null) {
            return List.of();
        }

        List<Map<String, Object>> entries = (List<Map<String, Object>>) tree.get("tree");
        return entries.stream()
                .filter(entry -> "blob".equals(String.valueOf(entry.get("type"))))
                .filter(entry -> {
                    String path = String.valueOf(entry.get("path"));
                    long size = entry.get("size") instanceof Number n ? n.longValue() : 0L;
                    return fileFilter.isEligible(path, size, maxFileBytes);
                })
                .map(entry -> String.valueOf(entry.get("path")))
                .toList();
    }

    private void deleteExistingVectors(String repoId) {
        var filter = new FilterExpressionBuilder().eq(RagSettings.METADATA_REPO_ID, repoId).build();
        vectorStore.delete(filter);
    }

    @Transactional
    protected void updateProgress(
            UUID repoId,
            int total,
            int processed,
            int chunks,
            String currentFile,
            String stage) {
        repoRepository.findById(repoId).ifPresent(repo -> {
            repo.setFilesTotal(total);
            repo.setFilesProcessed(processed);
            repo.setChunkCount(chunks);
            repo.setIndexStatus(IndexStatus.INDEXING);
            repo.setCurrentFile(currentFile);
            repo.setIndexingStage(stage);
            repo.setUpdatedAt(Instant.now());
            repoRepository.save(repo);
        });
    }

    @Transactional
    protected void markReady(UUID repoId, int totalFiles, int processedFiles, int totalChunks, String fullName) {
        repoRepository.findById(repoId).ifPresent(repo -> {
            repo.setIndexStatus(IndexStatus.READY);
            repo.setIndexingStage("COMPLETE");
            repo.setCurrentFile(null);
            repo.setFilesTotal(totalFiles);
            repo.setFilesProcessed(processedFiles);
            repo.setChunkCount(totalChunks);
            repo.setIndexedAt(Instant.now());
            repo.setErrorMessage(null);
            repo.setUpdatedAt(Instant.now());
            repoRepository.save(repo);

            log.info("Indexed {} files ({} chunks) for {}", processedFiles, totalChunks, fullName);
        });
    }

    @Transactional
    public void markFailed(UUID repoId, String message) {
        repoRepository.findById(repoId).ifPresent(repo -> {
            repo.setIndexStatus(IndexStatus.FAILED);
            repo.setIndexingStage("FAILED");
            repo.setErrorMessage(message != null && message.length() > 2000
                    ? message.substring(0, 2000)
                    : message);
            repo.setUpdatedAt(Instant.now());
            repoRepository.save(repo);
        });
    }
}
