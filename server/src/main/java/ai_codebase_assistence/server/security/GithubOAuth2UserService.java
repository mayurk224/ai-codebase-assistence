package ai_codebase_assistence.server.security;

import ai_codebase_assistence.server.entity.User;
import ai_codebase_assistence.server.services.UserService;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.oauth2.client.userinfo.DefaultOAuth2UserService;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class GithubOAuth2UserService
        implements OAuth2UserService<OAuth2UserRequest, OAuth2User> {

    private static final Logger logger = LoggerFactory.getLogger(GithubOAuth2UserService.class);

    private final UserService userService;
    private final DefaultOAuth2UserService delegate =
            new DefaultOAuth2UserService();

    @Override
    public OAuth2User loadUser(OAuth2UserRequest userRequest)
            throws OAuth2AuthenticationException {

        OAuth2User githubUser = delegate.loadUser(userRequest);

        String accessToken = userRequest.getAccessToken().getTokenValue();
        String scopes = String.join(" ", userRequest.getAccessToken().getScopes());
        try {
            User user = userService.upsertFromGitHub(githubUser.getAttributes(), accessToken, scopes);
            return new AppUserPrincipal(user, githubUser.getAttributes());
        } catch (RuntimeException exception) {
            logger.error("Unable to prepare GitHub account: {}", exception.getClass().getSimpleName());
            throw new OAuth2AuthenticationException(
                    new OAuth2Error("account_setup_failed"),
                    "Unable to prepare GitHub account", exception);
        }
    }
}

