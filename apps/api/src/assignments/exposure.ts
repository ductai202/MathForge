import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, catalogItems, guestLinks } from "../db/schema";
import { studentAudience } from "../attempts/ops";

/** Kênh đang làm lộ đề / đáp án của cùng một đề. */
export type Exposure = "guest_link" | "practice" | "test" | "library";
export type NewChannel = "test" | "practice" | "guest_link" | "library";

const stillRunning = (now: Date) => or(isNull(assignments.dueAt), gt(assignments.dueAt, now));

/**
 * Cùng một đề được phát qua hai kênh có quy tắc lộ đáp án khác nhau thì kênh dễ hơn làm hỏng kênh chặt hơn
 * (link khách và luyện tập cho xem câu hỏi / đáp án bất cứ lúc nào, kể cả trước giờ mở hay trước hạn của bài kiểm tra).
 *  - tạo bài kiểm tra: đề đang có link khách còn mở (chưa khoá, chưa hết hạn), bài luyện tập chưa hết hạn,
 *    hoặc đang nằm trong thư viện (ôn tập / thi thử);
 *  - tạo bài luyện tập, link khách hoặc xếp vào thư viện: đề đang có bài kiểm tra sắp mở hoặc đang diễn ra (không có hạn nộp coi như đang diễn ra).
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
    if (practice) return "practice";
    const [placed] = await db
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(and(eq(catalogItems.examId, examId), inArray(catalogItems.purpose, ["practice", "selftest"])))
      .limit(1);
    return placed ? "library" : null;
  }
  const [test] = await db
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.examId, examId), eq(assignments.mode, "test"), studentAudience, stillRunning(now)))
    .limit(1);
  return test ? "test" : null;
}
