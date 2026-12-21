import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { confirmEssay, essayQueue, essayReview } from "../essays/review";
import { aiAvailable } from "../grading/settings";
import { runAiGrade } from "../grading/run";
import { isUuid, readJson } from "../util";

export const essayRoutes = new Hono<AppEnv>();
essayRoutes.use("*", requireUser({ roles: ["teacher"] }));

const notFound = { error: "not_found" } as const;

function refOf(attemptId: string, number: string): { attemptId: string; number: number } | null {
  if (!isUuid(attemptId) || !/^[1-9]\d{0,5}$/.test(number)) return null;
  return { attemptId, number: Number(number) };
}

essayRoutes.get("/", async (c) => {
  const status = c.req.query("status") ?? "pending";
  if (status !== "pending" && status !== "confirmed") return c.json({ error: "invalid_query" }, 400);
  const q = await essayQueue(c.get("db"), c.get("user").id, {
    status,
    classId: c.req.query("classId") || null,
    cursor: c.req.query("cursor") || null,
  });
  c.header("Cache-Control", "no-store");
  return c.json(q);
});

essayRoutes.get("/:attemptId/:number", async (c) => {
  const ref = refOf(c.req.param("attemptId"), c.req.param("number"));
  if (!ref) return c.json(notFound, 404);
  const view = await essayReview(c.get("db"), c.get("user").id, ref, { available: await aiAvailable(c.get("db"), c.get("ai").secrets, c.get("user").id) });
  if (!view) return c.json(notFound, 404);
  c.header("Cache-Control", "no-store");
  return c.json(view);
});

essayRoutes.put("/:attemptId/:number", async (c) => {
  const ref = refOf(c.req.param("attemptId"), c.req.param("number"));
  if (!ref) return c.json(notFound, 404);
  const r = await confirmEssay(c.get("db"), c.get("user").id, ref, await readJson(c), c.get("now")());
  if ("error" in r) return c.json({ error: r.error }, r.error === "not_found" ? 404 : r.error === "invalid_body" ? 400 : 409);
  return c.json({ attemptStatus: r.attemptStatus, score: r.score });
});

essayRoutes.post("/:attemptId/:number/ai", async (c) => {
  const ref = refOf(c.req.param("attemptId"), c.req.param("number"));
  if (!ref) return c.json(notFound, 404);
  const r = await runAiGrade(c.get("db"), c.get("user").id, ref, {
    ai: c.get("ai"),
    requestOrigin: new URL(c.req.url).origin,
    now: c.get("now"),
  });
  c.header("Cache-Control", "no-store");
  if ("error" in r) return c.json({ error: r.error }, r.error === "not_found" ? 404 : 409);
  return c.json(r.view);
});
