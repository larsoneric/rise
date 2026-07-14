import type { FastifyInstance } from "fastify";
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
}
