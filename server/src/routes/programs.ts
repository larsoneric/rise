import type { FastifyInstance } from "fastify";
import { prisma } from "../db/client.js";

export default async function programRoutes(app: FastifyInstance): Promise<void> {
  // One entry per slug, describing the latest version. Read-only by design —
  // content ingestion is exclusively the contentPackLoader sync (architecture.md §10).
  app.get("/api/programs", async () => {
    const templates = await prisma.programTemplate.findMany({
      orderBy: [{ slug: "asc" }, { version: "desc" }],
    });
    const bySlug = new Map<string, { slug: string; name: string; sportId: string; latestVersion: number; versionCount: number; importedAt: Date }>();
    for (const t of templates) {
      const entry = bySlug.get(t.slug);
      if (!entry) {
        bySlug.set(t.slug, {
          slug: t.slug,
          name: t.name,
          sportId: t.sportId,
          latestVersion: t.version,
          versionCount: 1,
          importedAt: t.importedAt,
        });
      } else {
        entry.versionCount += 1;
      }
    }
    return [...bySlug.values()];
  });

  app.get<{ Params: { slug: string } }>("/api/programs/:slug/versions", async (req, reply) => {
    const versions = await prisma.programTemplate.findMany({
      where: { slug: req.params.slug },
      orderBy: { version: "desc" },
      select: { id: true, slug: true, version: true, name: true, sportId: true, contentHash: true, importedAt: true },
    });
    if (versions.length === 0) return reply.code(404).send({ error: `no program with slug "${req.params.slug}"` });
    return versions;
  });
}
