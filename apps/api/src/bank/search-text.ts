import { questionSearchText } from "@ttc/core";
import { isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { questions } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";

/**
 * Điền `search_text` cho các câu còn null (câu nhập trước P4). Idempotent: chỉ đụng câu null,
 * câu không có chữ được ghi chuỗi rỗng (không phải null) nên không bị xử lý lại. Trả số câu đã cập nhật.
 */
export async function backfillSearchText(db: Db, batch = 200): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await db.select().from(questions).where(isNull(questions.searchText)).orderBy(questions.id).limit(batch);
    if (!rows.length) return total;
    const values = rows.map((r) => sql`(${r.id}::uuid, ${questionSearchText(rowToQuestion(r, null))})`);
    await db.execute(sql`update questions set search_text = v.t
      from (values ${sql.join(values, sql`, `)}) as v(id, t)
      where questions.id = v.id and questions.search_text is null`);
    total += rows.length;
    if (rows.length < batch) return total;
  }
}
