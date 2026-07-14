import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { generateSchedule } from "../services/scheduleGenerator.js";
import { loadProgramFile, sweepMissed } from "../services/workoutService.js";
import { dateStringToUtc, utcToDateString } from "../utils/dates.js";

const createAssignmentSchema = z.strictObject({
  athleteId: z.string().min(1),
  programSlug: z.string().min(1),
  version: z.number().int().positive().optional(), // omitted -> latest imported version
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "startDate must be YYYY-MM-DD"),
});

export default async function assignmentRoutes(app: FastifyInstance): Promise<void> {
  // Admin-gated (parent assigns programs). Creates the assignment and materializes
  // its WorkoutInstances in one transaction.
  app.post("/api/assignments", async (req, reply) => {
    const parsed = createAssignmentSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });
    const { athleteId, programSlug, version, startDate } = parsed.data;

    const athlete = await prisma.athlete.findUnique({ where: { id: athleteId } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    const template = await prisma.programTemplate.findFirst({
      where: { slug: programSlug, ...(version !== undefined ? { version } : {}) },
      orderBy: { version: "desc" },
    });
    if (!template) {
      return reply.code(404).send({
        error: version !== undefined ? `program "${programSlug}" v${version} not found` : `program "${programSlug}" not found`,
      });
    }

    // One active assignment per program slug per athlete (resolved decision).
    const duplicate = await prisma.programAssignment.findFirst({
      where: { athleteId, status: "active", template: { slug: programSlug } },
    });
    if (duplicate) {
      return reply.code(409).send({ error: `${athlete.name} already has an active "${programSlug}" assignment` });
    }

    const program = loadProgramFile(template.filePath);
    const workouts = generateSchedule(program, startDate);
    if (workouts.length === 0) {
      return reply.code(400).send({ error: "no workouts would be scheduled — start date is past the whole program" });
    }

    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.programAssignment.create({
        data: { athleteId, templateId: template.id, startDate: dateStringToUtc(startDate) },
      });
      await tx.workoutInstance.createMany({
        data: workouts.map((w) => ({
          assignmentId: created.id,
          scheduledDate: dateStringToUtc(w.scheduledDate),
          weekNumber: w.weekNumber,
          dayKey: w.dayKey,
        })),
      });
      return created;
    });

    req.log.info(
      { athleteId, programSlug, version: template.version, startDate, workouts: workouts.length },
      "program assigned",
    );
    return reply.code(201).send({
      id: assignment.id,
      athleteId,
      program: { slug: template.slug, version: template.version, name: template.name },
      startDate,
      status: assignment.status,
      workoutCount: workouts.length,
    });
  });

  app.get<{ Params: { id: string } }>("/api/athletes/:id/assignments", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    await sweepMissed(athlete.id);

    const assignments = await prisma.programAssignment.findMany({
      where: { athleteId: athlete.id },
      include: { template: true, workoutInstances: { select: { status: true } } },
      orderBy: { startDate: "desc" },
    });

    return assignments.map((a) => {
      const counts: Record<string, number> = { pending: 0, completed: 0, missed: 0, excused: 0, skipped: 0 };
      for (const w of a.workoutInstances) counts[w.status] = (counts[w.status] ?? 0) + 1;
      return {
        id: a.id,
        status: a.status,
        startDate: utcToDateString(a.startDate),
        program: { slug: a.template.slug, version: a.template.version, name: a.template.name, sportId: a.template.sportId },
        counts: { ...counts, total: a.workoutInstances.length },
      };
    });
  });
}
