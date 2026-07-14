# Rise — Youth Athlete Development Tracker

Self-hosted training tracker for young athletes. Spec of record: [architecture.md](architecture.md). Build governance: [execution-plan.md](execution-plan.md) + [tasks.md](tasks.md).

## Layout

| Dir | What |
|---|---|
| `server/` | Fastify + TypeScript + Prisma (SQLite) API, serves the built SPA in production |
| `web/` | Vite + React + TS + Tailwind SPA — child app at `/`, admin at `/admin` |
| `content-packs/` | Source-of-truth JSON content (own git repo in production, mounted read-only) |
| `e2e/` | Playwright end-to-end tests |
| `data/` | Runtime state (SQLite DB, seeded content) — gitignored, back up by copying |

## Prerequisites

- Node.js 24+ (dev, tests)
- Docker (deployment)

## Dev workflow

```bash
# server (port 3000) — auto-creates/updates data/app.db via prisma
cd server && npm install && npx prisma migrate dev && npm run dev

# web (port 5173, proxies /api -> :3000)
cd web && npm install && npm run dev
```

Admin password defaults to `password` (set `ADMIN_PASSWORD`; empty string disables the gate).

## Tests

```bash
cd server && npm test        # unit + integration (throwaway SQLite per test file)
cd web && npm test           # component tests (jsdom)

# E2E: needs the SPA built into server/public first
cd web && npm run build
# copy web/dist -> server/public   (PowerShell: Copy-Item -Recurse web/dist server/public)
cd e2e && npm install && npx playwright install chromium && npm test
```

## Deployment

```bash
docker compose up -d --build
```

Serves everything on `http://<host-ip>:3000`. Configuration lives in [docker-compose.yml](docker-compose.yml): `TZ`, `ADMIN_PASSWORD`, `CONTENT_PACKS_PATH`, `LOG_LEVEL`, with `./data` and `./content-packs` volume mounts. Migrations run automatically at container start.
