// Load server/.env in dev (DATABASE_URL, DATA_PATH, CONTENT_PACKS_PATH).
// No-op when the file doesn't exist (container: env comes from compose/Dockerfile).
try {
  process.loadEnvFile();
} catch {
  /* no .env — fine */
}

const { buildApp } = await import("./app.js");
const { initDb } = await import("./db/client.js");
const { syncContentPacks } = await import("./services/contentPackLoader.js");
const { contentPacksPath, dataPath } = await import("./config.js");

const port = Number(process.env.PORT ?? 3000);

const app = await buildApp();
try {
  await initDb();
  try {
    await syncContentPacks({ contentPacksPath: contentPacksPath(), dataPath: dataPath(), log: app.log });
  } catch (err) {
    // A content typo must not take the server down — keep serving what's already imported.
    app.log.error(err, "content-pack sync failed — serving previously imported content");
  }
  await app.listen({ port, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
