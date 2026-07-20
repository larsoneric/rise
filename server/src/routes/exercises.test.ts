import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";

let app: FastifyInstance;
let cookie: string;

const newExercise = {
  slug: "bench-hops",
  sport: "baseball",
  name: "Bench Hops",
  description: "Lateral hops over a low bench.",
  instructions: "Hop side to side over the bench, soft landings.",
  scoringType: "reps",
  scoringConfig: { unit: "reps", targetValue: 10 },
  xpValue: 10,
  tags: ["conditioning"],
  metricKeys: ["agility_score"],
};

beforeAll(async () => {
  delete process.env.ADMIN_PASSWORD;
  app = await buildApp({ logger: false });
  const login = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "password" } });
  const setCookie = login.headers["set-cookie"];
  cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie!).split(";")[0];
});

beforeEach(async () => {
  await prisma.exerciseMetric.deleteMany();
  await prisma.exercise.deleteMany();
  await prisma.metric.deleteMany();
  await prisma.metric.create({
    data: { sportId: "baseball", key: "agility_score", label: "Agility", unit: "points", direction: "higher_is_better" },
  });
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("exercises API", () => {
  it("lists exercises with parsed config, tags and metric keys", async () => {
    await app.inject({ method: "POST", url: "/api/exercises", headers: { cookie }, payload: newExercise });
    const res = await app.inject({ method: "GET", url: "/api/exercises" });
    expect(res.statusCode).toBe(200);
    const [e] = res.json();
    expect(e.scoringConfig).toEqual({ unit: "reps", targetValue: 10 });
    expect(e.tags).toEqual(["conditioning"]);
    expect(e.metricKeys).toEqual(["agility_score"]);
  });

  it("requires the admin session to create", async () => {
    const res = await app.inject({ method: "POST", url: "/api/exercises", payload: newExercise });
    expect(res.statusCode).toBe(401);
  });

  it("rejects an invalid payload with a Zod error", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/exercises",
      headers: { cookie },
      payload: { ...newExercise, scoringConfig: { targetAttempts: 5 } },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects unknown metricKeys with a clear message", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/exercises",
      headers: { cookie },
      payload: { ...newExercise, metricKeys: ["made_up_metric"] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain("made_up_metric");
  });

  it("409s on a duplicate slug", async () => {
    await app.inject({ method: "POST", url: "/api/exercises", headers: { cookie }, payload: newExercise });
    const res = await app.inject({ method: "POST", url: "/api/exercises", headers: { cookie }, payload: newExercise });
    expect(res.statusCode).toBe(409);
  });

  it("updates an exercise via PATCH, reconciling metric links", async () => {
    const created = await app.inject({ method: "POST", url: "/api/exercises", headers: { cookie }, payload: newExercise });
    const id = created.json().id;

    const res = await app.inject({
      method: "PATCH",
      url: `/api/exercises/${id}`,
      headers: { cookie },
      payload: { ...newExercise, name: "Bench Hops (updated)", xpValue: 15, metricKeys: [] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: "Bench Hops (updated)", xpValue: 15, metricKeys: [], slug: "bench-hops" });
  });

  it("filters by sport, including generic exercises", async () => {
    await app.inject({ method: "POST", url: "/api/exercises", headers: { cookie }, payload: newExercise });
    await app.inject({
      method: "POST",
      url: "/api/exercises",
      headers: { cookie },
      payload: { slug: "generic-jumps", name: "Jumps", description: "d", instructions: "i", scoringType: "reps", scoringConfig: { unit: "reps" }, xpValue: 5 },
    });

    const baseball = await app.inject({ method: "GET", url: "/api/exercises?sport=baseball" });
    expect(baseball.json().map((e: { slug: string }) => e.slug).sort()).toEqual(["bench-hops", "generic-jumps"]);

    const soccer = await app.inject({ method: "GET", url: "/api/exercises?sport=soccer" });
    expect(soccer.json().map((e: { slug: string }) => e.slug)).toEqual(["generic-jumps"]);
  });
});
