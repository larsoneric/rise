import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { exerciseSchema } from "../schemas/content.js";

type ExerciseRow = Awaited<ReturnType<typeof prisma.exercise.findMany>>[number] & {
  metricLinks?: { metric: { key: string } }[];
};

/** DB row -> API shape: JSON-string columns parsed, metric links flattened to keys. */
function toApi(row: ExerciseRow) {
  return {
    id: row.id,
    slug: row.slug,
    sport: row.sportId,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    scoringType: row.scoringType,
    scoringConfig: JSON.parse(row.scoringConfig),
    xpValue: row.xpValue,
    tags: row.tags ? JSON.parse(row.tags) : [],
    metricKeys: row.metricLinks?.map((l) => l.metric.key) ?? [],
    mediaUrl: row.mediaUrl,
  };
}

async function resolveMetricIds(sport: string | undefined, metricKeys: string[], reply: { code: (n: number) => { send: (b: unknown) => unknown } }) {
  if (metricKeys.length === 0) return [];
  const metrics = await prisma.metric.findMany({ where: { sportId: sport, key: { in: metricKeys } } });
  const found = new Set(metrics.map((m) => m.key));
  const missing = metricKeys.filter((k) => !found.has(k));
  if (missing.length > 0) {
    reply.code(400).send({ error: `unknown metric keys for sport "${sport}": ${missing.join(", ")}` });
    return null;
  }
  return metrics.map((m) => m.id);
}

export default async function exerciseRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { sport?: string } }>("/api/exercises", async (req) => {
    const rows = await prisma.exercise.findMany({
      where: req.query.sport ? { OR: [{ sportId: req.query.sport }, { sportId: null }] } : undefined,
      include: { metricLinks: { include: { metric: true } } },
      orderBy: { name: "asc" },
    });
    return rows.map(toApi);
  });

  // Admin-gated automatically (mutating /api/*). Same Zod schema as content-pack files.
  app.post("/api/exercises", async (req, reply) => {
    const parsed = exerciseSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    }
    const e = parsed.data;
    const existing = await prisma.exercise.findUnique({ where: { slug: e.slug } });
    if (existing) return reply.code(409).send({ error: `exercise slug "${e.slug}" already exists` });

    const metricIds = await resolveMetricIds(e.sport, e.metricKeys, reply);
    if (metricIds === null) return;

    const created = await prisma.exercise.create({
      data: {
        slug: e.slug,
        sportId: e.sport ?? null,
        name: e.name,
        description: e.description,
        instructions: e.instructions,
        scoringType: e.scoringType,
        scoringConfig: JSON.stringify(e.scoringConfig),
        xpValue: e.xpValue,
        tags: e.tags.length > 0 ? JSON.stringify(e.tags) : null,
        mediaUrl: e.mediaUrl ?? null,
        metricLinks: { create: metricIds.map((metricId) => ({ metricId })) },
      },
      include: { metricLinks: { include: { metric: true } } },
    });
    req.log.info({ slug: e.slug }, "exercise created via admin API");
    return reply.code(201).send(toApi(created));
  });

  // Full-replace update of the editable fields (slug and sport are identity — immutable).
  app.patch<{ Params: { id: string } }>("/api/exercises/:id", async (req, reply) => {
    const existing = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!existing) return reply.code(404).send({ error: "exercise not found" });

    const parsed = exerciseSchema.safeParse({
      ...(req.body as Record<string, unknown>),
      slug: existing.slug,
      sport: existing.sportId ?? undefined,
    });
    if (!parsed.success) {
      return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    }
    const e = parsed.data;

    const metricIds = await resolveMetricIds(e.sport, e.metricKeys, reply);
    if (metricIds === null) return;

    await prisma.exerciseMetric.deleteMany({ where: { exerciseId: existing.id } });
    const updated = await prisma.exercise.update({
      where: { id: existing.id },
      data: {
        name: e.name,
        description: e.description,
        instructions: e.instructions,
        scoringType: e.scoringType,
        scoringConfig: JSON.stringify(e.scoringConfig),
        xpValue: e.xpValue,
        tags: e.tags.length > 0 ? JSON.stringify(e.tags) : null,
        mediaUrl: e.mediaUrl ?? null,
        metricLinks: { create: metricIds.map((metricId) => ({ metricId })) },
      },
      include: { metricLinks: { include: { metric: true } } },
    });
    req.log.info({ slug: existing.slug }, "exercise updated via admin API");
    return toApi(updated);
  });
}
