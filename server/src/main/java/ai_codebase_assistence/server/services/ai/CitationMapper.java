
package ai_codebase_assistence.server.services.ai;

import ai_codebase_assistence.server.dto.CitationDto;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.ai.document.Document;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public class CitationMapper {

    private final JsonMapper jsonMapper;

    CitationDto fromDocument(Document document) {
        var meta = document.getMetadata();

        return new CitationDto(
                stringVal(meta.get("filePath")),
                intVal(meta.get("startLine")),
                intVal(meta.get("endLine")),
                stringVal(meta.get("language"))
        );
    }

    public String toJson(List<CitationDto> citations) {
        try {
            return jsonMapper.writeValueAsString(citations);
        } catch (JacksonException e) {
            throw new IllegalStateException("Unable to serialize chat citations", e);
        }
    }

    public List<CitationDto> fromJson(String citations) {
        if (citations == null || citations.isBlank()) {
            return List.of();
        }
        try {
            var type = jsonMapper.getTypeFactory().constructCollectionType(List.class, CitationDto.class);
            List<CitationDto> result = jsonMapper.readValue(citations, type);
            return result == null ? List.of() : result;
        } catch (JacksonException e) {
            return List.of();
        }
    }

    private static String stringVal(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static Integer intVal(Object value) {
        if (value instanceof Number number) {
            return number.intValue();
        }

        if (value == null) {
            return null;
        }

        try {
            return Integer.parseInt(String.valueOf(value));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
