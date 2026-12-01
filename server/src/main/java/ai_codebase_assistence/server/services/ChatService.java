package ai_codebase_assistence.server.services;

import ai_codebase_assistence.server.dto.ChatMessageResponse;
import ai_codebase_assistence.server.dto.ChatSessionResponse;
import ai_codebase_assistence.server.dto.CreateChatSessionRequest;
import ai_codebase_assistence.server.entity.*;
import ai_codebase_assistence.server.exceptions.BadRequestException;
import ai_codebase_assistence.server.exceptions.NotFoundException;
import ai_codebase_assistence.server.repository.ChatMessageRepository;
import ai_codebase_assistence.server.repository.ChatSessionRepository;
import ai_codebase_assistence.server.services.ai.ChatPromptBuilder;
import ai_codebase_assistence.server.services.ai.ChatStreamHandler;
import ai_codebase_assistence.server.services.ai.CitationMapper;
import ai_codebase_assistence.server.services.ai.CodeContextRetriever;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Comparator;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ChatService {

    private final ChatSessionRepository chatSessionRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final RepoService repoService;
    private final CodeContextRetriever codeContextRetriever;
    private final ChatPromptBuilder chatPromptBuilder;
    private final ChatStreamHandler chatStreamHandler;
    private final CitationMapper citationMapper;

    @Transactional
    public ChatSessionResponse createSession(UUID userId, CreateChatSessionRequest request) {
        Repository repo = repoService.requireOwned(request.repositoryId(), userId);
        if (repo.getIndexStatus() != IndexStatus.READY) {
            throw new BadRequestException("Repository must be indexed before chatting");
        }

        String title = request.title() != null && !request.title().isBlank()
                ? request.title()
                : "Chat with " + repo.getFullName();
        // GitHub owner/repository names can exceed the title column together.
        if (title.length() > 200) {
            if (request.title() != null && !request.title().isBlank()) {
                throw new BadRequestException("Chat title must be at most 200 characters");
            }
            title = title.substring(0, 200);
        }

        ChatSession session = ChatSession.builder()
                .userId(userId)
                .repositoryId(repo.getId())
                .title(title)
                .build();

        session = chatSessionRepository.save(session);
        return toSessionResponse(session);
    }

    @Transactional(readOnly = true)
    public List<ChatSessionResponse> listSessions(UUID userId, UUID repositoryId) {
        repoService.requireOwned(repositoryId, userId);
        var sessions = chatSessionRepository.findByUserIdAndRepositoryIdOrderByCreatedAtDesc(userId, repositoryId);
        if (sessions.isEmpty()) return List.of();
        // Fetch one latest row per conversation in one query, rather than loading
        // every transcript just to render the history sidebar.
        var latest = chatMessageRepository.findLatestBySessionIds(sessions.stream().map(ChatSession::getId).toList())
                .stream().collect(Collectors.toMap(ChatMessage::getSessionId, Function.identity(),
                        (first, second) -> first.getId().compareTo(second.getId()) > 0 ? first : second));
        return sessions.stream().map(session -> toSessionResponse(session, latest.get(session.getId())))
                .sorted(Comparator.comparing((ChatSessionResponse response) ->
                        response.lastMessageAt() != null ? response.lastMessageAt() : response.createdAt()).reversed())
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ChatMessageResponse> getMessages(UUID userId, UUID sessionId) {
        ChatSession session = requireSession(userId, sessionId);
        return chatMessageRepository.findBySessionIdOrderByCreatedAtAsc(session.getId()).stream()
                .map(this::toMessageResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public ChatSession requireSession(UUID userId, UUID sessionId) {
        ChatSession session = chatSessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new NotFoundException("Chat session not found"));
        repoService.requireOwned(session.getRepositoryId(), userId);
        return session;
    }

    public SseEmitter streamReply(UUID userId, UUID sessionId, String userContent) {
        if (userContent == null || userContent.isBlank()) {
            throw new BadRequestException("Message content must not be blank");
        }
        ChatSession session = requireSession(userId, sessionId);
        Repository repo = repoService.requireOwned(session.getRepositoryId(), userId);
        if (repo.getIndexStatus() != IndexStatus.READY) {
            throw new BadRequestException("Repository is not ready for chat");
        }

        // Retrieval failures must not leave behind a message for a stream that never started.
        var retrievedContext = codeContextRetriever.retrieve(repo.getId(), userContent);
        String systemPrompt = chatPromptBuilder.systemPrompt(repo.getFullName());
        String userPrompt = chatPromptBuilder.userPrompt(retrievedContext.contextText(), userContent);

        ChatMessage userMessage = chatMessageRepository.save(ChatMessage.builder()
                .sessionId(session.getId())
                .role(MessageRole.USER)
                .content(userContent)
                .build());

        return chatStreamHandler.stream(session.getId(), toMessageResponse(userMessage),
                retrievedContext.citations(), systemPrompt, userPrompt);
    }

    private ChatSessionResponse toSessionResponse(ChatSession session) {
        return toSessionResponse(session, null);
    }

    private ChatSessionResponse toSessionResponse(ChatSession session, ChatMessage latest) {
        String preview = latest == null ? null : latest.getContent().replaceAll("\\s+", " ").strip();
        if (preview != null && preview.length() > 160) preview = preview.substring(0, 160);
        return new ChatSessionResponse(session.getId(), session.getRepositoryId(),
                session.getTitle(), session.getCreatedAt(), preview, latest == null ? null : latest.getCreatedAt());
    }

    private ChatMessageResponse toMessageResponse(ChatMessage message) {
        return new ChatMessageResponse(message.getId(), message.getRole(), message.getContent(),
                citationMapper.fromJson(message.getCitations()), message.getCreatedAt());
    }
}
