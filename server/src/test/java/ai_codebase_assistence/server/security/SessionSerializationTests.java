package ai_codebase_assistence.server.security;

import ai_codebase_assistence.server.entity.User;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import java.io.*;
import java.util.Map;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class SessionSerializationTests {
    @Test
    void securityContextCanRoundTripThroughJdbcSessionStorage() throws Exception {
        UUID id = UUID.randomUUID();
        AppUserPrincipal principal = new AppUserPrincipal(User.builder()
                .id(id).githubId(42L).githubUsername("test").displayName("Test")
                .accessToken("encrypted-test-token").build(), Map.of("id", 42L, "login", "test"));
        var context = new SecurityContextImpl(UsernamePasswordAuthenticationToken.authenticated(
                principal, null, principal.getAuthorities()));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bytes)) { out.writeObject(context); }
        try (ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(bytes.toByteArray()))) {
            var restored = (SecurityContextImpl) in.readObject();
            var user = (AppUserPrincipal) restored.getAuthentication().getPrincipal();
            assertEquals(id, user.getId());
            assertEquals("test", user.getAttributes().get("login"));
            assertTrue(restored.getAuthentication().isAuthenticated());
        }
    }
}
