package ai_codebase_assistence.server.security;

import ai_codebase_assistence.server.controllers.RepoController;
import ai_codebase_assistence.server.entity.Repository;
import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.exceptions.NotFoundException;
import ai_codebase_assistence.server.services.RepoService;
import ai_codebase_assistence.server.services.indexing.IndexingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.context.WebApplicationContext;

import java.util.Map;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

@SpringJUnitConfig({AuthFlowTests.Config.class, RepoIndexingWebTests.Config.class})
@WebAppConfiguration
@TestPropertySource(properties = {"app.frontend-url=http://localhost:3000", "app.cors.allowed-origins=http://localhost:3000"})
class RepoIndexingWebTests {
    @Configuration
    @Import(RepoController.class)
    static class Config {
        @Bean RepoService repoService() { return mock(RepoService.class); }
        @Bean IndexingService indexingService() { return mock(IndexingService.class); }
    }
    @Autowired WebApplicationContext context;
    @Autowired IndexingService indexing;
    MockMvc mvc;
    UUID userId = UUID.randomUUID();
    UUID repoId = UUID.randomUUID();
    String path;
    MockHttpSession session;

    @BeforeEach
    void setup() {
        reset(indexing);
        mvc = webAppContextSetup(context).apply(springSecurity()).build();
        path = "/api/repos/" + repoId + "/index";
        User user = User.builder().id(userId).githubId(123L).githubUsername("owner").build();
        AppUserPrincipal principal = new AppUserPrincipal(user, Map.of("id", 123L));
        session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "github")));
    }

    @Test
    void indexingRequiresAuthenticationAndSessionBoundCsrf() throws Exception {
        mvc.perform(post(path).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post(path).session(session)).andExpect(status().isForbidden());
        mvc.perform(post(path).session(session).with(csrf().useInvalidToken())).andExpect(status().isForbidden());
        verifyNoInteractions(indexing);
    }

    @Test
    void issuedTokenWorksWithRealHeaderAndRepositoryId() throws Exception {
        when(indexing.startIndexing(repoId, userId)).thenReturn(new Repository());
        var response = mvc.perform(get("/api/auth/csrf").session(session)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andReturn();
        var token = (org.springframework.security.web.csrf.CsrfToken) response.getRequest().getAttribute("_csrf");
        mvc.perform(post(path).session(session).header(token.getHeaderName(), token.getToken()))
                .andExpect(status().isAccepted());
        verify(indexing).startIndexing(repoId, userId);
        verify(indexing).indexAsync(repoId, userId);
    }

    @Test
    void invalidIdAndUnownedRepositoriesNeverScheduleWork() throws Exception {
        mvc.perform(post("/api/repos/not-a-uuid/index").session(session).with(csrf()))
                .andExpect(status().isBadRequest());
        when(indexing.startIndexing(repoId, userId)).thenThrow(new NotFoundException("Repository not found"));
        mvc.perform(post(path).session(session).with(csrf())).andExpect(status().isNotFound());
        verify(indexing, never()).indexAsync(any(), any());
    }

    @Test
    void saturatedExecutorRestoresFailedStateForRetry() throws Exception {
        when(indexing.startIndexing(repoId, userId)).thenReturn(new Repository());
        doThrow(new TaskRejectedException("full")).when(indexing).indexAsync(repoId, userId);
        mvc.perform(post(path).session(session).with(csrf())).andExpect(status().isServiceUnavailable());
        verify(indexing).markFailed(eq(repoId), anyString());
    }
}
