/**
 * E2E provisioning (run by Playwright's globalSetup with DATABASE_URL pointing at
 * the throwaway E2E database — never at dev/prod data):
 *   1. builds a merged content-packs dir (real pack + e2e/fixtures overlay),
 *   2. migrates the fresh DB and runs the real content sync,
 *   3. seeds one athlete per Playwright project with the four staged assignments
 *      the child-flow spec drives (today's all-types + gated workouts, plus a
 *      yesterday-missed instance each for the excuse and reschedule flows).
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/db/client.js";
import { syncContentPacks } from "../src/services/contentPackLoader.js";
import { addDays, dateStringToUtc, isoDayOfWeek, todayLocalDate } from "../src/utils/dates.js";
import { DAY_KEYS } from "../src/schemas/content.js";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const riseRoot = path.resolve(serverRoot, "..");

const [, , dataDirArg] = process.argv;
if (!dataDirArg || !process.env.DATABASE_URL) {
  console.error("usage: DATABASE_URL=file:... tsx scripts/seedE2E.ts <playwright-data-dir>");
  process.exit(1);
}
const e2eDataRoot = path.resolve(dataDirArg);
const mergedPacks = path.join(e2eDataRoot, "content-packs");
const dataPath = path.join(e2eDataRoot, "data");

// 1. merged content-packs: real pack + e2e overlay
fs.rmSync(mergedPacks, { recursive: true, force: true });
fs.cpSync(path.join(riseRoot, "content-packs"), mergedPacks, { recursive: true });
fs.cpSync(path.join(riseRoot, "e2e", "fixtures", "content-packs"), mergedPacks, { recursive: true, force: true });

// 2. migrate fresh DB + sync content
fs.mkdirSync(dataPath, { recursive: true });
execSync("npx prisma migrate deploy", { cwd: serverRoot, env: { ...process.env }, stdio: "pipe" });
const summary = await syncContentPacks({ contentPacksPath: mergedPacks, dataPath });

// 3. seed athletes + staged assignments — parameterized by E2E_SPORT so the SAME
// spec files run against any sport's fixture programs with zero code changes.
const E2E_SPORT_SLUGS: Record<string, { all: string; gated: string }> = {
  baseball: { all: "e2e-all-types", gated: "e2e-gated" },
  soccer: { all: "e2e-soccer-all", gated: "e2e-soccer-gated" },
};
const sportKey = process.env.E2E_SPORT ?? "baseball";
const slugs = E2E_SPORT_SLUGS[sportKey];
if (!slugs) {
  console.error(`unknown E2E_SPORT "${sportKey}" — known: ${Object.keys(E2E_SPORT_SLUGS).join(", ")}`);
  process.exit(1);
}

const today = todayLocalDate();
const yesterday = addDays(today, -1);
const todayKey = DAY_KEYS[isoDayOfWeek(today)];
const yesterdayKey = DAY_KEYS[isoDayOfWeek(yesterday)];

const allTypes = await prisma.programTemplate.findFirstOrThrow({
  where: { slug: slugs.all },
  orderBy: { version: "desc" },
});
const gated = await prisma.programTemplate.findFirstOrThrow({
  where: { slug: slugs.gated },
  orderBy: { version: "desc" },
});

async function seedAthlete(name: string): Promise<void> {
  const athlete = await prisma.athlete.create({ data: { name, avatarColor: "blue" } });

  const mk = async (templateId: string, date: string, dayKey: string) => {
    const assignment = await prisma.programAssignment.create({
      data: { athleteId: athlete.id, templateId, startDate: dateStringToUtc(date) },
    });
    await prisma.workoutInstance.create({
      data: { assignmentId: assignment.id, scheduledDate: dateStringToUtc(date), weekNumber: 1, dayKey },
    });
  };

  await mk(allTypes.id, today, todayKey); // A: complete-all-five flow
  await mk(gated.id, today, todayKey); // B: gate-fail flow
  await mk(gated.id, yesterday, yesterdayKey); // C: excuse flow (sweeps to missed; no prompt — nothing pending today)
  await mk(allTypes.id, yesterday, yesterdayKey); // D: reschedule flow (yesterday -> today, gate-free)
}

await seedAthlete("Desktop Kid");
await seedAthlete("Mobile Kid");
await prisma.$disconnect();

console.log(
  `e2e seeded [${sportKey}]: ${summary.programs.imported.length + summary.programs.unchanged.length} programs, ` +
    `athletes Desktop Kid + Mobile Kid, today=${today} (${todayKey})`,
);
