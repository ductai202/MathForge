import { MAX_QUESTIONS, type Block } from "@ttc/core";
import { and, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { exams, questionGroups, questions } from "../db/schema";
import { groupToRow, questionToRow, rowToQuestion } from "../exams/mapping";
import { isUniqueViolation } from "../util";
import { bankScope } from "./query";

/**
 * Thứ tự câu của đề ghép: giữ thứ tự chọn. Gặp câu đầu tiên của một nhóm thì chèn mọi câu đã chọn
 * của nhóm đó tại vị trí ấy, theo `number` tăng dần.
 */
export function orderForCompose(items: { id: string; groupId: string | null; number: number }[], ids: string[]): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const selected = new Set(ids);
  const out: string[] = [];
  const done = new Set<string>();
  for (const id of ids) {
    if (done.has(id)) continue;
    const it = byId.get(id);
    if (!it) continue;
    if (it.groupId === null) {
      done.add(id);
      out.push(id);
      continue;
    }
    const members = items.filter((x) => x.groupId === it.groupId && selected.has(x.id)).sort((a, b) => a.number - b.number);
    for (const m of members) {
      done.add(m.id);
      out.push(m.id);
    }
  }
  return out;
}

const ALNUM = "abcdefghijklmnopqrstuvwxyz0123456789";

/** `bank-<yyyymmddHHmm theo giờ VN>-<4 ký tự>`; khớp regex `code` của core. */
export function bankExamCode(now: Date, rand: () => number): string {
  const vn = new Date(now.getTime() + 7 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 12);
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += ALNUM[Math.floor(rand() * ALNUM.length) % ALNUM.length];
  return `bank-${vn}-${suffix}`;
}

export type ComposeResult = { ok: true; examId: string; questionCount: number } | { ok: false };

/** Tạo đề nháp từ các câu của ngân hàng. `ids` đã được route kiểm (uuid khác nhau, 1..MAX_QUESTIONS). */
export async function composeDraftExam(
  db: Db,
  p: { userId: string; title: string; ids: string[]; now: Date; rand: () => number },
): Promise<ComposeResult> {
  if (p.ids.length < 1 || p.ids.length > MAX_QUESTIONS) return { ok: false };
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const rows = await tx
          .select({ q: questions, examTfScale: exams.tfScale })
          .from(questions)
          .innerJoin(exams, sql`${exams.id} = ${questions.examId}`)
          .where(and(inArray(questions.id, p.ids), bankScope()));
        if (rows.length !== p.ids.length) return { ok: false as const };
        const order = orderForCompose(rows.map((r) => ({ id: r.q.id, groupId: r.q.groupId, number: r.q.number })), p.ids);
        const byId = new Map(rows.map((r) => [r.q.id, r.q]));

        const sourceGroupIds = [...new Set(rows.map((r) => r.q.groupId).filter((g): g is string => g !== null))];
        const groupRows = sourceGroupIds.length
          ? await tx.select().from(questionGroups).where(inArray(questionGroups.id, sourceGroupIds))
          : [];
        const groupById = new Map(groupRows.map((g) => [g.id, g]));

        const tfScales = new Set(rows.map((r) => JSON.stringify(r.examTfScale ?? null)));
        const tfScale = tfScales.size === 1 ? (rows[0]!.examTfScale ?? null) : null;

        const [exam] = await tx
          .insert(exams)
          .values({
            code: bankExamCode(p.now, p.rand),
            title: p.title,
            tags: [],
            status: "draft",
            source: "web",
            durationMinutes: null,
            tfScale,
            createdBy: p.userId,
            createdAt: p.now,
          })
          .returning({ id: exams.id });
        const examId = exam!.id;

        // Nhóm nguồn -> nhóm mới g1, g2, ... theo thứ tự xuất hiện trong đề mới.
        const newKey = new Map<string, string>();
        for (const id of order) {
          const g = byId.get(id)!.groupId;
          if (g && !newKey.has(g)) newKey.set(g, `g${newKey.size + 1}`);
        }
        const newGroupId = new Map<string, string>();
        if (newKey.size) {
          const inserted = await tx
            .insert(questionGroups)
            .values([...newKey].map(([src, key]) => groupToRow({ id: key, content: groupById.get(src)!.content as Block[] }, examId)))
            .returning({ id: questionGroups.id, key: questionGroups.key });
          const idByKey = new Map(inserted.map((r) => [r.key, r.id]));
          for (const [src, key] of newKey) newGroupId.set(src, idByKey.get(key)!);
        }

        await tx.insert(questions).values(
          order.map((id, i) => {
            const src = byId.get(id)!;
            const key = src.groupId ? newKey.get(src.groupId)! : null;
            const q = { ...rowToQuestion(src, key), number: i + 1 };
            return questionToRow(q, examId, src.groupId ? newGroupId.get(src.groupId)! : null);
          }),
        );
        return { ok: true as const, examId, questionCount: order.length };
      });
    } catch (e) {
      // Trùng mã (cùng phút, cùng hậu tố ngẫu nhiên): thử lại với hậu tố khác.
      if (attempt < 3 && isUniqueViolation(e)) continue;
      throw e;
    }
  }
}
