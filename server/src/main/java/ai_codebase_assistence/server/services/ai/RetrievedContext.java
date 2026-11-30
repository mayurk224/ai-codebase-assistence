package ai_codebase_assistence.server.services.ai;

import ai_codebase_assistence.server.dto.CitationDto;

import java.util.List;

public record RetrievedContext(
        List<CitationDto> citations,
        String contextText
) {
}
