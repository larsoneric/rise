import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { dataPath } from "../config.js";
import { colorThemeSchema, sportThemeSchema } from "../schemas/content.js";
import type { z } from "zod";

/**
 * Read-only theme endpoints (pulled forward from M7 for ThemeProvider — the
 * write side + admin Themes page stay in M7). Reads /data/themes/{sport,color}.
 */
function readThemes<T>(dir: string, schema: z.ZodType<T>, warn: (file: string, err: string) => void): T[] {
  if (!fs.existsSync(dir)) return [];
  const themes: T[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    try {
      themes.push(schema.parse(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"))));
    } catch (err) {
      warn(file, (err as Error).message);
    }
  }
  return themes;
}

export default async function themeRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/themes/color", async (req) =>
    readThemes(path.join(dataPath(), "themes", "color"), colorThemeSchema, (file, err) =>
      req.log.warn({ file, err }, "skipping unparseable color theme"),
    ),
  );

  app.get("/api/themes/sport", async (req) =>
    readThemes(path.join(dataPath(), "themes", "sport"), sportThemeSchema, (file, err) =>
      req.log.warn({ file, err }, "skipping unparseable sport theme"),
    ),
  );

  // Admin-gated write: validate against the theme schema, write file-per-theme to
  // /data/themes/<type>/<id>.json (§6). Promoting to the content repo stays a copy.
  app.post<{ Params: { type: string } }>("/api/themes/:type", async (req, reply) => {
    const type = req.params.type;
    if (type !== "sport" && type !== "color") {
      return reply.code(400).send({ error: `unknown theme type "${type}" — use "sport" or "color"` });
    }
    const schema = type === "sport" ? sportThemeSchema : colorThemeSchema;
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const { z } = await import("zod");
      return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    }
    const dir = path.join(dataPath(), "themes", type);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${parsed.data.id}.json`), JSON.stringify(parsed.data, null, 2) + "\n");
    req.log.info({ type, id: parsed.data.id }, "theme written");
    return reply.code(200).send(parsed.data);
  });
}
