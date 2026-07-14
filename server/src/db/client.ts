import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

/** Enable WAL mode (architecture.md §1) — safe to run repeatedly. */
export async function initDb(): Promise<void> {
  await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;");
}
