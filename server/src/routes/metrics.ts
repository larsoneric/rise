import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { metricSchema } from "../schemas/content.js";

export default async function metricRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { sportId: string } }>("/api/sports/:sportId/metrics", async (req) => {
    return prisma.metric.findMany({
      where: { sportId: req.params.sportId },
      orderBy: { label: "asc" },
    });
  });

  // Admin CRUD for the catalog (metric key + sport are identity — immutable after create).
  app.post<{ Params: { sportId: string } }>("/api/sports/:sportId/metrics", async (req, reply) => {
    const parsed = metricSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const m = parsed.data;

    const existing = await prisma.metric.findUnique({
      where: { sportId_key: { sportId: req.params.sportId, key: m.key } },
    });
    if (existing) {
      return reply.code(409).send({ error: `metric "${m.key}" already exists for sport "${req.params.sportId}"` });
    }
    const created = await prisma.metric.create({
      data: {
        sportId: req.params.sportId,
        key: m.key,
        label: m.label,
        unit: m.unit,
        higherIsBetter: m.higherIsBetter,
        description: m.description ?? null,
      },
    });
    req.log.info({ sportId: req.params.sportId, key: m.key }, "metric created via admin API");
    return reply.code(201).send(created);
  });

  const patchSchema = z.strictObject({
    label: z.string().min(1).optional(),
    unit: z.string().min(1).optional(),
    higherIsBetter: z.boolean().optional(),
    description: z.string().nullable().optional(),
  });

  app.patch<{ Params: { id: string } }>("/api/metrics/:id", async (req, reply) => {
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const existing = await prisma.metric.findUnique({ where: { id: req.params.id } });
    if (!existing) return reply.code(404).send({ error: "metric not found" });
    return prisma.metric.update({ where: { id: existing.id }, data: parsed.data });
  });
}
