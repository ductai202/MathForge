import { FLAG_TAG, questionSearchText, rubricTotal, type Block, type ExamBundle, type Issue, type QuestionInput } from "@ttc/core";
import { inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { assets, questionGroups, questions } from "../db/schema";
import { isUuid } from "../util";

export { FLAG_TAG };
const ASSET_RE = /^asset:([0-9a-f-]{36})$/i;

export type ImageRef = { path: string; src: string };

function refsOf(blocks: Block[] | undefined, base: string, out: ImageRef[]) {
  (blocks ?? []).forEach((b, j) => {
    if (b.type === "image") out.push({ path: `${base}[${j}].src`, src: b.src });
  });
}

/** Mọi block ảnh trong bundle kèm `path` chính xác (để báo lỗi cho AI tự sửa). */
export function imageRefs(bundle: ExamBundle): ImageRef[] {
  const out: ImageRef[] = [];
  bundle.groups.forEach((g, i) => refsOf(g.content, `groups[${i}].content`, out));
  bundle.questions.forEach((q, i) => {
    const p = `questions[${i}]`;
    refsOf(q.content, `${p}.content`, out);
    refsOf(q.solution, `${p}.solution`, out);
    if (q.type === "mcq") q.choices.forEach((c, k) => refsOf(c, `${p}.choices[${k}]`, out));
    if (q.type === "true_false") q.statements.forEach((c, k) => refsOf(c, `${p}.statements[${k}]`, out));
  });
  return out;
}

/** Ảnh phải là `asset:<uuid>` của asset đã tồn tại. */
export async function assetIssues(db: Db, refs: ImageRef[]): Promise<Issue[]> {
  const issues: Issue[] = [];
  const ids = new Set<string>();
  const parsed: { ref: ImageRef; id: string | null }[] = refs.map((ref) => {
    const m = ASSET_RE.exec(ref.src);
    const id = m && isUuid(m[1]!) ? m[1]!.toLowerCase() : null;
    if (id) ids.add(id);
    return { ref, id };
  });
  const found = new Set<string>();
  if (ids.size) {
    const rows = await db.select({ id: assets.id }).from(assets).where(inArray(assets.id, [...ids]));
    rows.forEach((r) => found.add(r.id));
  }
  for (const { ref, id } of parsed) {
    if (!id) {
      issues.push({
        path: ref.path,
        message: `src "${ref.src}" phải có dạng asset:<uuid>; hãy tải ảnh lên /assets trước rồi dùng asset đó`,
      });
    } else if (!found.has(id)) {
      issues.push({ path: ref.path, message: "asset không tồn tại" });
    }
  }
  return issues;
}

type QuestionRow = typeof questions.$inferSelect;

/** Dòng DB -> câu hỏi đúng hình dạng `QuestionInput` (bỏ các trường null). */
export function rowToQuestion(r: QuestionRow, groupKey: string | null): QuestionInput {
  const base: Record<string, unknown> = {
    number: r.number,
    type: r.type,
    groupId: groupKey,
    content: r.content,
    tags: r.tags,
    points: r.points,
    ...(r.type === "essay" ? {} : { answer: r.answer }),
  };
  if (r.type === "mcq") base.choices = r.choices;
  if (r.type === "true_false") base.statements = r.statements;
  if (r.type === "essay") base.rubric = r.rubric;
  if (r.accept != null) base.accept = r.accept;
  if (r.solution != null) base.solution = r.solution;
  if (r.videoUrl != null) base.videoUrl = r.videoUrl;
  if (r.level != null) base.level = r.level;
  return base as QuestionInput;
}

export function questionToRow(q: QuestionInput, examId: string, groupId: string | null) {
  return {
    examId,
    number: q.number,
    groupId,
    type: q.type,
    content: q.content,
    choices: q.type === "mcq" ? q.choices : null,
    statements: q.type === "true_false" ? q.statements : null,
    answer: q.type === "essay" ? null : q.answer,
    rubric: q.type === "essay" ? q.rubric : null,
    accept: q.type === "short_answer" ? (q.accept ?? null) : null,
    solution: q.solution ?? null,
    videoUrl: q.videoUrl ?? null,
    tags: q.tags ?? [],
    level: q.level ?? null,
    points: q.type === "essay" ? rubricTotal(q.rubric) : (q.points ?? 1),
    searchText: questionSearchText(q),
  };
}

export function groupToRow(g: { id: string; content: Block[] }, examId: string) {
  return { examId, key: g.id, content: g.content } satisfies typeof questionGroups.$inferInsert;
}
