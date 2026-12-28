import {
  EXAM_FORMAT,
  contentWarnings,
  hasVisibleContent,
  normalizeNfc,
  validateBundle,
  type Issue,
  type QuestionEditResult,
  type QuestionInput,
} from "@ttc/core";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import type { Db } from "../db/client";
import { regradeQuestionInTx } from "../attempts/regrade";
import { syncExamLibrary } from "../catalog/items";
import { assets, assignments, attempts, catalogItems, exams, questionGroups, questionRevisions, questions } from "../db/schema";
import {
  FLAG_TAG,
  assetIssues,
  groupToRow,
  imageRefs,
  questionToRow,
  rowToQuestion,
} from "../exams/mapping";
import { listQuestionRevisions } from "../exams/revisions";
import { isObject, isUniqueViolation, isUuid, readJson, sameJson, stripInvisible } from "../util";

export const examRoutes = new Hono<AppEnv>();

const manage = requireUser({ roles: ["teacher"] });
const importer = requireUser({ roles: ["teacher"], allowApiKey: true });

const STATUSES = ["draft", "published", "archived"] as const;

// ---------------------------------------------------------------- import

examRoutes.post("/import", importer, async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const raw = await readJson(c);
  if (raw === undefined) {
    return c.json({ error: "invalid_bundle", issues: [{ path: "", message: "body không phải JSON hợp lệ" }] }, 400);
  }
  const v = validateBundle(raw);
  if (!v.ok) return c.json({ error: "invalid_bundle", issues: v.issues }, 400);
  const bundle = v.bundle;

  const extra: Issue[] = [];
  bundle.questions.forEach((q, i) => {
    if (q.number > 100_000) extra.push({ path: `questions[${i}].number`, message: "số câu phải ≤ 100000" });
  });
  extra.push(...(await assetIssues(db, imageRefs(bundle))));
  if (extra.length) return c.json({ error: "invalid_bundle", issues: extra }, 400);

  const replace = c.req.query("replace") === "true";
  const headerSource = c.req.header("x-ttc-source");
  const source = headerSource === "cli" ? "cli" : user.via === "api_key" ? "api" : "web";
  const m = bundle.exam;
  const meta = {
    title: stripInvisible(m.title) || m.title,
    description: m.description ?? null,
    tags: m.tags ?? [],
    status: "draft" as const, // luôn là nháp, bất kể bundle nói gì
    source,
    durationMinutes: m.durationMinutes ?? null,
    scale: m.scale ?? null,
    tfScale: m.tfScale ?? null,
    catalogPath: m.catalog ?? null, // chỉ là gợi ý, không tự xếp
    createdBy: user.id,
    publishedAt: null,
  };

  let outcome: { conflict: string } | { hasAttempts: string } | { examId: string };
  try {
    outcome = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(exams).where(eq(exams.code, m.code)).for("update");
      let examId: string;
      if (existing) {
        if (!replace || existing.status !== "draft") return { conflict: existing.id };
        const [used] = await tx
          .select({ id: attempts.id })
          .from(attempts)
          .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
          .where(eq(assignments.examId, existing.id))
          .limit(1);
        if (used) return { hasAttempts: existing.id };
        await tx.update(exams).set(meta).where(eq(exams.id, existing.id));
        await tx.delete(questions).where(eq(questions.examId, existing.id));
        await tx.delete(questionGroups).where(eq(questionGroups.examId, existing.id));
        examId = existing.id;
      } else {
        const [row] = await tx
          .insert(exams)
          .values({ ...meta, code: m.code, createdAt: c.get("now")() })
          .returning({ id: exams.id });
        examId = row!.id;
      }
      const groupIds = new Map<string, string>();
      if (bundle.groups.length) {
        const rows = await tx
          .insert(questionGroups)
          .values(bundle.groups.map((g) => groupToRow(g, examId)))
          .returning({ id: questionGroups.id, key: questionGroups.key });
        rows.forEach((r) => groupIds.set(r.key, r.id));
      }
      await tx
        .insert(questions)
        .values(bundle.questions.map((q) => questionToRow(q, examId, q.groupId ? (groupIds.get(q.groupId) ?? null) : null)));
      return { examId };
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      // Hai request import cùng `code` chạy song song.
      const [ex] = await db.select({ id: exams.id }).from(exams).where(eq(exams.code, m.code));
      return c.json({ error: "code_exists", examId: ex?.id ?? null }, 409);
    }
    throw e;
  }
  if ("conflict" in outcome) return c.json({ error: "code_exists", examId: outcome.conflict }, 409);
  if ("hasAttempts" in outcome) return c.json({ error: "exam_has_attempts", examId: outcome.hasAttempts }, 409);
  if (replace) await syncExamLibrary(db, outcome.examId);
  return c.json({ examId: outcome.examId, status: "draft", questionCount: bundle.questions.length }, 201);
});

// ---------------------------------------------------------------- list / detail

// Viết tay tên bảng/cột: Drizzle bỏ tiền tố bảng của cột trong select một-bảng, làm subquery tương quan sai.
const questionCount = sql<number>`(select count(*)::int from questions qc where qc.exam_id = exams.id)`;
const flaggedCount = sql<number>`(select count(*)::int from questions qf where qf.exam_id = exams.id and ${FLAG_TAG} = any(qf.tags))`;

examRoutes.get("/", manage, async (c) => {
  const status = c.req.query("status");
  if (status && !(STATUSES as readonly string[]).includes(status)) {
    return c.json({ error: "invalid_query", message: "status không hợp lệ" }, 400);
  }
  const q = c.req.query("q")?.trim();
  const conds = [];
  if (status) conds.push(eq(exams.status, status));
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(or(ilike(exams.title, like), ilike(exams.code, like))!);
  }
  const items = await c
    .get("db")
    .select({
      id: exams.id,
      code: exams.code,
      title: exams.title,
      status: exams.status,
      source: exams.source,
      questionCount,
      flaggedCount,
      createdAt: exams.createdAt,
      publishedAt: exams.publishedAt,
    })
    .from(exams)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(exams.createdAt), asc(exams.id));
  return c.json({ items });
});

async function loadExam(db: Db, id: string) {
  if (!isUuid(id)) return null;
  const [e] = await db.select().from(exams).where(eq(exams.id, id));
  return e ?? null;
}

function examMeta(e: typeof exams.$inferSelect) {
  const out: Record<string, unknown> = {
    id: e.id,
    title: e.title,
    code: e.code,
    tags: e.tags,
    status: e.status,
    source: e.source,
    createdAt: e.createdAt,
    publishedAt: e.publishedAt,
    catalogPath: e.catalogPath,
  };
  if (e.durationMinutes != null) out.durationMinutes = e.durationMinutes;
  if (e.description != null) out.description = e.description;
  if (e.scale != null) out.scale = e.scale;
  if (e.tfScale != null) out.tfScale = e.tfScale;
  return out;
}

examRoutes.get("/:id", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  if (!e) return c.json({ error: "not_found" }, 404);
  const groupRows = await db.select().from(questionGroups).where(eq(questionGroups.examId, e.id));
  const qRows = await db.select().from(questions).where(eq(questions.examId, e.id)).orderBy(asc(questions.number));
  const keyById = new Map(groupRows.map((g) => [g.id, g.key]));
  const firstUse = new Map<string, number>();
  for (const r of qRows) {
    const k = r.groupId ? keyById.get(r.groupId) : undefined;
    if (k !== undefined && !firstUse.has(k)) firstUse.set(k, r.number);
  }
  const groups = groupRows
    .map((g) => ({ id: g.key, content: g.content }))
    .sort((a, b) => (firstUse.get(a.id) ?? Infinity) - (firstUse.get(b.id) ?? Infinity) || a.id.localeCompare(b.id));
  return c.json({
    exam: examMeta(e),
    groups,
    questions: qRows.map((r) => rowToQuestion(r, r.groupId ? (keyById.get(r.groupId) ?? null) : null)),
  });
});

// ---------------------------------------------------------------- edit meta

examRoutes.patch("/:id", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  if (!e) return c.json({ error: "not_found" }, 404);
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const allowed = new Set(["title", "durationMinutes", "tags", "description"]);
  const issues: Issue[] = [];
  for (const k of Object.keys(body)) if (!allowed.has(k)) issues.push({ path: k, message: "trường không được phép sửa" });
  const set: Partial<typeof exams.$inferInsert> = {};
  if ("title" in body) {
    if (typeof body.title !== "string" || !stripInvisible(body.title)) issues.push({ path: "title", message: "phải là chuỗi không rỗng" });
    else set.title = stripInvisible(body.title);
  }
  if ("durationMinutes" in body) {
    const d = body.durationMinutes;
    if (d === null) set.durationMinutes = null;
    else if (typeof d === "number" && Number.isInteger(d) && d > 0 && d <= 100_000) set.durationMinutes = d;
    else issues.push({ path: "durationMinutes", message: "phải là số nguyên dương hoặc null" });
  }
  if ("tags" in body) {
    if (Array.isArray(body.tags) && body.tags.every((t) => typeof t === "string")) set.tags = normalizeNfc(body.tags as string[]);
    else issues.push({ path: "tags", message: "phải là mảng chuỗi" });
  }
  if ("description" in body) {
    if (body.description === null) set.description = null;
    else if (typeof body.description === "string") set.description = body.description.normalize("NFC");
    else issues.push({ path: "description", message: "phải là chuỗi hoặc null" });
  }
  if (issues.length) return c.json({ error: "invalid_body", issues }, 400);
  if (Object.keys(set).length === 0) return c.json({ error: "invalid_body", issues: [{ path: "", message: "không có trường nào để sửa" }] }, 400);
  const [updated] = await db.update(exams).set(set).where(eq(exams.id, e.id)).returning();
  if (set.title !== undefined || set.durationMinutes !== undefined) await syncExamLibrary(db, e.id);
  return c.json({ exam: examMeta(updated!) });
});

// ---------------------------------------------------------------- publish / unpublish / delete

examRoutes.post("/:id/publish", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  if (!e) return c.json({ error: "not_found" }, 404);
  if (e.status === "published") return c.json({ status: "published" });
  if (c.req.query("force") !== "true") {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(questions)
      .where(and(eq(questions.examId, e.id), sql`${FLAG_TAG} = any(${questions.tags})`));
    if (r!.n > 0) return c.json({ error: "has_flagged_questions", count: r!.n }, 409);
  }
  await db.update(exams).set({ status: "published", publishedAt: c.get("now")() }).where(eq(exams.id, e.id));
  return c.json({ status: "published" });
});

async function isAssigned(db: Db, examId: string): Promise<boolean> {
  // Assignment ẩn của thư viện không tính: việc chặn xoá do `exam_in_library` lo.
  const [r] = await db
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.examId, examId), sql`${assignments.audience} <> 'library'`))
    .limit(1);
  return !!r;
}

examRoutes.post("/:id/unpublish", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  if (!e) return c.json({ error: "not_found" }, 404);
  if (e.status === "draft") return c.json({ status: "draft" });
  if (e.status !== "published") return c.json({ error: "not_published" }, 409);
  if (await isAssigned(db, e.id)) return c.json({ error: "exam_assigned" }, 409);
  await db.update(exams).set({ status: "draft", publishedAt: null }).where(eq(exams.id, e.id));
  return c.json({ status: "draft" });
});

examRoutes.delete("/:id", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  if (!e) return c.json({ error: "not_found" }, 404);
  if (await isAssigned(db, e.id)) return c.json({ error: "exam_assigned" }, 409);
  if (e.status !== "draft") return c.json({ error: "not_draft" }, 409);
  // Lối tắt 'graded' không có assignment nên `isAssigned` không thấy; khoá ngoại sẽ chặn xoá.
  const [placed] = await db.select({ id: catalogItems.id }).from(catalogItems).where(eq(catalogItems.examId, e.id)).limit(1);
  const [leftover] = await db
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.examId, e.id), eq(assignments.audience, "library")))
    .limit(1);
  if (placed || leftover) return c.json({ error: "exam_in_library" }, 409);
  const gone = await db
    .delete(exams)
    .where(and(eq(exams.id, e.id), eq(exams.status, "draft")))
    .returning({ id: exams.id });
  if (gone.length === 0) return c.json({ error: "not_draft" }, 409);
  return c.body(null, 204);
});

// ---------------------------------------------------------------- edit a question

const EDITABLE = ["content", "choices", "statements", "answer", "accept", "rubric", "tags", "level", "solution", "videoUrl"];
/** Trường được xoá bằng cách gửi null. */
const CLEARABLE = ["accept", "level", "solution"];
/** Trường chứa block: ảnh trong trường vừa sửa phải trỏ tới asset có thật. */
const BLOCK_FIELDS = ["content", "choices", "statements", "solution"];

/** Đề bài, phương án, ý vừa sửa không được để trống (schema import cho phép mảng rỗng). */
function blankIssues(q: QuestionInput, sent: Record<string, unknown>): Issue[] {
  const fields: [string, Parameters<typeof hasVisibleContent>[0]][] = [];
  if ("content" in sent) fields.push(["content", q.content]);
  if ("choices" in sent && q.type === "mcq") q.choices.forEach((b, i) => fields.push([`choices[${i}]`, b]));
  if ("statements" in sent && q.type === "true_false") q.statements.forEach((b, i) => fields.push([`statements[${i}]`, b]));
  return fields.filter(([, b]) => !hasVisibleContent(b)).map(([path]) => ({ path, message: "không được để trống" }));
}

const ASSET_ID_RE = /^asset:([0-9a-f-]{36})$/i;

async function smallAssetWarnings(db: Db, refs: { path: string; src: string }[]): Promise<Issue[]> {
  const parsed = refs
    .map((ref) => {
      const m = ASSET_ID_RE.exec(ref.src);
      return { ref, id: m && isUuid(m[1]!) ? m[1]!.toLowerCase() : null };
    })
    .filter((x): x is { ref: { path: string; src: string }; id: string } => x.id !== null);
  if (parsed.length === 0) return [];
  const ids = [...new Set(parsed.map((p) => p.id))];
  const rows = await db.select({ id: assets.id, bytes: assets.bytes }).from(assets).where(inArray(assets.id, ids));
  const bytesById = new Map(rows.map((r) => [r.id, r.bytes]));
  const out: Issue[] = [];
  for (const { ref, id } of parsed) {
    const bytes = bytesById.get(id);
    if (bytes !== undefined && bytes < 200) {
      out.push({
        path: ref.path.replace(/^questions\[0\]\./, "").replace(/\.src$/, ""),
        message: "Ảnh gần như trống (dưới 200 byte).",
      });
    }
  }
  return out;
}

examRoutes.get("/:id/questions/:number/revisions", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  const num = Number(c.req.param("number"));
  if (!e || !Number.isInteger(num) || num < 1 || num > 100_000) return c.json({ error: "not_found" }, 404);
  const [row] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.examId, e.id), eq(questions.number, num)));
  if (!row) return c.json({ error: "not_found" }, 404);
  let groupKey: string | null = null;
  if (row.groupId) {
    const [g] = await db.select({ key: questionGroups.key }).from(questionGroups).where(eq(questionGroups.id, row.groupId));
    if (g) groupKey = g.key;
  }
  const items = await listQuestionRevisions(db, e.id, row, groupKey);
  return c.json({ items });
});

examRoutes.patch("/:id/questions/:number", manage, async (c) => {
  const db = c.get("db");
  const e = await loadExam(db, c.req.param("id"));
  const num = Number(c.req.param("number"));
  if (!e || !Number.isInteger(num) || num < 1 || num > 100_000) return c.json({ error: "not_found" }, 404);
  const dryRun = c.req.query("dryRun") === "true";
  const rawBody = await readJson(c);
  if (!isObject(rawBody)) return c.json({ error: "invalid_body" }, 400);

  let regrade: boolean | undefined;
  const body: Record<string, unknown> = { ...rawBody };
  if ("regrade" in body) {
    if (typeof body.regrade !== "boolean") {
      return c.json({ error: "invalid_body", issues: [{ path: "regrade", message: "phải là boolean" }] }, 400);
    }
    regrade = body.regrade;
    delete body.regrade;
  }

  const unknown = Object.keys(body).filter((k) => !EDITABLE.includes(k));
  if (unknown.length) {
    return c.json({ error: "invalid_body", issues: unknown.map((k) => ({ path: k, message: "trường không được phép sửa" })) }, 400);
  }
  if (Object.keys(body).length === 0) {
    return c.json({ error: "invalid_body", issues: [{ path: "", message: "không có trường nào để sửa" }] }, 400);
  }

  const result = await db.transaction(async (tx) => {
    const [ex] = dryRun
      ? await tx.select().from(exams).where(eq(exams.id, e.id))
      : await tx.select().from(exams).where(eq(exams.id, e.id)).for("update");
    if (!ex) return null;
    const [row] = dryRun
      ? await tx
          .select()
          .from(questions)
          .where(and(eq(questions.examId, ex.id), eq(questions.number, num)))
      : await tx
          .select()
          .from(questions)
          .where(and(eq(questions.examId, ex.id), eq(questions.number, num)))
          .for("update");
    if (!row) return null;

    // Zod bỏ qua khoá lạ, nên phải tự chặn phương án/ý gửi cho loại câu khác.
    const wrongType = [
      ...("choices" in body && row.type !== "mcq" ? ["choices"] : []),
      ...("statements" in body && row.type !== "true_false" ? ["statements"] : []),
      ...("rubric" in body && row.type !== "essay" ? ["rubric"] : []),
      ...(row.type === "essay" ? ["answer", "accept"].filter((k) => k in body) : []),
    ];
    if (wrongType.length) {
      return { issues: wrongType.map((path) => ({ path, message: "loại câu này không có trường đó" })) };
    }

    const [counts] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        inProgress: sql<number>`count(*) filter (where ${attempts.status} = 'in_progress')::int`,
      })
      .from(attempts)
      .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
      .where(eq(assignments.examId, ex.id));
    const totalAttempts = counts!.total;
    const inProgressAttempts = counts!.inProgress;

    if (row.type === "essay" && "rubric" in body && totalAttempts > 0) {
      // Đã có bất kỳ bài làm nào của đề (kể cả đang làm dở) thì không đổi thang chấm nữa.
      return { locked: true as const };
    }

    let group: { key: string; content: unknown } | null = null;
    if (row.groupId) {
      const [g] = await tx.select().from(questionGroups).where(eq(questionGroups.id, row.groupId));
      if (g) group = { key: g.key, content: g.content };
    }
    const merged: Record<string, unknown> = { ...rowToQuestion(row, group?.key ?? null) };
    if (row.type === "essay") delete merged.points; // điểm câu tự luận luôn là tổng thang chấm
    for (const k of EDITABLE) {
      if (!(k in body)) continue;
      if (body[k] === null && CLEARABLE.includes(k)) delete merged[k];
      else merged[k] = body[k];
    }
    const v = validateBundle({
      format: EXAM_FORMAT,
      exam: { title: "x", code: "xx" },
      groups: group ? [{ id: group.key, content: group.content }] : [],
      questions: [merged],
    });
    if (!v.ok) {
      const issues = v.issues.map((i) => ({ ...i, path: i.path.replace(/^questions\[0\]\.?/, "") }));
      return { issues };
    }
    const q = v.bundle.questions[0]!;
    const sentBlocks = BLOCK_FIELDS.filter((k) => k in body);
    const issues = blankIssues(q, body);
    const qImageRefs = imageRefs(v.bundle).filter((r) => r.path.startsWith("questions[0]."));
    if (sentBlocks.length) {
      const refs = qImageRefs.filter((r) => sentBlocks.some((k) => r.path.startsWith(`questions[0].${k}`)));
      issues.push(...(await assetIssues(tx as unknown as Db, refs)).map((i) => ({ ...i, path: i.path.replace(/^questions\[0\]\./, "") })));
    }
    if (issues.length) return { issues };

    const warnings: Issue[] = [
      ...contentWarnings(q),
      ...(await smallAssetWarnings(tx as unknown as Db, qImageRefs)),
    ];

    // Chỉ ghi cột có trong body (cộng search_text): cột khác giữ nguyên, không ghi đè lần sửa khác.
    const next = questionToRow(q, ex.id, row.groupId);
    const contentChanged =
      ("content" in body && !sameJson(next.content, row.content)) ||
      ("choices" in body && !sameJson(next.choices, row.choices)) ||
      ("statements" in body && !sameJson(next.statements, row.statements));
    const keyChanged =
      ("answer" in body && !sameJson(next.answer, row.answer)) ||
      ("accept" in body && !sameJson(next.accept, row.accept));

    if (keyChanged && totalAttempts > 0 && regrade === undefined && !dryRun) {
      return { regradeRequired: totalAttempts };
    }

    const versioned = ex.status === "published" || totalAttempts > 0;
    const shouldRegrade = keyChanged && regrade === true && totalAttempts > 0;
    const newRevision = versioned && (contentChanged || (keyChanged && !shouldRegrade));

    const set: Partial<typeof next> = { searchText: next.searchText };
    for (const k of EDITABLE) if (k in body) Object.assign(set, { [k]: next[k as keyof typeof next] });
    if ("rubric" in body) set.points = next.points;

    const impact = { attempts: totalAttempts, inProgress: inProgressAttempts, newRevision };
    if (dryRun) {
      return {
        question: rowToQuestion({ ...row, ...set }, group?.key ?? null),
        regraded: 0,
        skipped: 0,
        warnings,
        impact,
      };
    }

    if (newRevision) {
      await tx.insert(questionRevisions).values({
        questionId: row.id,
        lastRevision: ex.revision,
        content: row.content,
        choices: row.choices,
        statements: row.statements,
        answer: row.answer,
        accept: row.accept,
        solution: row.solution,
        replacedAt: c.get("now")(),
        replacedBy: c.get("user").id,
      });
      await tx.update(exams).set({ revision: ex.revision + 1 }).where(eq(exams.id, ex.id));
    }

    const [updated] = await tx.update(questions).set(set).where(eq(questions.id, row.id)).returning();

    if (shouldRegrade) {
      const oldRevs = await tx.select().from(questionRevisions).where(eq(questionRevisions.questionId, row.id));
      for (const rev of oldRevs) {
        if (sameJson(rev.choices, updated!.choices) && sameJson(rev.statements, updated!.statements)) {
          await tx
            .update(questionRevisions)
            .set({ answer: updated!.answer, accept: updated!.accept })
            .where(and(eq(questionRevisions.questionId, rev.questionId), eq(questionRevisions.lastRevision, rev.lastRevision)));
        }
      }
    }

    const { regraded, skipped } = shouldRegrade
      ? await regradeQuestionInTx(tx as unknown as Db, ex.id, num)
      : { regraded: 0, skipped: 0 };

    return {
      question: rowToQuestion(updated!, group?.key ?? null),
      regraded,
      skipped,
      warnings,
      impact,
    };
  });
  if (!result) return c.json({ error: "not_found" }, 404);
  if ("locked" in result) return c.json({ error: "rubric_locked" }, 409);
  if ("regradeRequired" in result) return c.json({ error: "regrade_choice_required", attempts: result.regradeRequired }, 409);
  if ("issues" in result) return c.json({ error: "invalid_question", issues: result.issues }, 400);

  const payload: QuestionEditResult = {
    question: result.question,
    regraded: result.regraded,
    skipped: result.skipped,
    warnings: result.warnings,
    impact: result.impact,
  };
  return c.json(payload);
});
