import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, guestLinks } from "../db/schema";
import { studentAudience } from "../attempts/ops";

/** Kênh đang làm lộ đề / đáp án của cùng một đề. */
export type Exposure = "guest_link" | "practice" | "test";
export type NewChannel = "test" | "practice" | "guest_link";

const stillRunning = (now: Date) => or(isNull(assignments.dueAt), gt(assignments.dueAt, now));

/**
 * Cùng một đề được phát qua hai kênh có quy tắc lộ đáp án khác nhau thì kênh dễ hơn làm hỏng kênh chặt hơn
 * (link khách và luyện tập cho xem câu hỏi / đáp án bất cứ lúc nào, kể cả trước giờ mở hay trước hạn của bài kiểm tra).
 *  - tạo bài kiểm tra: đề đang có link khách còn mở (chưa khoá, chưa hết hạn) hoặc bài luyện tập chưa hết hạn;
 *  - tạo bài luyện tập hoặc link khách: đề đang có bài kiểm tra sắp mở hoặc đang diễn ra (không có hạn nộp coi như đang diễn ra).
 * Trả kênh gây xung đột (đầu tiên tìm thấy) hoặc null. Giáo viên bỏ qua bằng \`force: true\`.
 */
export async function findExposure(db: Db, examId: string, now: Date, creating: NewChannel): Promise<Exposure | null> {
  if (creating === "test") {
    const [link] = await db
      .select({ id: guestLinks.id })
      .from(guestLinks)
      .innerJoin(assignments, eq(assignments.id, guestLinks.assignmentId))
      .where(and(eq(assignments.examId, examId), isNull(guestLinks.lockedAt), gt(guestLinks.expiresAt, now)))
      .limit(1);
    if (link) return "guest_link";
    const [practice] = await db
      .select({ id: assignments.id })
      .from(assignments)
      .where(and(eq(assignments.examId, examId), eq(assignments.mode, "practice"), studentAudience, stillRunning(now)))
      .limit(1);
    return practice ? "practice" : null;
  }
  const [test] = await db
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.examId, examId), eq(assignments.mode, "test"), studentAudience, stillRunning(now)))
    .limit(1);
  return test ? "test" : null;
}
