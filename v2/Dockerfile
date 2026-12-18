FROM node:22-bookworm-slim
WORKDIR /app
RUN install -d -o node -g node -m 0700 /data && touch /data/.volume-initialized && chown node:node /data/.volume-initialized
COPY --chown=node:node v2/package.json v2/package-lock.json ./v2/
RUN cd v2 && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node src/state.mjs src/http.mjs src/login-guard.mjs src/ledger-primitives.mjs src/health.mjs src/privacy.mjs ./src/
COPY --chown=node:node v2/*.mjs ./v2/
COPY --chown=node:node v2/migrations/ ./v2/migrations/
USER node
CMD ["node","v2/server.mjs"]
