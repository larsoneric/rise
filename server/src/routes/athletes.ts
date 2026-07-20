import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";

interface CreateAthleteBody {
  name: string;
  birthYear?: number;
  avatarColor?: string;
}

const createAthleteSchema = {
  body: {
    type: "object",
    required: ["name"],
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 1, maxLength: 100 },
      birthYear: { type: "integer", minimum: 1900, maximum: 2100 },
      avatarColor: { type: "string", maxLength: 50 },
    },
  },
} as const;

export default async function athleteRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/athletes", async () => {
    return prisma.athlete.findMany({ orderBy: { createdAt: "asc" } });
  });

  app.get<{ Params: { id: string } }>("/api/athletes/:id", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    return athlete;
  });

  app.post<{ Body: CreateAthleteBody }>(
    "/api/athletes",
    { schema: createAthleteSchema },
    async (req, reply) => {
      const { name, birthYear, avatarColor } = req.body;
      const athlete = await prisma.athlete.create({
        data: { name: name.trim(), birthYear: birthYear ?? null, avatarColor: avatarColor ?? null },
      });
      req.log.info({ athleteId: athlete.id }, "athlete created");
      return reply.code(201).send(athlete);
    },
  );

  const patchSchema = z.strictObject({
    name: z.string().min(1).max(100).optional(),
    birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
    avatarColor: z.string().max(50).nullable().optional(),
    // shallow-merged into the existing preferences JSON blob (e.g. colorThemeId hue pick)
    preferences: z.record(z.string(), z.unknown()).optional(),
  });

  // Admin-gated (default): edit athlete details / preferences (hue picker writes colorThemeId here).
  app.patch<{ Params: { id: string } }>("/api/athletes/:id", async (req, reply) => {
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const existing = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!existing) return reply.code(404).send({ error: "athlete not found" });

    const { preferences, ...fields } = parsed.data;
    let mergedPreferences: string | undefined;
    if (preferences) {
      const current = existing.preferences ? JSON.parse(existing.preferences) : {};
      mergedPreferences = JSON.stringify({ ...current, ...preferences });
    }

    const updated = await prisma.athlete.update({
      where: { id: existing.id },
      data: { ...fields, ...(mergedPreferences !== undefined ? { preferences: mergedPreferences } : {}) },
    });
    req.log.info({ athleteId: existing.id }, "athlete updated");
    return updated;
  });
}
