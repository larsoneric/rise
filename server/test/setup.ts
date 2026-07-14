// Per-test-file DB isolation: each test file gets a fresh, fully-migrated SQLite
// file in a temp dir (architecture.md §9 — "throwaway per-test-run SQLite file").
// Runs before the file's imports, so the Prisma client picks up DATABASE_URL here.
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-test-"));
const dbPath = path.join(dbDir, "test.db").replace(/\\/g, "/");

process.env.DATABASE_URL = `file:${dbPath}`;
process.env.LOG_LEVEL = "silent";

execSync("npx prisma migrate deploy", {
  cwd: serverRoot,
  env: { ...process.env },
  stdio: "pipe",
});
