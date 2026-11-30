package ai_codebase_assistence.server;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(properties = {
		"spring.config.import=",
		"spring.datasource.url=jdbc:h2:mem:application;DB_CLOSE_DELAY=-1",
		"spring.datasource.driver-class-name=org.h2.Driver",
		"spring.datasource.username=sa",
		"spring.datasource.password=",
		"spring.jpa.hibernate.ddl-auto=create-drop",
		"spring.ai.vectorstore.type=none",
		"OPENROUTER_API_KEY=sk-or-test-only",
		"GITHUB_CLIENT_ID=test-client",
		"GITHUB_CLIENT_SECRET=test-secret",
		"TOKEN_ENCRYPTOR_PASSWORD=test-only-password",
		"TOKEN_ENCRYPTOR_SALT=0011223344556677"
})
class ServerApplicationTests {
	@MockitoBean
	VectorStore vectorStore;

	@Test
	void contextLoads() {
	}

}
