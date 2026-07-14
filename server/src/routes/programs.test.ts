import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";

let app: FastifyInstance;

beforeAll(async () => {
  await prisma.programTemplate.deleteMany();
  await prisma.programTemplate.createMany({
    data: [
      { slug: "prog-a", version: 1, sportId: "baseball", filePath: "/x/v1.json", contentHash: "h1", name: "Prog A" },
      { slug: "prog-a", version: 2, sportId: "baseball", filePath: "/x/v2.json", contentHash: "h2", name: "Prog A v2" },
      { slug: "prog-b", version: 1, sportId: "baseball", filePath: "/y/v1.json", contentHash: "h3", name: "Prog B" },
    ],
  });
  app = await buildApp({ logger: false });
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("GET /api/programs", () => {
  it("returns one entry per slug describing the latest version", async () => {
    const res = await app.inject({ method: "GET", url: "/api/programs" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveLength(2);
    const progA = body.find((p: { slug: string }) => p.slug === "prog-a");
    expect(progA).toMatchObject({ name: "Prog A v2", latestVersion: 2, versionCount: 2, sportId: "baseball" });
  });
});

describe("GET /api/programs/:slug/versions", () => {
  it("lists all versions newest-first", async () => {
    const res = await app.inject({ method: "GET", url: "/api/programs/prog-a/versions" });
    expect(res.statusCode).toBe(200);
    const versions = res.json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions[0].contentHash).toBe("h2");
  });

  it("404s for an unknown slug", async () => {
    const res = await app.inject({ method: "GET", url: "/api/programs/nope/versions" });
    expect(res.statusCode).toBe(404);
  });
});
