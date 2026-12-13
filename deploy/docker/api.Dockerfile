# ==========================================
# Stage 1: Build application
# ==========================================

FROM node:22.23.2-bookworm-slim AS builder

WORKDIR /app

# Copy workspace dependency manifests
COPY package.json package-lock.json .npmrc ./

COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json

# Install reproducible dependencies
RUN npm ci

# Copy TypeScript configuration
COPY tsconfig.base.json ./

# Copy shared package
COPY packages/shared/tsconfig.json ./packages/shared/tsconfig.json
COPY packages/shared/src ./packages/shared/src

# Copy backend source
COPY apps/api/tsconfig.json ./apps/api/tsconfig.json
COPY apps/api/src ./apps/api/src

# Compile shared package and backend
RUN npm run build:shared && npm run build:api


# ==========================================
# Stage 2: Runtime dependencies
# ==========================================

FROM node:22.23.2-bookworm-slim AS dependencies

WORKDIR /app

COPY package.json package-lock.json .npmrc ./

COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json

RUN npm ci \
    --omit=dev \
    --workspace=@xie-library/api \
    --workspace=@xie-library/shared \
    --include-workspace-root=false \
    && npm cache clean --force


# ==========================================
# Stage 3: Final runtime image
# ==========================================

FROM node:22.23.2-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV API_PORT=3000
ENV TZ=Asia/Kolkata

# Copy runtime dependencies and manifests
COPY --from=dependencies --chown=node:node /app/ /app/

# Copy compiled application
COPY --from=builder --chown=node:node \
    /app/packages/shared/dist \
    ./packages/shared/dist

COPY --from=builder --chown=node:node \
    /app/apps/api/dist \
    ./apps/api/dist

# Verify the bounded integration-test execution dependency
RUN test -x /usr/bin/timeout && /usr/bin/timeout --version >/dev/null

# Run as an unprivileged user
USER node

EXPOSE 3000

CMD ["node", "apps/api/dist/server.js"]
