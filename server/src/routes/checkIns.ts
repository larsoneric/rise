import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { dataPath } from "../config.js";
import {
  checkInSubmissionSchema,
  getDueCheckIns,
  submitCheckIn,
} from "../services/checkInService.js";
import { evaluateAchievements } from "../services/gamificationEngine.js";
import { WorkoutError } from "../services/workoutService.js";

const CHILD_SAFE = { config: { childSafe: true } };

export default async function checkInRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { id: string } }>("/api/athletes/:id/check-ins/due", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });
    return getDueCheckIns(athlete.id, dataPath());
  });

  app.post<{ Params: { id: string } }>("/api/athletes/:id/check-ins", CHILD_SAFE, async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    const parsed = checkInSubmissionSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });

    try {
      const result = await submitCheckIn(athlete.id, parsed.data, dataPath());
      const newAchievements = await evaluateAchievements(athlete.id, dataPath());
      req.log.info(
        { athleteId: athlete.id, checkInKey: parsed.data.checkInKey, gateFailed: result.gate.failed },
        "check-in submitted",
      );
      return reply.code(201).send({ ...result, newAchievements });
    } catch (err) {
      if (err instanceof WorkoutError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
  });
}
