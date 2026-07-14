import type { FastifyInstance } from "fastify";
import { prisma } from "../db/client.js";

export default async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/health", async () => {
    await prisma.$queryRawUnsafe("SELECT 1;");
    return { status: "ok", uptimeSeconds: Math.round(process.uptime()) };
  });
}
