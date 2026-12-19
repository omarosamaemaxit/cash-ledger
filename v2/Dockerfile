FROM node:22-bookworm-slim
WORKDIR /app
RUN install -d -o node -g node -m 0700 /data && touch /data/.volume-initialized && chown node:node /data/.volume-initialized
COPY --chown=node:node v2/package.json v2/package-lock.json ./v2/
RUN cd v2 && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# The whole directory, not a list of names: a module added to src/ must never be missing from the
# image again (2.5.0 shipped without src/webapp.mjs and the container could not start).
COPY --chown=node:node src/ ./src/
COPY --chown=node:node v2/*.mjs ./v2/
COPY --chown=node:node v2/migrations/ ./v2/migrations/
# The browser build of the same app, built in app/web and committed with the release, so the image
# needs no bundler and the build never depends on npm reachable from the host.
COPY --chown=node:node app/web/dist ./web/dist
USER node
CMD ["node","v2/server.mjs"]
