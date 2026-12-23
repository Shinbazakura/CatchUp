# Stage 1: Install workspace deps & build React client
FROM node:22-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.28.2 --activate

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY client/package.json ./client/
COPY server/package.json ./server/

RUN pnpm install --frozen-lockfile

COPY client ./client
COPY server ./server

RUN pnpm --filter catchup-client build
RUN pnpm --filter catchup-server deploy --prod --legacy /app/deploy

# Stage 2: Minimal production runtime
FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    PORT=5000 \
    DB_PATH=/data/catchup.db \
    UPLOADS_DIR=/data/uploads \
    CLIENT_DIST_DIR=/app/client/dist \
    CLIENT_ORIGIN=*

COPY --from=builder /app/deploy ./server
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /data/uploads

VOLUME ["/data"]
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
