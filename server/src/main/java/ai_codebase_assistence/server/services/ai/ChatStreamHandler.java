package ai_codebase_assistence.server.services.ai;

import ai_codebase_assistence.server.dto.ChatMessageResponse;
import ai_codebase_assistence.server.dto.CitationDto;
import ai_codebase_assistence.server.entity.ChatMessage;
import ai_codebase_assistence.server.entity.MessageRole;
import ai_codebase_assistence.server.repository.ChatMessageRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import reactor.core.Disposable;
import reactor.core.Disposables;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@RequiredArgsConstructor
@Slf4j
public class ChatStreamHandler {
    private final ChatModel chatModel;
    private final ChatMessageRepository chatMessageRepository;
    private final CitationMapper citationMapper;

    public SseEmitter stream(UUID sessionId, ChatMessageResponse savedUserMessage,
                             List<CitationDto> citations, String systemPrompt, String userPrompt) {
        SseEmitter emitter = new SseEmitter(RagSettings.STREAM_TIMEOUT_MS);
        Disposable.Swap subscription = Disposables.swap();
        AtomicBoolean stopped = new AtomicBoolean();
        Runnable cancel = () -> {
            stopped.set(true);
            subscription.dispose();
        };
        emitter.onCompletion(cancel);
        emitter.onError(error -> cancel.run());
        emitter.onTimeout(() -> {
            cancel.run();
            emitter.complete();
        });

        StringBuilder reply = new StringBuilder();
        try {
            emitter.send(SseEmitter.event().name("user_message").data(savedUserMessage));
            // Concrete messages preserve braces in source code and questions verbatim.
            Prompt prompt = new Prompt(List.of(new SystemMessage(systemPrompt), new UserMessage(userPrompt)));
            subscription.update(Flux.defer(() -> chatModel.stream(prompt))
                    .subscribeOn(Schedulers.boundedElastic())
                    // SSE writes and JPA saves block; keep them off provider event-loop threads.
                    .publishOn(Schedulers.boundedElastic())
                    .subscribe(response -> {
                        if (stopped.get() || response.getResult() == null
                                || response.getResult().getOutput() == null) return;
                        String token = response.getResult().getOutput().getText();
                        if (token == null || token.isEmpty()) return;
                        try {
                            emitter.send(SseEmitter.event().name("token")
                                    .data(token, MediaType.APPLICATION_JSON));
                            reply.append(token);
                        } catch (IOException | IllegalStateException error) {
                            cancel.run();
                            // A write failure is completed by the servlet container.
                        }
                    }, error -> {
                        if (!stopped.getAndSet(true)) fail(emitter, error);
                        subscription.dispose();
                    }, () -> {
                        if (!stopped.getAndSet(true)) completeStream(emitter, sessionId, reply, citations);
                        subscription.dispose();
                    }));
        } catch (IOException | IllegalStateException error) {
            cancel.run();
        } catch (RuntimeException error) {
            cancel.run();
            fail(emitter, error);
        }
        return emitter;
    }

    private void completeStream(SseEmitter emitter, UUID sessionId, StringBuilder reply,
                                List<CitationDto> citations) {
        if (reply.toString().isBlank()) {
            fail(emitter, new IllegalStateException("Empty model response"));
            return;
        }
        try {
            ChatMessage assistant = chatMessageRepository.save(ChatMessage.builder()
                    .sessionId(sessionId)
                    .role(MessageRole.ASSISTANT)
                    .content(reply.toString())
                    .citations(citationMapper.toJson(citations))
                    .build());
            emitter.send(SseEmitter.event().name("assistant_message").data(new ChatMessageResponse(
                    assistant.getId(), assistant.getRole(), assistant.getContent(),
                    citationMapper.fromJson(assistant.getCitations()), assistant.getCreatedAt())));
            emitter.send(SseEmitter.event().name("done").data("[DONE]"));
            emitter.complete();
        } catch (IOException | UncheckedIOException error) {
            // The servlet container owns completion after a transport failure.
        } catch (RuntimeException error) {
            fail(emitter, error);
        }
    }

    private void fail(SseEmitter emitter, Throwable error) {
        // Provider exceptions can contain credentials, prompts, and generated content.
        log.warn("Chat stream failed errorType={}", error.getClass().getSimpleName());
        String message = OpenRouterErrors.isOpenRouterFailure(error)
                ? OpenRouterErrors.message(error) : "Unable to complete the chat reply. Please try again.";
        try {
            emitter.send(SseEmitter.event().name("error").data(message));
            emitter.complete();
        } catch (IOException | IllegalStateException ignored) {
            // The client has disconnected; no further events can be delivered.
        }
    }
}
