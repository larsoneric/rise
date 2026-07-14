// Playwright webServer bootstrap: fresh test DB -> migrate -> start server.
// Requires the web app to have been built into server/public (npm run build in web/,
// then copy web/dist -> server/public), matching what the Docker image serves.
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const e2eRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const riseRoot = path.resolve(e2eRoot, "..");
const serverRoot = path.join(riseRoot, "server");

if (!fs.existsSync(path.join(serverRoot, "public", "index.html"))) {
  console.error(
    "server/public/index.html not found — build the SPA first:\n" +
      "  cd web && npm run build\n" +
      "  then copy web/dist -> server/public",
  );
  process.exit(1);
}

const dataDir = path.join(e2eRoot, ".playwright-data");
fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, "test.db").replace(/\\/g, "/");

const env = {
  ...process.env,
  DATABASE_URL: `file:${dbPath}`,
  DATA_PATH: dataDir, // keep the content-pack sync inside the throwaway dir too
  CONTENT_PACKS_PATH: path.join(riseRoot, "content-packs"),
  PORT: "3100",
  LOG_LEVEL: "warn",
  ADMIN_PASSWORD: "password",
};

execSync("npx prisma migrate deploy", { cwd: serverRoot, env, stdio: "inherit" });

const child = spawn("npx", ["tsx", "src/index.ts"], {
  cwd: serverRoot,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 0));
