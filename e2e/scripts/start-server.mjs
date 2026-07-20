// Playwright webServer bootstrap (runs BEFORE globalSetup would — so all
// provisioning happens here, before the server process starts):
//   1. wipe e2e/.playwright-data,
//   2. run server/scripts/seedE2E.ts (migrate fresh DB, merge content packs,
//      sync content, seed the per-project athletes + staged assignments),
//   3. start the real server against those paths on :3100.
// Requires the web app built into server/public (npm run build in web/, copied over).
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const e2eRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const riseRoot = path.resolve(e2eRoot, "..");
const serverRoot = path.join(riseRoot, "server");
const dataRoot = path.join(e2eRoot, ".playwright-data");

if (!fs.existsSync(path.join(serverRoot, "public", "index.html"))) {
  console.error(
    "server/public/index.html not found — build the SPA first:\n" +
      "  cd web && npm run build\n" +
      "  then copy web/dist -> server/public",
  );
  process.exit(1);
}

fs.rmSync(dataRoot, { recursive: true, force: true });
fs.mkdirSync(dataRoot, { recursive: true });
const dbPath = path.join(dataRoot, "test.db").replace(/\\/g, "/");

const env = {
  ...process.env,
  DATABASE_URL: `file:${dbPath}`,
  DATA_PATH: path.join(dataRoot, "data"),
  CONTENT_PACKS_PATH: path.join(dataRoot, "content-packs"),
  PORT: "3100",
  LOG_LEVEL: "warn",
  ADMIN_PASSWORD: "password",
};

execSync(`npx tsx scripts/seedE2E.ts "${dataRoot}"`, { cwd: serverRoot, env, stdio: "inherit" });

const child = spawn("npx", ["tsx", "src/index.ts"], {
  cwd: serverRoot,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 0));
