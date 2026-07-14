import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";

async function loginCookie(app: FastifyInstance, password = "password"): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/admin/login",
    payload: { password },
  });
  expect(res.statusCode).toBe(200);
  const setCookie = res.headers["set-cookie"];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie!;
  return raw.split(";")[0];
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("athletes API with admin gate (default password)", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    delete process.env.ADMIN_PASSWORD; // default -> "password"
    await prisma.athlete.deleteMany();
    app = await buildApp({ logger: false });
  });

  afterEach(async () => {
    await app.close();
  });

  it("lists no athletes initially", async () => {
    const res = await app.inject({ method: "GET", url: "/api/athletes" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it("rejects athlete creation without an admin session", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/athletes",
      payload: { name: "Miles" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("rejects login with a wrong password", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/login",
      payload: { password: "nope" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("creates and lists an athlete once logged in", async () => {
    const cookie = await loginCookie(app);
    const created = await app.inject({
      method: "POST",
      url: "/api/athletes",
      headers: { cookie },
      payload: { name: "Miles", birthYear: 2015, avatarColor: "blue" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().name).toBe("Miles");

    const list = await app.inject({ method: "GET", url: "/api/athletes" });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0].birthYear).toBe(2015);
  });

  it("rejects an athlete with no name", async () => {
    const cookie = await loginCookie(app);
    const res = await app.inject({
      method: "POST",
      url: "/api/athletes",
      headers: { cookie },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it("reports session state via /api/admin/session", async () => {
    const anon = await app.inject({ method: "GET", url: "/api/admin/session" });
    expect(anon.json()).toEqual({ authenticated: false, gateEnabled: true });

    const cookie = await loginCookie(app);
    const authed = await app.inject({
      method: "GET",
      url: "/api/admin/session",
      headers: { cookie },
    });
    expect(authed.json()).toEqual({ authenticated: true, gateEnabled: true });
  });
});

describe("admin gate disabled (ADMIN_PASSWORD='')", () => {
  it("allows mutations without any login", async () => {
    process.env.ADMIN_PASSWORD = "";
    await prisma.athlete.deleteMany();
    const app = await buildApp({ logger: false });
    const res = await app.inject({
      method: "POST",
      url: "/api/athletes",
      payload: { name: "NoGate" },
    });
    expect(res.statusCode).toBe(201);
    await app.close();
    delete process.env.ADMIN_PASSWORD;
  });
});

describe("custom ADMIN_PASSWORD", () => {
  it("only accepts the configured password", async () => {
    process.env.ADMIN_PASSWORD = "s3cret";
    const app = await buildApp({ logger: false });
    const bad = await app.inject({
      method: "POST",
      url: "/api/admin/login",
      payload: { password: "password" },
    });
    expect(bad.statusCode).toBe(401);
    const cookie = await loginCookie(app, "s3cret");
    expect(cookie).toContain("rise_admin=");
    await app.close();
    delete process.env.ADMIN_PASSWORD;
  });
});
