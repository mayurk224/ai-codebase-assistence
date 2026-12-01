package ai_codebase_assistence.server.repository;

import ai_codebase_assistence.server.entity.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, UUID> {
    List<ChatMessage> findBySessionIdOrderByCreatedAtAsc(UUID sessionId);
    @Query("""
            select message from ChatMessage message
            where message.sessionId in :sessionIds
              and message.createdAt = (
                  select max(latest.createdAt) from ChatMessage latest
                  where latest.sessionId = message.sessionId
              )
            """)
    List<ChatMessage> findLatestBySessionIds(@Param("sessionIds") List<UUID> sessionIds);
}
