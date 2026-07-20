import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";

let app: FastifyInstance;
let cookie: string;

beforeAll(async () => {
  delete process.env.ADMIN_PASSWORD;
  app = await buildApp({ logger: false });
  const login = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "password" } });
  const setCookie = login.headers["set-cookie"];
  cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie!).split(";")[0];
});

beforeEach(async () => {
  await prisma.exerciseMetric.deleteMany();
  await prisma.metric.deleteMany();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("metrics API", () => {
  const velocity = { key: "pitch_velocity", label: "Pitch Velocity", unit: "mph", direction: "higher_is_better" };

  it("creates and lists metrics per sport", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/sports/baseball/metrics",
      headers: { cookie },
      payload: velocity,
    });
    expect(created.statusCode).toBe(201);

    const res = await app.inject({ method: "GET", url: "/api/sports/baseball/metrics" });
    expect(res.json()).toHaveLength(1);
    expect(res.json()[0]).toMatchObject({ sportId: "baseball", key: "pitch_velocity", direction: "higher_is_better" });

    const other = await app.inject({ method: "GET", url: "/api/sports/soccer/metrics" });
    expect(other.json()).toEqual([]);
  });

  it("accepts neutral metrics and rejects unknown directions", async () => {
    const neutral = await app.inject({
      method: "POST",
      url: "/api/sports/baseball/metrics",
      headers: { cookie },
      payload: { key: "height", label: "Height", unit: "in", direction: "neutral" },
    });
    expect(neutral.statusCode).toBe(201);
    expect(neutral.json().direction).toBe("neutral");

    const bad = await app.inject({
      method: "POST",
      url: "/api/sports/baseball/metrics",
      headers: { cookie },
      payload: { key: "vibe", label: "Vibe", unit: "vibes", direction: "sideways" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("409s on duplicate (sport, key)", async () => {
    await app.inject({ method: "POST", url: "/api/sports/baseball/metrics", headers: { cookie }, payload: velocity });
    const dup = await app.inject({ method: "POST", url: "/api/sports/baseball/metrics", headers: { cookie }, payload: velocity });
    expect(dup.statusCode).toBe(409);
  });

  it("requires admin for mutations", async () => {
    const res = await app.inject({ method: "POST", url: "/api/sports/baseball/metrics", payload: velocity });
    expect(res.statusCode).toBe(401);
  });

  it("PATCHes label/unit/direction but not identity", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/sports/baseball/metrics",
      headers: { cookie },
      payload: velocity,
    });
    const id = created.json().id;
    const res = await app.inject({
      method: "PATCH",
      url: `/api/metrics/${id}`,
      headers: { cookie },
      payload: { label: "Fastball Velo", direction: "neutral" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ key: "pitch_velocity", label: "Fastball Velo", direction: "neutral" });

    const bad = await app.inject({ method: "PATCH", url: `/api/metrics/${id}`, headers: { cookie }, payload: { key: "nope" } });
    expect(bad.statusCode).toBe(400);
  });
});
