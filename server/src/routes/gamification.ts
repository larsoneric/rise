import type { FastifyInstance } from "fastify";
import { prisma } from "../db/client.js";
import { dataPath } from "../config.js";
import {
  calculateLevel,
  computeAthleteStats,
  evaluateAchievements,
  goalProgressForAthlete,
  loadXpCurve,
} from "../services/gamificationEngine.js";

export default async function gamificationRoutes(app: FastifyInstance): Promise<void> {
  // Level/XP/streak/etc — derived at read time per §3, the M5 dashboard's data source.
  app.get<{ Params: { id: string } }>("/api/athletes/:id/stats", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    const stats = await computeAthleteStats(athlete.id, dataPath());
    const level = calculateLevel(stats.totalXp, loadXpCurve(dataPath()));
    return { ...stats, levelInfo: level };
  });

  // Badge case: every achievement definition with earned status.
  app.get<{ Params: { id: string } }>("/api/athletes/:id/achievements", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    await evaluateAchievements(athlete.id, dataPath()); // idempotent lazy sweep

    const [definitions, earned] = await Promise.all([
      prisma.achievement.findMany(),
      prisma.athleteAchievement.findMany({ where: { athleteId: athlete.id } }),
    ]);
    const earnedById = new Map(earned.map((e) => [e.achievementId, e.earnedAt]));
    return definitions.map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      iconKey: d.iconKey,
      criteria: JSON.parse(d.criteria),
      earned: earnedById.has(d.id),
      earnedAt: earnedById.get(d.id) ?? null,
    }));
  });

  // Goal progress per active assignment (three-way branching per §4) — feeds M5's Progress page.
  app.get<{ Params: { id: string } }>("/api/athletes/:id/goals", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    return goalProgressForAthlete(athlete.id);
  });
}
