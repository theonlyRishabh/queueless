# syntax=docker/dockerfile:1.7
# Production image for the QueueLess API (NestJS + Prisma + Socket.IO).
# Build context is the repository root (workspace packages are required).

ARG RENDER_GIT_COMMIT

FROM node:24-bookworm-slim AS build

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@11.6.0 @types/nodemailer@6.4.17 --no-audit --no-fund

WORKDIR /app

# Copy ALL source files first (package.json + source), then install.
# This avoids the COPY-after-install problem that wipes node_modules.
COPY . .

RUN echo "Building commit ${RENDER_GIT_COMMIT}" && pnpm install --no-frozen-lockfile

RUN pnpm --filter @queueless/shared build \
  && pnpm --filter @queueless/validation build \
  && pnpm --filter @queueless/database build \
  && pnpm --filter @queueless/api add -D @types/nodemailer@6.4.17 \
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