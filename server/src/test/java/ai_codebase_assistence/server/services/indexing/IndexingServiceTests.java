package ai_codebase_assistence.server.services.indexing;

import ai_codebase_assistence.server.entity.IndexStatus;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.exceptions.ConflictException;
import ai_codebase_assistence.server.exceptions.NotFoundException;
import ai_codebase_assistence.server.repository.RepoRepository;
import ai_codebase_assistence.server.services.UserService;
import ai_codebase_assistence.server.services.github.GithubApiClient;
import ai_codebase_assistence.server.services.github.GithubRateLimiter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class IndexingServiceTests {
    RepoRepository repos = mock(RepoRepository.class);
    UserService users = mock(UserService.class);
    GithubApiClient github = mock(GithubApiClient.class);
    CodeChunker chunker = mock(CodeChunker.class);
    VectorStore vectors = mock(VectorStore.class);
    GithubRateLimiter limiter = mock(GithubRateLimiter.class);
    IndexingService service = new IndexingService(repos, users, github, new CodeFileFilter(), chunker, limiter, vectors);
    UUID repoId = UUID.randomUUID();
    UUID userId = UUID.randomUUID();
    Repository repo;

    @BeforeEach
    void setup() {
        repo = Repository.builder().id(repoId).userId(userId).owner("owner").name("repo")
                .fullName("owner/repo").defaultBranch("feature/branch").build();
        ReflectionTestUtils.setField(service, "maxFileBytes", 102400L);
        when(repos.findOwnedForIndexing(repoId, userId)).thenReturn(Optional.of(repo));
        when(repos.findByIdAndUserId(repoId, userId)).thenReturn(Optional.of(repo));
        when(repos.findById(repoId)).thenReturn(Optional.of(repo));
        when(repos.save(any())).thenAnswer(call -> call.getArgument(0));
        User user = new User();
        when(users.requireById(userId)).thenReturn(user);
        when(users.decryptAccessToken(user)).thenReturn("token");
    }

    @Test
    void claimingJobChecksOwnershipAndRejectsDuplicates() {
        assertEquals(IndexStatus.INDEXING, service.startIndexing(repoId, userId).getIndexStatus());
        assertThrows(ConflictException.class, () -> service.startIndexing(repoId, userId));
        assertThrows(NotFoundException.class, () -> service.startIndexing(repoId, UUID.randomUUID()));
        verify(repos, times(1)).save(repo);
        verifyNoInteractions(github, vectors);
    }

    @Test
    void largeRepositoryIsFilteredIndexedInBoundedBatchesAndMarkedReady() {
        List<Map<String, Object>> entries = new ArrayList<>();
        for (int i = 0; i < 200; i++) entries.add(Map.of("type", "blob", "path", "src/file" + i + ".ts", "size", 100));
        entries.add(Map.of("type", "blob", "path", "node_modules/skip.ts", "size", 100));
        entries.add(Map.of("type", "blob", "path", "large.ts", "size", 200000));
        when(github.getRepoTree("token", "owner", "repo", "feature/branch")).thenReturn(Map.of("tree", entries));
        when(github.getFileContent(eq("token"), eq("owner"), eq("repo"), anyString(), eq("feature/branch"))).thenReturn("code");
        // One file can itself produce more than a batch of chunks.
        List<Document> chunks = java.util.stream.IntStream.range(0, 70).mapToObj(i -> new Document("chunk" + i)).toList();
        when(chunker.chunkFile(eq(repoId.toString()), anyString(), eq("code"))).thenReturn(chunks);
        List<Integer> batches = new ArrayList<>();
        doAnswer(call -> { List<Document> batch = call.getArgument(0); batches.add(batch.size()); return null; }).when(vectors).add(anyList());

        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);

        assertEquals(IndexStatus.READY, repo.getIndexStatus());
        assertEquals(200, repo.getFilesTotal());
        assertEquals(200, repo.getFilesProcessed());
        assertEquals(14000, repo.getChunkCount());
        assertNotNull(repo.getIndexedAt());
        assertEquals(14000, batches.stream().mapToInt(Integer::intValue).sum());
        assertTrue(batches.stream().allMatch(size -> size > 0 && size <= 32));
        verify(github, times(200)).getFileContent(eq("token"), eq("owner"), eq("repo"), anyString(), eq("feature/branch"));
    }

    @Test
    void filePermissionFailureNeverMarksIncompleteIndexReady() {
        singleFile();
        when(github.getFileContent(anyString(), anyString(), anyString(), anyString(), anyString()))
                .thenThrow(new RuntimeException("private upstream detail"));
        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);
        assertEquals(IndexStatus.FAILED, repo.getIndexStatus());
        assertFalse(repo.getErrorMessage().contains("private upstream"));
        assertNull(repo.getIndexedAt());
        verify(vectors, never()).add(anyList());
    }

    @Test
    void embeddingOutageFailsJobAndAllowsRestart() {
        singleFile();
        when(github.getFileContent(anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn("code");
        when(chunker.chunkFile(anyString(), anyString(), anyString())).thenReturn(List.of(new Document("code")));
        doThrow(new RuntimeException("network interruption")).when(vectors).add(anyList());
        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);
        assertEquals(IndexStatus.FAILED, repo.getIndexStatus());
        service.startIndexing(repoId, userId);
        assertEquals(IndexStatus.INDEXING, repo.getIndexStatus());
        assertEquals(0, repo.getFilesProcessed());
        assertNull(repo.getErrorMessage());
    }

    @Test
    void openRouterCreditFailureIsActionableAndDoesNotExposeProviderDetails() {
        singleFile();
        when(github.getFileContent(anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn("code");
        when(chunker.chunkFile(anyString(), anyString(), anyString())).thenReturn(List.of(new Document("code")));
        var failure = mock(com.openai.errors.OpenAIServiceException.class);
        when(failure.statusCode()).thenReturn(402);
        when(failure.getMessage()).thenReturn("private prompt and secret key");
        doThrow(failure).when(vectors).add(anyList());

        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);

        assertEquals(IndexStatus.FAILED, repo.getIndexStatus());
        assertTrue(repo.getErrorMessage().contains("OpenRouter credits"));
        assertFalse(repo.getErrorMessage().contains("secret"));
        assertNull(repo.getIndexedAt());
    }

    @Test
    void reportsTheCurrentFileAndStagesUntilTheIndexIsSaved() {
        singleFile();
        List<String> stages = new ArrayList<>();
        when(repos.save(any())).thenAnswer(call -> {
            Repository saved = call.getArgument(0);
            stages.add(saved.getIndexingStage());
            return saved;
        });
        when(github.getFileContent(anyString(), anyString(), anyString(), anyString(), anyString()))
                .thenAnswer(call -> {
                    assertEquals("PROCESSING", repo.getIndexingStage());
                    assertEquals(call.getArgument(3), repo.getCurrentFile());
                    assertEquals(0, repo.getFilesProcessed());
                    return "code";
                });
        when(chunker.chunkFile(anyString(), anyString(), anyString())).thenReturn(List.of(new Document("code")));
        doAnswer(call -> {
            assertEquals("FINALIZING", repo.getIndexingStage());
            assertEquals(IndexStatus.INDEXING, repo.getIndexStatus());
            assertEquals(1, repo.getFilesProcessed());
            assertNull(repo.getCurrentFile());
            return null;
        }).when(vectors).add(anyList());

        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);

        assertEquals(List.of("DISCOVERING", "PROCESSING", "PROCESSING", "PROCESSING", "FINALIZING", "COMPLETE"), stages);
        assertEquals("COMPLETE", repo.getIndexingStage());
        assertNull(repo.getCurrentFile());
    }

    @Test
    void emptyRepositoryCompletesWithoutDividingByZeroOrWritingEmbeddings() {
        when(github.getRepoTree(anyString(), anyString(), anyString(), anyString())).thenReturn(Map.of("tree", List.of()));
        service.startIndexing(repoId, userId);
        service.indexAsync(repoId, userId);
        assertEquals(IndexStatus.READY, repo.getIndexStatus());
        assertEquals("COMPLETE", repo.getIndexingStage());
        assertEquals(0, repo.getFilesTotal());
        assertEquals(0, repo.getFilesProcessed());
        verify(vectors, never()).add(anyList());
    }

    void singleFile() {
        when(github.getRepoTree(anyString(), anyString(), anyString(), anyString()))
                .thenReturn(Map.of("tree", List.of(Map.of("type", "blob", "path", "src/app.ts", "size", 100))));
    }
}
