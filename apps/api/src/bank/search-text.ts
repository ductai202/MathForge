import { questionSearchText } from "@ttc/core";
import { gt, isNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { questions } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";

/**
 * Điền `search_text` cho các câu còn null (câu nhập trước P4). Idempotent: chỉ đụng câu null,
 * câu không có chữ được ghi chuỗi rỗng (không phải null) nên không bị xử lý lại. Trả số câu đã cập nhật.
 *
 * `recompute: true` tính lại `search_text` của TẤT CẢ câu (dùng khi `questionSearchText` đổi luật, ví dụ stoplist
 * LaTeX): duyệt theo `id` tăng dần (keyset) nên chạy lại bao nhiêu lần cũng cho cùng kết quả và không lặp vô hạn.
 */
export async function backfillSearchText(
  db: Db,
  batch = 200,
  opts: { recompute?: boolean } = {},
): Promise<number> {
  let total = 0;
  let last: string | null = null;
  for (;;) {
    const where: SQL | undefined = opts.recompute ? (last ? gt(questions.id, last) : undefined) : isNull(questions.searchText);
    const rows: (typeof questions.$inferSelect)[] = await db.select().from(questions).where(where).orderBy(questions.id).limit(batch);
    if (!rows.length) return total;
    const values = rows.map((r) => sql`(${r.id}::uuid, ${questionSearchText(rowToQuestion(r, null))})`);
    await db.execute(sql`update questions set search_text = v.t
      from (values ${sql.join(values, sql`, `)}) as v(id, t)
      where questions.id = v.id${opts.recompute ? sql`` : sql` and questions.search_text is null`}`);
    total += rows.length;
    if (rows.length < batch) return total;
    last = rows[rows.length - 1]!.id;
  }
}
