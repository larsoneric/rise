# ---- Stage 1: build the web SPA ----
FROM node:24-slim AS web-build
WORKDIR /build/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- Stage 2: build the server ----
FROM node:24-slim AS server-build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /build/server
COPY server/package*.json ./
RUN npm ci
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npx prisma generate && npm run build
# Drop dev deps; the generated client (.prisma) and the prisma CLI (a prod dep,
# needed by the entrypoint for `migrate deploy`) both survive.
RUN npm prune --omit=dev

# ---- Stage 3: runtime ----
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV DATABASE_URL=file:/data/app.db
ENV DATA_PATH=/data
ENV CONTENT_PACKS_PATH=/content-packs
WORKDIR /app
COPY --from=server-build /build/server/node_modules ./node_modules
COPY --from=server-build /build/server/dist ./dist
COPY --from=server-build /build/server/package.json ./package.json
# Schema + migrations for `prisma migrate deploy` at boot
COPY server/src/db/prisma ./src/db/prisma
# Static SPA assets served by Fastify
COPY --from=web-build /build/web/dist ./public
COPY server/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["./entrypoint.sh"]
