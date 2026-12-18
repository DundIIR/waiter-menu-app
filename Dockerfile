# syntax=docker/dockerfile:1
# Pinned Node LTS security patch; build and runtime stages share libc/OpenSSL.
FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm PRISMA_SKIP_POSTINSTALL_GENERATE=true npm ci --no-audit --no-fund

FROM deps AS builder
ENV NEXT_TELEMETRY_DISABLED=1 WAITER_STANDALONE=1
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN POSTGRES_URL=postgresql://build@127.0.0.1:1/build ./node_modules/.bin/prisma generate
COPY next.config.ts tsconfig.json eslint.config.mjs postcss.config.mjs ./
COPY src ./src
COPY public ./public
# All fonts are local. Neither a database nor other network services are build inputs.
ARG WAITER_YSC_DEV=0
RUN --network=none WAITER_YSC_DEV=$WAITER_YSC_DEV npm run build
# Complete the generated Linux client in the trace before copying a single
# layer to the runtime image. The query engine can already be in the trace.
RUN mkdir -p .next/standalone/node_modules/.prisma/client \
    && cp -a node_modules/.prisma/client/. .next/standalone/node_modules/.prisma/client/

FROM base AS runner
ARG WAITER_DEFAULT_PORT=3000
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=${WAITER_DEFAULT_PORT}
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE ${WAITER_DEFAULT_PORT}
CMD ["node", "server.js"]
