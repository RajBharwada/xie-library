FROM node:22.23.2-bookworm-slim AS dependencies

WORKDIR /app

COPY package.json package-lock.json .npmrc ./

COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json

RUN npm ci --include=dev --ignore-scripts \
    && npm cache clean --force

FROM node:22.23.2-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=development
ENV TZ=UTC

COPY --from=dependencies --chown=node:node /app/ /app/

COPY --chown=node:node db/scripts ./db/scripts
COPY --chown=node:node db/migrations ./db/migrations

USER node

ENTRYPOINT ["node", "db/scripts/migrate.js"]

CMD ["check"]
