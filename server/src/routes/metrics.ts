import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { METRIC_DIRECTIONS, metricSchema } from "../schemas/content.js";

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
        direction: m.direction,
        description: m.description ?? null,
      },
    });
    req.log.info({ sportId: req.params.sportId, key: m.key }, "metric created via admin API");
    return reply.code(201).send(created);
  });

  const patchSchema = z.strictObject({
    label: z.string().min(1).optional(),
    unit: z.string().min(1).optional(),
    direction: z.enum(METRIC_DIRECTIONS).optional(),
    description: z.string().nullable().optional(),
  });

  app.patch<{ Params: { id: string } }>("/api/metrics/:id", async (req, reply) => {
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const existing = await prisma.metric.findUnique({ where: { id: req.params.id } });
    if (!existing) return reply.code(404).send({ error: "metric not found" });
    return prisma.metric.update({ where: { id: existing.id }, data: parsed.data });
  });

  // ---- per-athlete subscriptions (the "checkbox per kid") + kid-logged entries ----

  // Admin view: every metric with this athlete's subscribed flag.
  app.get<{ Params: { id: string } }>("/api/athletes/:id/metric-subscriptions", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    const [metrics, subs] = await Promise.all([
      prisma.metric.findMany({ orderBy: [{ sportId: "asc" }, { label: "asc" }] }),
      prisma.athleteMetricSubscription.findMany({ where: { athleteId: athlete.id } }),
    ]);
    const subscribed = new Set(subs.map((s) => s.metricId));
    return metrics.map((m) => ({
      metricId: m.id,
      sportId: m.sportId,
      key: m.key,
      label: m.label,
      unit: m.unit,
      direction: m.direction,
      subscribed: subscribed.has(m.id),
    }));
  });

  const toggleSchema = z.strictObject({ metricId: z.string().min(1), subscribed: z.boolean() });

  // Admin-gated (default): the parent controls what each kid tracks.
  app.post<{ Params: { id: string } }>("/api/athletes/:id/metric-subscriptions", async (req, reply) => {
    const parsed = toggleSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    const metric = await prisma.metric.findUnique({ where: { id: parsed.data.metricId } });
    if (!metric) return reply.code(404).send({ error: "metric not found" });

    if (parsed.data.subscribed) {
      await prisma.athleteMetricSubscription.upsert({
        where: { athleteId_metricId: { athleteId: athlete.id, metricId: metric.id } },
        create: { athleteId: athlete.id, metricId: metric.id },
        update: {},
      });
    } else {
      await prisma.athleteMetricSubscription.deleteMany({ where: { athleteId: athlete.id, metricId: metric.id } });
    }
    req.log.info({ athleteId: athlete.id, metric: metric.key, subscribed: parsed.data.subscribed }, "metric subscription toggled");
    return { metricId: metric.id, subscribed: parsed.data.subscribed };
  });

  // Child Metrics page: ONLY subscribed metrics, with full entry history.
  app.get<{ Params: { id: string } }>("/api/athletes/:id/metrics", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    const subs = await prisma.athleteMetricSubscription.findMany({
      where: { athleteId: athlete.id },
      include: { metric: { include: { entries: { where: { athleteId: athlete.id }, orderBy: { recordedAt: "asc" } } } } },
    });
    return subs.map((s) => ({
      metricId: s.metric.id,
      sportId: s.metric.sportId,
      key: s.metric.key,
      label: s.metric.label,
      unit: s.metric.unit,
      direction: s.metric.direction,
      description: s.metric.description,
      entries: s.metric.entries.map((e) => ({ id: e.id, value: e.value, recordedAt: e.recordedAt })),
    }));
  });

  const entrySchema = z.strictObject({ metricKey: z.string().min(1), value: z.number().finite() });

  // Kid-initiated manual entry (childSafe): only for metrics the athlete is subscribed to.
  app.post<{ Params: { id: string } }>(
    "/api/athletes/:id/metrics/entries",
    { config: { childSafe: true } },
    async (req, reply) => {
      const parsed = entrySchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
      const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
      if (!athlete) return reply.code(404).send({ error: "athlete not found" });

      const subscription = await prisma.athleteMetricSubscription.findFirst({
        where: { athleteId: athlete.id, metric: { key: parsed.data.metricKey } },
        include: { metric: true },
      });
      if (!subscription) {
        return reply.code(400).send({ error: `not subscribed to metric "${parsed.data.metricKey}"` });
      }

      const entry = await prisma.metricEntry.create({
        data: { athleteId: athlete.id, metricId: subscription.metricId, value: parsed.data.value, source: "manual" },
      });
      req.log.info({ athleteId: athlete.id, metric: parsed.data.metricKey, value: parsed.data.value }, "metric entry logged");
      return reply.code(201).send({ id: entry.id, value: entry.value, recordedAt: entry.recordedAt });
    },
  );
}
