ARG CADDY_IMAGE=caddy:2.11.9-alpine
FROM ${CADDY_IMAGE}
RUN addgroup -g 10001 app && adduser -D -H -u 10001 -G app app \
    && mkdir -p /data/caddy /config/caddy && chown -R app:app /data /config
USER 10001:10001
