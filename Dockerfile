# syntax=docker/dockerfile:1.7
# Production image for the QueueLess API (NestJS + Prisma + Socket.IO).
# Build context is the repository root (workspace packages are required).

ARG RENDER_GIT_COMMIT

FROM node:24-bookworm-slim AS build

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@11.6.0 --no-audit --no-fund

WORKDIR /app

# Workspace manifests first so dependency installation is cached independently of source.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/validation/package.json packages/validation/package.json
COPY packages/database/package.json packages/database/package.json

RUN echo "Building commit ${RENDER_GIT_COMMIT}" && pnpm install --frozen-lockfile --filter @queueless/api...

COPY apps/api apps/api
COPY packages/shared packages/shared
COPY packages/validation packages/validation
COPY packages/database packages/database

RUN pnpm --filter @queueless/shared build \
  && pnpm --filter @queueless/validation build \
  && pnpm --filter @queueless/database build \
  && pnpm --filter @queueless/api build

FROM node:24-bookworm-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production
EXPOSE 10000

COPY --from=build /app /app

CMD ["node", "apps/api/dist/main.js"]
