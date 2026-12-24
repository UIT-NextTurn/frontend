# ==============================================================================
# Multi-stage Dockerfile for NextTurn Frontend (Next.js Standalone)
# Target Architecture: linux/arm64 (compatible with linux/amd64)
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Base Node.js Image
# ------------------------------------------------------------------------------
FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ------------------------------------------------------------------------------
# Stage 2: Install Dependencies (respects pnpm-lock.yaml & pnpm-workspace.yaml)
# ------------------------------------------------------------------------------
FROM base AS deps
RUN apk add --no-cache libc6-compat \
  && corepack enable \
  && corepack prepare pnpm@latest --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ------------------------------------------------------------------------------
# Stage 3: Build Next.js Standalone Application
# ------------------------------------------------------------------------------
FROM base AS builder
RUN corepack enable && corepack prepare pnpm@latest --activate

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Ensure public/ exists even when the repository has no static public assets yet
RUN mkdir -p public && pnpm build

# ------------------------------------------------------------------------------
# Stage 4: Minimal Non-Root Production Runtime
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN addgroup --system --gid 1001 nextturn \
  && adduser --system --uid 1001 --ingroup nextturn nextturn

COPY --from=builder --chown=nextturn:nextturn /app/public ./public
COPY --from=builder --chown=nextturn:nextturn /app/.next/standalone ./
COPY --from=builder --chown=nextturn:nextturn /app/.next/static ./.next/static

USER nextturn

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/login').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
