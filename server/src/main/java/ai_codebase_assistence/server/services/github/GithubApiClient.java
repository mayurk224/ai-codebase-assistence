package ai_codebase_assistence.server.services.github;

import ai_codebase_assistence.server.exceptions.GithubApiException;
import ai_codebase_assistence.server.exceptions.UnauthorizedException;
import lombok.RequiredArgsConstructor;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.util.UriComponentsBuilder;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

@Service
@RequiredArgsConstructor
public class GithubApiClient {
    private static final String API_BASE = "https://api.github.com";
    private static final ParameterizedTypeReference<List<Map<String, Object>>> LIST_MAP =
            new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<Map<String, Object>> MAP =
            new ParameterizedTypeReference<>() {};

    private final RestClient.Builder restClientBuilder;
    private final GithubRateLimiter rateLimiter;

    private RestClient client(String accessToken) {
        if (accessToken == null || accessToken.isBlank()) {
            throw new UnauthorizedException("GitHub access token is missing; sign in again");
        }
        // The injected builder is mutable; clone it so concurrent users cannot share credentials.
        return restClientBuilder.clone()
                .baseUrl(API_BASE)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .defaultHeader(HttpHeaders.ACCEPT, "application/vnd.github+json")
                .defaultHeader("X-GitHub-Api-Version", "2022-11-28")
                .defaultHeader(HttpHeaders.USER_AGENT, "aca")
                .build();
    }

    public List<Map<String, Object>> listUserRepos(String accessToken) {
        RestClient client = client(accessToken);
        List<Map<String, Object>> all = new ArrayList<>();
        for (int page = 1; ; page++) {
            int currentPage = page;
            List<Map<String, Object>> pageRepos = request(() -> client.get()
                    .uri(uriBuilder -> uriBuilder.path("/user/repos")
                            .queryParam("affiliation", "owner,collaborator,organization_member")
                            .queryParam("sort", "updated")
                            .queryParam("per_page", 100)
                            .queryParam("page", currentPage).build())
                    .retrieve().body(LIST_MAP));
            all.addAll(pageRepos);
            if (pageRepos.size() < 100) {
                return all;
            }
        }
    }

    public Map<String, Object> getRepoTree(String accessToken, String owner, String repo, String branch) {
        Map<String, Object> tree = request(() -> client(accessToken).get()
                .uri("/repos/{owner}/{repo}/git/trees/{branch}?recursive=1", owner, repo, branch)
                .retrieve().body(MAP));
        if (Boolean.TRUE.equals(tree.get("truncated"))) {
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned an incomplete repository tree");
        }
        if (!(tree.get("tree") instanceof List<?>)) {
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned an invalid repository tree");
        }
        return tree;
    }

    public String getFileContent(String accessToken, String owner, String repo, String path, String branch) {
        Map<String, Object> body = request(() -> client(accessToken).get()
                .uri(UriComponentsBuilder.fromUriString(API_BASE)
                        .pathSegment("repos", owner, repo, "contents")
                        .pathSegment(path.split("/", -1)).queryParam("ref", branch).build().encode().toUri())
                .retrieve().body(MAP));
        if (!"base64".equals(body.get("encoding")) || !(body.get("content") instanceof String content)) {
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned unsupported file content");
        }
        try {
            return new String(Base64.getDecoder().decode(content.replaceAll("\\s", "")), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException exception) {
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned invalid Base64 file content");
        }
    }

    private <T> T request(Supplier<T> action) {
        rateLimiter.pause();
        try {
            T result = action.get();
            if (result == null) {
                throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub returned an empty response");
            }
            return result;
        } catch (RestClientResponseException exception) {
            int status = exception.getStatusCode().value();
            if (status == 401) {
                throw new UnauthorizedException("GitHub authorization expired; sign in again");
            }
            if (status == 404) {
                throw new GithubApiException(HttpStatus.NOT_FOUND, "GitHub resource not found or inaccessible");
            }
            HttpHeaders headers = exception.getResponseHeaders();
            if (status == 429 || (status == 403 && headers != null
                    && ("0".equals(headers.getFirst("X-RateLimit-Remaining"))
                    || headers.containsHeader(HttpHeaders.RETRY_AFTER)))) {
                throw new GithubApiException(HttpStatus.SERVICE_UNAVAILABLE, "GitHub rate limit reached; try again later");
            }
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "GitHub request failed");
        } catch (RestClientException exception) {
            throw new GithubApiException(HttpStatus.BAD_GATEWAY, "Unable to read a response from GitHub");
        }
    }
}
