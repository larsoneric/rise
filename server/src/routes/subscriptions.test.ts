/**
 * M5 server surface: metric subscriptions (admin toggle), the child metrics
 * read (subscription-driven visibility per §9), kid-logged entries, theme
 * reads, and athlete preference PATCH (hue picker).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";

let app: FastifyInstance;
let cookie: string;
let athleteId: string;
let velocityId: string;
let weightId: string;

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-subs-"));
  process.env.DATA_PATH = dataDir;
  fs.mkdirSync(path.join(dataDir, "themes", "color"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "themes", "sport"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "themes", "color", "blue.json"),
    JSON.stringify({ id: "blue", displayName: "Blue", baseColor: "#1d4ed8" }),
  );
  fs.writeFileSync(
    path.join(dataDir, "themes", "color", "pink.json"),
    JSON.stringify({ id: "pink", displayName: "Pink", baseColor: "#be185d" }),
  );
  fs.writeFileSync(
    path.join(dataDir, "themes", "sport", "baseball-theme.json"),
    JSON.stringify({ id: "baseball-theme", displayName: "Baseball", terminology: { workout: "Training Session" }, iconSetKey: "baseball" }),
  );
  fs.writeFileSync(path.join(dataDir, "themes", "color", "broken.json"), "{ nope");

  delete process.env.ADMIN_PASSWORD;
  app = await buildApp({ logger: false });
  const login = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "password" } });
  const setCookie = login.headers["set-cookie"];
  cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie!).split(";")[0];
});

beforeEach(async () => {
  await prisma.metricEntry.deleteMany();
  await prisma.athleteMetricSubscription.deleteMany();
  await prisma.exerciseMetric.deleteMany();
  await prisma.metric.deleteMany();
  await prisma.athlete.deleteMany();
  athleteId = (await prisma.athlete.create({ data: { name: "Subs Kid" } })).id;
  velocityId = (
    await prisma.metric.create({
      data: { sportId: "baseball", key: "pitch_velocity", label: "Pitch Velocity", unit: "mph", direction: "higher_is_better" },
    })
  ).id;
  weightId = (
    await prisma.metric.create({
      data: { sportId: "baseball", key: "weight", label: "Weight", unit: "lb", direction: "neutral" },
    })
  ).id;
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("metric subscriptions", () => {
  it("lists every metric with the athlete's subscribed flag", async () => {
    await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metric-subscriptions`,
      headers: { cookie },
      payload: { metricId: velocityId, subscribed: true },
    });
    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/metric-subscriptions` });
    const body = res.json();
    expect(body).toHaveLength(2);
    expect(body.find((m: { key: string }) => m.key === "pitch_velocity").subscribed).toBe(true);
    expect(body.find((m: { key: string }) => m.key === "weight").subscribed).toBe(false);
  });

  it("toggling requires the admin session", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metric-subscriptions`,
      payload: { metricId: velocityId, subscribed: true },
    });
    expect(res.statusCode).toBe(401);
  });

  it("only SUBSCRIBED metrics appear in the athlete's metrics list (§9)", async () => {
    await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metric-subscriptions`,
      headers: { cookie },
      payload: { metricId: weightId, subscribed: true },
    });

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/metrics` });
    const keys = res.json().map((m: { key: string }) => m.key);
    expect(keys).toEqual(["weight"]); // velocity NOT subscribed -> absent

    // unsubscribe -> disappears again
    await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metric-subscriptions`,
      headers: { cookie },
      payload: { metricId: weightId, subscribed: false },
    });
    expect((await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/metrics` })).json()).toEqual([]);
  });

  it("toggling on twice is idempotent", async () => {
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({
        method: "POST",
        url: `/api/athletes/${athleteId}/metric-subscriptions`,
        headers: { cookie },
        payload: { metricId: velocityId, subscribed: true },
      });
      expect(res.statusCode).toBe(200);
    }
    expect(await prisma.athleteMetricSubscription.count()).toBe(1);
  });
});

describe("manual metric entries (kid-initiated)", () => {
  it("logs an entry for a subscribed metric without admin auth", async () => {
    await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metric-subscriptions`,
      headers: { cookie },
      payload: { metricId: velocityId, subscribed: true },
    });

    const res = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metrics/entries`,
      payload: { metricKey: "pitch_velocity", value: 51.5 },
    });
    expect(res.statusCode).toBe(201);

    const list = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/metrics` });
    const velocity = list.json().find((m: { key: string }) => m.key === "pitch_velocity");
    expect(velocity.entries).toHaveLength(1);
    expect(velocity.entries[0].value).toBe(51.5);

    const row = await prisma.metricEntry.findFirstOrThrow();
    expect(row.source).toBe("manual");
  });

  it("rejects entries for unsubscribed metrics and bad values", async () => {
    const unsubscribed = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metrics/entries`,
      payload: { metricKey: "pitch_velocity", value: 50 },
    });
    expect(unsubscribed.statusCode).toBe(400);
    expect(unsubscribed.json().error).toContain("not subscribed");

    const bad = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/metrics/entries`,
      payload: { metricKey: "pitch_velocity", value: "fast" },
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe("theme reads", () => {
  it("returns color and sport themes from /data, skipping unparseable files", async () => {
    const colors = await app.inject({ method: "GET", url: "/api/themes/color" });
    const ids = colors.json().map((t: { id: string }) => t.id).sort();
    expect(ids).toEqual(["blue", "pink"]); // broken.json skipped

    const sports = await app.inject({ method: "GET", url: "/api/themes/sport" });
    expect(sports.json()[0]).toMatchObject({ id: "baseball-theme", terminology: { workout: "Training Session" } });
  });
});

describe("POST /api/themes/:type (M7 admin Themes page)", () => {
  it("requires admin, validates against the schema, writes the file, and GET reflects it", async () => {
    const edited = { id: "pink", displayName: "Hot Pink", baseColor: "#ff2d78" };

    const noAuth = await app.inject({ method: "POST", url: "/api/themes/color", payload: edited });
    expect(noAuth.statusCode).toBe(401);

    const bad = await app.inject({
      method: "POST",
      url: "/api/themes/color",
      headers: { cookie },
      payload: { id: "pink", displayName: "Bad", baseColor: "not-a-color" },
    });
    expect(bad.statusCode).toBe(400);

    const badType = await app.inject({ method: "POST", url: "/api/themes/nope", headers: { cookie }, payload: edited });
    expect(badType.statusCode).toBe(400);

    const ok = await app.inject({ method: "POST", url: "/api/themes/color", headers: { cookie }, payload: edited });
    expect(ok.statusCode).toBe(200);

    const colors = await app.inject({ method: "GET", url: "/api/themes/color" });
    const pink = colors.json().find((t: { id: string }) => t.id === "pink");
    expect(pink).toMatchObject({ displayName: "Hot Pink", baseColor: "#ff2d78" });
  });

  it("writes sport themes with terminology edits", async () => {
    const edited = {
      id: "baseball-theme",
      displayName: "Baseball",
      terminology: { workout: "Ballgame Prep" },
      iconSetKey: "baseball",
    };
    const ok = await app.inject({ method: "POST", url: "/api/themes/sport", headers: { cookie }, payload: edited });
    expect(ok.statusCode).toBe(200);
    const sports = await app.inject({ method: "GET", url: "/api/themes/sport" });
    expect(sports.json().find((t: { id: string }) => t.id === "baseball-theme").terminology.workout).toBe("Ballgame Prep");
  });
});

describe("PATCH /api/athletes/:id (hue picker)", () => {
  it("shallow-merges preferences and requires admin", async () => {
    const noAuth = await app.inject({
      method: "PATCH",
      url: `/api/athletes/${athleteId}`,
      payload: { preferences: { colorThemeId: "pink" } },
    });
    expect(noAuth.statusCode).toBe(401);

    await prisma.athlete.update({ where: { id: athleteId }, data: { preferences: JSON.stringify({ units: "imperial" }) } });
    const res = await app.inject({
      method: "PATCH",
      url: `/api/athletes/${athleteId}`,
      headers: { cookie },
      payload: { preferences: { colorThemeId: "pink" } },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.json().preferences)).toEqual({ units: "imperial", colorThemeId: "pink" }); // merged, not replaced
  });
});
