import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import adminAuth from "./plugins/adminAuth.js";
import healthRoutes from "./routes/health.js";
import athleteRoutes from "./routes/athletes.js";
import programRoutes from "./routes/programs.js";
import exerciseRoutes from "./routes/exercises.js";
import metricRoutes from "./routes/metrics.js";
import sportRoutes from "./routes/sports.js";
import assignmentRoutes from "./routes/assignments.js";
import workoutRoutes from "./routes/workouts.js";
import checkInRoutes from "./routes/checkIns.js";
import gamificationRoutes from "./routes/gamification.js";
import themeRoutes from "./routes/themes.js";
import reportRoutes from "./routes/reports.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export interface BuildAppOptions {
  /** Disable logging entirely (tests). */
  logger?: boolean;
}

/** Structured JSON to stdout via Pino, level driven by LOG_LEVEL (architecture.md §10). */
function loggerConfig() {
  const level = process.env.LOG_LEVEL ?? "info";
  if (process.env.NODE_ENV !== "production" && process.stdout.isTTY) {
    return { level, transport: { target: "pino-pretty" } };
  }
  return { level };
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger === false ? false : loggerConfig() });

  await app.register(adminAuth);
  await app.register(healthRoutes);
  await app.register(athleteRoutes);
  await app.register(programRoutes);
  await app.register(exerciseRoutes);
  await app.register(metricRoutes);
  await app.register(sportRoutes);
  await app.register(assignmentRoutes);
  await app.register(workoutRoutes);
  await app.register(checkInRoutes);
  await app.register(gamificationRoutes);
  await app.register(themeRoutes);
  await app.register(reportRoutes);

  // Serve the built SPA (web/dist copied to server/public in the Docker build).
  // In dev the Vite dev server proxies /api here instead, and public/ doesn't exist.
  const publicDir = path.resolve(here, "..", "public");
  if (existsSync(publicDir)) {
    await app.register(fastifyStatic, { root: publicDir });
    // SPA fallback: any non-API 404 gets index.html so client-side routes deep-link.
    app.setNotFoundHandler((req, reply) => {
      if (req.raw.url?.startsWith("/api/")) {
        return reply.code(404).send({ error: "not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}
