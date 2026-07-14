import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fastifyCookie from "@fastify/cookie";
import fp from "fastify-plugin";

const COOKIE_NAME = "rise_admin";
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60; // short-lived household session

declare module "fastify" {
  interface FastifyContextConfig {
    /**
     * Mutating /api/* routes are admin-gated by default (architecture.md §10).
     * Kid-initiated mutations (workout complete/excuse/reschedule, check-ins,
     * metric entries — M3+) opt out with `config: { childSafe: true }`.
     */
    childSafe?: boolean;
  }
}

/** ADMIN_PASSWORD: unset -> "password" (default); empty string -> gate disabled entirely. */
export function resolveAdminPassword(raw: string | undefined): string {
  return raw === undefined ? "password" : raw;
}

function passwordsMatch(supplied: string, expected: string): boolean {
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function adminAuthPlugin(app: FastifyInstance): Promise<void> {
  const password = resolveAdminPassword(process.env.ADMIN_PASSWORD);
  const gateEnabled = password !== "";

  // Cookie-signing secret derived from the password so sessions survive restarts.
  // This is a household LAN gate, not real security (architecture.md §10).
  const secret = createHash("sha256").update(`rise-admin-gate:${password}`).digest("hex");
  await app.register(fastifyCookie, { secret });

  const isAuthenticated = (req: FastifyRequest): boolean => {
    if (!gateEnabled) return true;
    const raw = req.cookies[COOKIE_NAME];
    if (!raw) return false;
    const unsigned = req.unsignCookie(raw);
    return unsigned.valid && unsigned.value === "ok";
  };

  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    if (!gateEnabled) return;
    const url = req.url.split("?")[0];
    if (!url.startsWith("/api/")) return; // SPA assets stay public; the admin UI prompts client-side
    if (url === "/api/admin/login" || url === "/api/admin/session") return;
    const mutating = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    if (!mutating) return;
    if (req.routeOptions?.config?.childSafe) return;
    if (!isAuthenticated(req)) {
      return reply.code(401).send({ error: "admin authentication required" });
    }
  });

  app.post<{ Body: { password?: string } }>("/api/admin/login", async (req, reply) => {
    if (!gateEnabled) return { authenticated: true, gateEnabled };
    const supplied = req.body?.password ?? "";
    if (!passwordsMatch(supplied, password)) {
      req.log.info("admin login rejected");
      return reply.code(401).send({ error: "wrong password" });
    }
    req.log.info("admin login accepted");
    reply.setCookie(COOKIE_NAME, "ok", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      signed: true,
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    return { authenticated: true, gateEnabled };
  });

  app.get("/api/admin/session", async (req) => ({
    authenticated: isAuthenticated(req),
    gateEnabled,
  }));

  app.post("/api/admin/logout", async (_req, reply) => {
    reply.clearCookie(COOKIE_NAME, { path: "/" });
    return { authenticated: false, gateEnabled };
  });
}

export default fp(adminAuthPlugin, { name: "adminAuth" });
