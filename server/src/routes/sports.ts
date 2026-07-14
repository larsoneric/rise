import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { dataPath } from "../config.js";
import { sportSchema } from "../schemas/content.js";

/** Reads /data/sports/*.json (seeded from content-packs, admin-editable). */
export default async function sportRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/sports", async (req) => {
    const dir = path.join(dataPath(), "sports");
    if (!fs.existsSync(dir)) return [];
    const sports = [];
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      try {
        sports.push(sportSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"))));
      } catch (err) {
        req.log.warn({ file, err: (err as Error).message }, "skipping unparseable sport file in /data/sports");
      }
    }
    return sports;
  });
}
