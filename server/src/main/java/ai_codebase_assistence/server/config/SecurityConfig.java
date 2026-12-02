package ai_codebase_assistence.server.config;

import ai_codebase_assistence.server.security.GithubOAuth2UserService;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.*;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;


@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private static final Logger logger = LoggerFactory.getLogger(SecurityConfig.class);

    private final GithubOAuth2UserService githubOAuth2UserService;

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            AuthenticationSuccessHandler oauth2SuccessHandler,
            AuthenticationFailureHandler oauth2FailureHandler
    ) throws Exception {

        http
                .cors(Customizer.withDefaults())
                // Enable session-bound CSRF validation for indexing and chat mutations.
                // Other existing POST endpoints retain their current contract.
                .csrf(csrf -> csrf.requireCsrfProtectionMatcher(new OrRequestMatcher(
                        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, "/api/repos/{id}/index"),
                        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, "/api/chat/**"))))
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.IF_REQUIRED)
                )
                .authorizeHttpRequests(auth -> auth
                        // The production management port is private. Expose only
                        // probes and metrics, never environment/config endpoints.
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/prometheus").permitAll()
                        .requestMatchers("/actuator/**").denyAll()
                        .requestMatchers(
                                "/api/auth/login-url",
                                "/oauth2/**",
                                "/login/oauth2/**",
                                "/error"
                        ).permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().permitAll()
                )
                .exceptionHandling(exceptions -> exceptions
                        // The default entry point answers an unauthenticated API
                        // call with a 302 to the OAuth2 authorize endpoint. A
                        // browser fetch follows that hop to github.com, which has
                        // no CORS headers, so the client only ever sees an opaque
                        // "Failed to fetch" and cannot tell "signed out" apart
                        // from "network down". API callers get a real 401.
                        .defaultAuthenticationEntryPointFor(
                                (request, response, exception) -> {
                                    logger.debug("Unauthenticated API request: {} {}", request.getMethod(), request.getRequestURI());
                                    new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)
                                            .commence(request, response, exception);
                                },
                                PathPatternRequestMatcher.withDefaults().matcher("/api/**")
                        )
                )
                .oauth2Login(oauth -> oauth
                        .userInfoEndpoint(userInfo ->
                                userInfo.userService(githubOAuth2UserService)
                        )
                        .successHandler(oauth2SuccessHandler)
                        .failureHandler(oauth2FailureHandler)
                )
                .logout(logout -> logout
                        .logoutUrl("/api/auth/logout")
                        .logoutSuccessHandler((request, response, authentication) -> {
                            logger.info("Session logout completed");
                            response.setStatus(HttpStatus.NO_CONTENT.value());
                        })
                        .invalidateHttpSession(true)
                        .clearAuthentication(true)
                        .deleteCookies("ACA_SESSION")
                );

        return http.build();
    }

    @Bean
    AuthenticationSuccessHandler oauth2SuccessHandler(
            @Value("${app.frontend-url}") String frontendUrl
    ) {
        SimpleUrlAuthenticationSuccessHandler handler =
                new SimpleUrlAuthenticationSuccessHandler();

        handler.setDefaultTargetUrl(frontendUrl + "/auth/callback");
        handler.setAlwaysUseDefaultTargetUrl(true);
        return (request, response, authentication) -> {
            logger.info("GitHub sign-in completed; redirecting to frontend callback");
            handler.onAuthenticationSuccess(request, response, authentication);
        };
    }

    @Bean
    AuthenticationFailureHandler oauth2FailureHandler(
            @Value("${app.frontend-url}") String frontendUrl
    ) {
        SimpleUrlAuthenticationFailureHandler handler =
                new SimpleUrlAuthenticationFailureHandler();

        handler.setDefaultFailureUrl(frontendUrl + "/login?error=oauth_failed");
        return (request, response, exception) -> {
            // Exception messages can include provider response data. Log only
            // the failure type, never tokens, session IDs, or user attributes.
            logger.warn("GitHub sign-in failed: {}", exception.getClass().getSimpleName());
            handler.onAuthenticationFailure(request, response, exception);
        };
    }
}
