#!/bin/sh
# Container entrypoint: bring the schema forward, then start the server
# (architecture.md §10 — no manual migration step, ever).
set -e

echo "[entrypoint] running prisma migrate deploy..."
npx prisma migrate deploy --schema src/db/prisma/schema.prisma

echo "[entrypoint] starting rise-server..."
exec node dist/index.js
