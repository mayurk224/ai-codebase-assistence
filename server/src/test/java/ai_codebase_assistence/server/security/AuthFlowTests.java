package ai_codebase_assistence.server.security;

import ai_codebase_assistence.server.config.CorsConfig;
import ai_codebase_assistence.server.config.SecurityConfig;
import ai_codebase_assistence.server.controllers.AuthController;
import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.exceptions.GlobalExceptionHandler;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

@SpringJUnitConfig(AuthFlowTests.Config.class)
@WebAppConfiguration
@TestPropertySource(properties = {
        "app.frontend-url=http://localhost:3000",
        "app.cors.allowed-origins=http://localhost:3000"
})
class AuthFlowTests {
    @Configuration
    @EnableWebMvc
    @Import({SecurityConfig.class, CorsConfig.class, AuthController.class,
            CurrentUser.class, GlobalExceptionHandler.class})
    static class Config {
        @Bean
        GithubOAuth2UserService githubOAuth2UserService() {
            return mock(GithubOAuth2UserService.class);
        }

        @Bean
        ClientRegistrationRepository registrations() {
            return new InMemoryClientRegistrationRepository(ClientRegistration.withRegistrationId("github")
                    .clientId("test-client").clientSecret("test-secret")
                    .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                    .redirectUri("http://localhost:3000/login/oauth2/code/github")
                    .authorizationUri("https://github.com/login/oauth/authorize")
                    .tokenUri("https://github.com/login/oauth/access_token")
                    .userInfoUri("https://api.github.com/user").userNameAttributeName("id")
                    .build());
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired AuthenticationSuccessHandler oauth2SuccessHandler;
    @Autowired AuthenticationFailureHandler oauth2FailureHandler;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = webAppContextSetup(context).apply(springSecurity()).build();
    }

    private OAuth2AuthenticationToken authentication(String role) {
        User user = User.builder().id(UUID.randomUUID()).githubId(123L)
                .githubUsername("octocat").displayName("Dashboard User")
                .accessToken("encrypted-private-token").build();
        AppUserPrincipal principal = new AppUserPrincipal(user, Map.of("id", 123L, "login", "octocat"));
        return new OAuth2AuthenticationToken(principal, AuthorityUtils.createAuthorityList(role), "github");
    }

    private MockHttpSession session(String role) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(authentication(role)));
        return session;
    }

    @Test
    void missingAndExpiredSessionsReturn401WithoutOAuthRedirects() throws Exception {
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized())
                .andExpect(header().doesNotExist("Location"));
        mvc.perform(get("/api/auth/me").cookie(new jakarta.servlet.http.Cookie("ACA_SESSION", "expired")))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").cookie(new jakarta.servlet.http.Cookie("acs_auth_cookie", "1")))
                .andExpect(status().isUnauthorized());
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_USER", "ROLE_ADMIN"})
    void authenticatedSessionsPersistAndReturnOnlyPublicProfileFields(String role) throws Exception {
        MockHttpSession session = session(role);
        for (int request = 0; request < 2; request++) {
            mvc.perform(get("/api/auth/me").session(session))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.githubUsername").value("octocat"))
                    .andExpect(jsonPath("$.accessToken").doesNotExist());
        }
    }

    @Test
    void logoutInvalidatesTheSessionAndDeletesTheBackendCookie() throws Exception {
        MockHttpSession session = session("ROLE_USER");
        mvc.perform(post("/api/auth/logout").session(session))
                .andExpect(status().isNoContent())
                .andExpect(cookie().maxAge("ACA_SESSION", 0));
        assertTrue(session.isInvalid());
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void allowedFrontendCanSendSessionCredentials() throws Exception {
        mvc.perform(options("/api/auth/me").header("Origin", "http://localhost:3000")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"))
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"));
    }

    @Test
    void oauthHandlersRedirectToFrontendOnSuccessAndFailure() throws Exception {
        MockHttpServletResponse success = new MockHttpServletResponse();
        oauth2SuccessHandler.onAuthenticationSuccess(new MockHttpServletRequest(), success, authentication("ROLE_USER"));
        assertEquals("http://localhost:3000/auth/callback", success.getRedirectedUrl());
        MockHttpServletResponse failure = new MockHttpServletResponse();
        oauth2FailureHandler.onAuthenticationFailure(new MockHttpServletRequest(), failure,
                new BadCredentialsException("test failure"));
        assertEquals("http://localhost:3000/login?error=oauth_failed", failure.getRedirectedUrl());
    }
}
