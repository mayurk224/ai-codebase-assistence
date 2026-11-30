package ai_codebase_assistence.server.controllers;

import ai_codebase_assistence.server.dto.IndexStatusResponse;
import ai_codebase_assistence.server.dto.RepositoryResponse;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.security.CurrentUser;
import ai_codebase_assistence.server.services.RepoService;
import ai_codebase_assistence.server.services.indexing.IndexingService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/repos")
@RequiredArgsConstructor
public class RepoController {
    private final RepoService repoService;
    private final CurrentUser currentUser;
    private final IndexingService indexingService;

    @GetMapping
    public List<RepositoryResponse> list(
            @RequestParam(name = "refresh", defaultValue = "true") boolean refresh) {
        UUID userId = currentUser.require().getId();
        if (refresh) {
            return repoService.syncAndListRepos(userId);
        }
        return repoService.listStored(userId);
    }

    @GetMapping("/{id}")
    public RepositoryResponse get(@PathVariable UUID id) {
        UUID userId = currentUser.require().getId();
        return repoService.toResponse(repoService.requireOwned(id, userId));
    }

    @GetMapping("/{id}/status")
    public IndexStatusResponse status(@PathVariable UUID id) {
        UUID userId = currentUser.require().getId();
        return repoService.status(id, userId);
    }

    @PostMapping("/{id}/index")
    public ResponseEntity<RepositoryResponse> index(@PathVariable UUID id) {
        UUID userId = currentUser.require().getId();
        Repository repo = indexingService.startIndexing(id, userId);
        RepositoryResponse response = repoService.toResponse(repo);
        try {
            indexingService.indexAsync(id, userId);
        } catch (TaskRejectedException exception) {
            indexingService.markFailed(id, "Indexing is busy. Please try again shortly.");
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        }
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
    }
}
