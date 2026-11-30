package ai_codebase_assistence.server.dto;

public record CitationDto(
        String filePath,
                          Integer startLine,
                          Integer endLine,
                          String language) {


}
