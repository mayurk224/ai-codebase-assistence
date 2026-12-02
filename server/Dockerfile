# syntax=docker/dockerfile:1.7
ARG JAVA_BUILD_IMAGE=eclipse-temurin:25-jdk-noble
ARG JAVA_RUNTIME_IMAGE=eclipse-temurin:25-jre-noble
FROM ${JAVA_BUILD_IMAGE} AS dependencies
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip && rm -rf /var/lib/apt/lists/*
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN sed -i 's/\r$//' mvnw && chmod +x mvnw
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -ntp dependency:go-offline

FROM dependencies AS build
COPY src src
# Unit and provider-contract tests run without live credentials or provider billing.
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -ntp verify

FROM ${JAVA_RUNTIME_IMAGE} AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home app
COPY --from=build --chown=app:app /build/target/server-*.jar /app/server.jar
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=65 -XX:+ExitOnOutOfMemoryError -Djava.io.tmpdir=/tmp"
USER 10001:10001
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 CMD ["curl", "--fail", "--silent", "--max-time", "4", "http://127.0.0.1:8081/actuator/health/readiness"]
ENTRYPOINT ["java", "-jar", "/app/server.jar"]
