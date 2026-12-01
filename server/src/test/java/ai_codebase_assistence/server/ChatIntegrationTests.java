package ai_codebase_assistence.server;

import ai_codebase_assistence.server.entity.ChatMessage;
import ai_codebase_assistence.server.entity.IndexStatus;
import ai_codebase_assistence.server.entity.MessageRole;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.repository.ChatMessageRepository;
import ai_codebase_assistence.server.repository.ChatSessionRepository;
import ai_codebase_assistence.server.repository.RepoRepository;
import ai_codebase_assistence.server.security.AppUserPrincipal;
import ai_codebase_assistence.server.services.ai.CitationMapper;
import com.openai.errors.OpenAIException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.document.Document;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.context.WebApplicationContext;
import reactor.core.publisher.Flux;
import tools.jackson.databind.json.JsonMapper;
import jakarta.servlet.AsyncEvent;
import org.springframework.mock.web.MockAsyncContext;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

@SpringBootTest(properties = {
        "spring.config.import=",
        "spring.datasource.url=jdbc:h2:mem:chat;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop", "spring.ai.vectorstore.type=none",
        "OPENROUTER_API_KEY=sk-or-test-only", "GITHUB_CLIENT_ID=test-client",
        "GITHUB_CLIENT_SECRET=test-secret", "TOKEN_ENCRYPTOR_PASSWORD=test-only-password",
        "TOKEN_ENCRYPTOR_SALT=0011223344556677"
})
class ChatIntegrationTests {
    @Autowired WebApplicationContext context;
    @Autowired RepoRepository repositories;
    @Autowired ChatSessionRepository sessions;
    @Autowired ChatMessageRepository messages;
    @Autowired CitationMapper citations;
    @Autowired JsonMapper json;
    @MockitoBean VectorStore vectorStore;
    @MockitoBean ChatModel model;
    MockMvc mvc;
    MockHttpSession login;
    UUID userId;
    Repository repo;

    @BeforeEach
    void setup() {
        messages.deleteAll();
        sessions.deleteAll();
        repositories.deleteAll();
        userId = UUID.randomUUID();
        repo = repositories.save(Repository.builder().userId(userId).githubRepoId(1L)
                .owner("owner").name("repo").fullName("owner/repo").indexStatus(IndexStatus.READY).build());
        User user = User.builder().id(userId).githubId(123L).githubUsername("owner").build();
        AppUserPrincipal principal = new AppUserPrincipal(user, Map.of("id", 123L));
        login = new MockHttpSession();
        login.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "github")));
        mvc = webAppContextSetup(context).apply(springSecurity()).build();
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenReturn(List.of(new Document(
                "class Example { String value = \"100%\"; }",
                Map.of("filePath", "src/Example.java", "startLine", 1, "endLine", 3, "language", "java"))));
    }

    @Test
    void historyIncludesLatestPreviewsAndActivityTimesWithoutOtherUsersConversations() throws Exception {
        UUID first = createSession();
        UUID second = createSession();
        messages.save(ChatMessage.builder().sessionId(first).role(MessageRole.USER).content("First question")
                .createdAt(java.time.Instant.parse("2026-01-01T10:00:00Z")).build());
        messages.save(ChatMessage.builder().sessionId(first).role(MessageRole.ASSISTANT).content("Latest\n  answer preview")
                .createdAt(java.time.Instant.parse("2026-01-03T10:00:00Z")).build());
        messages.save(ChatMessage.builder().sessionId(second).role(MessageRole.USER).content("Second question")
                .createdAt(java.time.Instant.parse("2026-01-02T10:00:00Z")).build());
        var privateSession = sessions.save(ai_codebase_assistence.server.entity.ChatSession.builder()
                .repositoryId(repo.getId()).userId(UUID.randomUUID()).title("Private conversation").build());
        messages.save(ChatMessage.builder().sessionId(privateSession.getId()).role(MessageRole.USER)
                .content("Private message must not appear").build());

        mvc.perform(get("/api/chat/sessions").session(login).param("repositoryId", repo.getId().toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(first.toString()))
                .andExpect(jsonPath("$[0].lastMessagePreview").value("Latest answer preview"))
                .andExpect(jsonPath("$[0].lastMessageAt").value("2026-01-03T10:00:00Z"))
                .andExpect(jsonPath("$[1].lastMessagePreview").value("Second question"))
                .andExpect(content().string(not(containsString("Private message"))));
    }

    private UUID createSession() throws Exception {
        var result = mvc.perform(post("/api/chat/sessions").session(login).with(csrf())
                        .contentType("application/json").content("{\"repositoryId\":\"" + repo.getId() + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Chat with owner/repo"))
                .andExpect(jsonPath("$.createdAt").isNotEmpty()).andReturn();
        return UUID.fromString(json.readTree(result.getResponse().getContentAsString()).get("id").asText());
    }

    private static ChatResponse chunk(String text) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(text))));
    }

    @Test
    void sessionCreationListingAndEmptyHistoryPersistThroughJpa() throws Exception {
        UUID id = createSession();
        mvc.perform(get("/api/chat/sessions").session(login).param("repositoryId", repo.getId().toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(id.toString()));
        mvc.perform(get("/api/chat/sessions/" + id).session(login))
                .andExpect(status().isOk()).andExpect(content().json("[]"));
        assertEquals(userId, sessions.findById(id).orElseThrow().getUserId());
    }

    @Test
    void streamsVerbatimQuestionAndCodeThenPersistsReplyAndCitations() throws Exception {
        UUID id = createSession();
        when(model.stream(any(Prompt.class))).thenReturn(Flux.just(chunk("Hello "), chunk("world")));
        String question = "Explain {value} and 100%";
        var result = mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content(json.writeValueAsString(Map.of("content", question))))
                .andExpect(request().asyncStarted()).andReturn();
        result.getAsyncResult(10000);
        mvc.perform(asyncDispatch(result)).andExpect(status().isOk())
                .andExpect(content().string(containsString("event:user_message")))
                .andExpect(content().string(containsString("event:token")))
                .andExpect(content().string(containsString("event:assistant_message")))
                .andExpect(content().string(containsString("event:done")))
                .andExpect(content().string(not(containsString("event:error"))));
        var prompt = org.mockito.ArgumentCaptor.forClass(Prompt.class);
        verify(model).stream(prompt.capture());
        assertTrue(prompt.getValue().getContents().contains(question));
        assertTrue(prompt.getValue().getContents().contains("class Example {"));
        var search = org.mockito.ArgumentCaptor.forClass(SearchRequest.class);
        verify(vectorStore).similaritySearch(search.capture());
        assertTrue(search.getValue().getFilterExpression().toString().contains(repo.getId().toString()));
        var saved = messages.findBySessionIdOrderByCreatedAtAsc(id);
        assertEquals(List.of(MessageRole.USER, MessageRole.ASSISTANT), saved.stream().map(ChatMessage::getRole).toList());
        assertEquals("Hello world", saved.get(1).getContent());
        assertEquals("src/Example.java", citations.fromJson(saved.get(1).getCitations()).getFirst().filePath());
        mvc.perform(get("/api/chat/sessions/" + id).session(login)).andExpect(status().isOk())
                .andExpect(jsonPath("$[1].citations[0].startLine").value(1));
    }

    @Test
    void providerFailureIsRedactedAndDoesNotSavePartialAssistantReply() throws Exception {
        UUID id = createSession();
        when(model.stream(any(Prompt.class))).thenReturn(Flux.concat(Flux.just(chunk("partial")),
                Flux.error(new IllegalStateException("secret-provider-body"))));
        var result = mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(request().asyncStarted()).andReturn();
        result.getAsyncResult(10000);
        mvc.perform(asyncDispatch(result)).andExpect(status().isOk())
                .andExpect(content().string(containsString("event:error")))
                .andExpect(content().string(not(containsString("secret-provider-body"))))
                .andExpect(content().string(not(containsString("event:done"))));
        assertEquals(1, messages.count());
    }

    @Test
    void emptyProviderReplyIsAnErrorAndIsNotPersisted() throws Exception {
        UUID id = createSession();
        when(model.stream(any(Prompt.class))).thenReturn(Flux.just(chunk(" ")));
        var result = mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andReturn();
        result.getAsyncResult(10000);
        mvc.perform(asyncDispatch(result)).andExpect(content().string(containsString("event:error")));
        assertEquals(1, messages.count());
    }

    @Test
    void retrievalFailureReturnsGatewayErrorWithoutPersistingUserMessage() throws Exception {
        UUID id = createSession();
        when(vectorStore.similaritySearch(any(SearchRequest.class))).thenThrow(new OpenAIException("secret-provider-body"));
        mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(status().isBadGateway())
                .andExpect(content().string(not(containsString("secret-provider-body"))));
        assertEquals(0, messages.count());
        verifyNoInteractions(model);
    }

    @Test
    void foreignSessionsRepositoriesAndMissingSessionsAreHidden() throws Exception {
        UUID id = createSession();
        var session = sessions.findById(id).orElseThrow();
        session.setUserId(UUID.randomUUID());
        sessions.save(session);
        mvc.perform(get("/api/chat/sessions/" + id).session(login)).andExpect(status().isNotFound());
        mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/chat/sessions/" + UUID.randomUUID()).session(login)).andExpect(status().isNotFound());
        repo.setUserId(UUID.randomUUID());
        repositories.save(repo);
        mvc.perform(get("/api/chat/sessions").session(login).param("repositoryId", repo.getId().toString()))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/chat/sessions").session(login).with(csrf()).contentType("application/json")
                        .content("{\"repositoryId\":\"" + repo.getId() + "\"}"))
                .andExpect(status().isNotFound());
        session.setUserId(userId);
        sessions.save(session);
        mvc.perform(get("/api/chat/sessions/" + id).session(login)).andExpect(status().isNotFound());
        verifyNoInteractions(model);
    }

    @Test
    void unindexedRepositoriesRejectSessionCreationAndSending() throws Exception {
        UUID id = createSession();
        repo.setIndexStatus(IndexStatus.PENDING);
        repositories.save(repo);
        mvc.perform(post("/api/chat/sessions").session(login).with(csrf()).contentType("application/json")
                        .content("{\"repositoryId\":\"" + repo.getId() + "\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(status().isBadRequest());
        assertEquals(0, messages.count());
        verifyNoInteractions(model);
    }

    @Test
    void validationRejectsMalformedMissingAndOversizedDataAsBadRequests() throws Exception {
        for (String body : List.of("{}", "{", "{\"repositoryId\":\"invalid\"}",
                json.writeValueAsString(Map.of("repositoryId", repo.getId(), "title", "x".repeat(201))))) {
            mvc.perform(post("/api/chat/sessions").session(login).with(csrf())
                            .contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        UUID id = createSession();
        for (String body : List.of("{}", "{\"content\":null}", "{\"content\":\"  \"}")) {
            mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                            .contentType("application/json").content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/chat/sessions").session(login)).andExpect(status().isBadRequest());
        mvc.perform(get("/api/chat/sessions/not-a-uuid").session(login)).andExpect(status().isBadRequest());
        assertEquals(0, messages.count());
    }

    @Test
    void chatMutationsRequireAuthenticationAndCsrf() throws Exception {
        mvc.perform(get("/api/chat/sessions").param("repositoryId", repo.getId().toString()))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/chat/sessions").with(csrf()).contentType("application/json").content("{}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/chat/sessions").session(login).contentType("application/json").content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/chat/sessions/" + UUID.randomUUID() + "/messages").session(login)
                        .with(csrf().useInvalidToken()).contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(status().isForbidden());
        assertEquals(0, sessions.count());
    }

    @Test
    void generatedTitleFitsColumnAndExplicitTitleIsPreserved() throws Exception {
        repo.setFullName("a".repeat(100) + "/" + "b".repeat(100));
        repositories.save(repo);
        mvc.perform(post("/api/chat/sessions").session(login).with(csrf()).contentType("application/json")
                        .content(json.writeValueAsString(Map.of("repositoryId", repo.getId()))))
                .andExpect(status().isOk());
        assertEquals(200, sessions.findAll().getFirst().getTitle().length());
        mvc.perform(post("/api/chat/sessions").session(login).with(csrf()).contentType("application/json")
                        .content(json.writeValueAsString(Map.of("repositoryId", repo.getId(), "title", "Custom"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Custom"));
    }

    @Test
    void timeoutCancelsProviderSubscriptionWithoutSavingAssistant() throws Exception {
        UUID id = createSession();
        CountDownLatch subscribed = new CountDownLatch(1);
        CountDownLatch cancelled = new CountDownLatch(1);
        when(model.stream(any(Prompt.class))).thenReturn(Flux.<ChatResponse>never()
                .doOnSubscribe(subscription -> subscribed.countDown()).doOnCancel(cancelled::countDown));
        var result = mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(request().asyncStarted()).andReturn();
        assertTrue(subscribed.await(5, TimeUnit.SECONDS));
        MockAsyncContext async = (MockAsyncContext) result.getRequest().getAsyncContext();
        for (var listener : async.getListeners()) listener.onTimeout(new AsyncEvent(async));
        assertTrue(cancelled.await(5, TimeUnit.SECONDS));
        result.getAsyncResult(5000);
        mvc.perform(asyncDispatch(result)).andExpect(status().isOk());
        assertEquals(1, messages.count());
    }

    @Test
    void disconnectCancelsProviderSubscriptionWithoutSavingAssistant() throws Exception {
        UUID id = createSession();
        CountDownLatch subscribed = new CountDownLatch(1);
        CountDownLatch cancelled = new CountDownLatch(1);
        when(model.stream(any(Prompt.class))).thenReturn(Flux.<ChatResponse>never()
                .doOnSubscribe(subscription -> subscribed.countDown()).doOnCancel(cancelled::countDown));
        var result = mvc.perform(post("/api/chat/sessions/" + id + "/messages").session(login).with(csrf())
                        .contentType("application/json").content("{\"content\":\"question\"}"))
                .andExpect(request().asyncStarted()).andReturn();
        assertTrue(subscribed.await(5, TimeUnit.SECONDS));
        MockAsyncContext async = (MockAsyncContext) result.getRequest().getAsyncContext();
        // A completed servlet request must release upstream resources for every completion reason.
        for (var listener : async.getListeners()) listener.onComplete(new AsyncEvent(async));
        assertTrue(cancelled.await(5, TimeUnit.SECONDS));
        assertEquals(1, messages.count());
    }

    @Test
    void citationParserHandlesLegacyNullBlankAndMalformedValues() {
        for (String value : List.of("", " ", "null", "{", "{}")) {
            assertTrue(citations.fromJson(value).isEmpty());
        }
        assertTrue(citations.fromJson(null).isEmpty());
    }
}
