import { MAX_QUESTIONS } from "@ttc/core";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { composeDraftExam } from "../bank/compose";
import { bankFacets, bankPage, bankQuestionDetail, parseBankQuery } from "../bank/query";
import { isObject, isUuid, readJson, stripInvisible } from "../util";

export const bankRoutes = new Hono<AppEnv>();
const teacherOnly = requireUser({ roles: ["teacher"] });

bankRoutes.get("/facets", teacherOnly, async (c) => c.json(await bankFacets(c.get("db"))));

bankRoutes.get("/questions", teacherOnly, async (c) => {
  const f = parseBankQuery(c.req.query(), { tags: c.req.queries("tags") });
  if (f === "invalid") return c.json({ error: "invalid_query" }, 400);
  c.header("Cache-Control", "no-store");
  return c.json(await bankPage(c.get("db"), c.get("user").id, f));
});

bankRoutes.get("/questions/:id", teacherOnly, async (c) => {
  const d = await bankQuestionDetail(c.get("db"), c.req.param("id"));
  if (!d) return c.json({ error: "not_found" }, 404);
  return c.json(d);
});

bankRoutes.post("/compose", teacherOnly, async (c) => {
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const title = typeof body.title === "string" ? stripInvisible(body.title) : "";
  const ids = body.questionIds;
  if (
    title.length < 1 ||
    title.length > 200 ||
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > MAX_QUESTIONS ||
    !ids.every((x): x is string => typeof x === "string" && isUuid(x)) ||
    new Set(ids.map((x) => x.toLowerCase())).size !== ids.length
  ) {
    return c.json({ error: "invalid_body" }, 400);
  }
  const r = await composeDraftExam(c.get("db"), {
    userId: c.get("user").id,
    title,
    ids: ids.map((x) => x.toLowerCase()),
    now: c.get("now")(),
    rand: c.get("rand"),
  });
  if (!r.ok) return c.json({ error: "invalid_body" }, 400);
  return c.json({ examId: r.examId, questionCount: r.questionCount }, 201);
});
