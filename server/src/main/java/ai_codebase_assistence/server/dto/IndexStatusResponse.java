package ai_codebase_assistence.server.dto;

import ai_codebase_assistence.server.entity.IndexStatus;

import java.time.Instant;
import java.util.UUID;

public record IndexStatusResponse(
        UUID repositoryId,
        IndexStatus indexStatus,
        int filesTotal,
        int filesProcessed,
        int chunkCount,
        Instant indexedAt,
        String errorMessage,
        String currentFile,
        String indexingStage
) {
}
