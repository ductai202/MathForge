import { tagKey, type AnswerResponse, type AssignmentMode, type QuestionStatsView, type StudentStats } from "@ttc/core";
import { eq, sql, type SQL } from "drizzle-orm";
import { summarize } from "../assignments/access";
import type { Db } from "../db/client";
import { assignments, questions } from "../db/schema";
import {
  computeQuestionStats,
  mergeTopics,
  pickMostMissed,
  pickWeakTopics,
  summarizeStudent,
  type CountedAttempt,
  type StatQuestion,
} from "./compute";

type Rows<T> = { rows: T[] };
const rowsOf = async <T>(p: PromiseLike<unknown>): Promise<T[]> => (await p as Rows<T>).rows;

/**
 * Subquery "bài được tính": mỗi cặp (bài giao, học sinh) đúng một attempt đã nộp, điểm cao nhất,
 * bằng điểm thì nộp sớm hơn. Cột: id, assignment_id, exam_id, student_id, mode, score, max_score, submitted_at.
 * Chỉ bài giao `audience = 'students'` và attempt của học sinh: bài của khách (assignment ẩn) bị loại.
 * Alias bên trong: a (attempts), asg (assignments).
 */
export function countedAttemptsSql(f: { assignmentId?: string; studentId?: string; teacherId?: string; examIds?: string[] }): SQL {
  const where: SQL[] = [sql`a.status = 'submitted'`, sql`a.student_id is not null`, sql`asg.audience = 'students'`];
  if (f.assignmentId) where.push(sql`a.assignment_id = ${f.assignmentId}::uuid`);
  if (f.studentId) where.push(sql`a.student_id = ${f.studentId}::uuid`);
  if (f.teacherId) where.push(sql`asg.teacher_id = ${f.teacherId}::uuid`);
  if (f.examIds) {
    where.push(
      f.examIds.length
        ? sql`asg.exam_id in (${sql.join(f.examIds.map((e) => sql`${e}::uuid`), sql`, `)})`
        : sql`false`,
    );
  }
  return sql`select distinct on (a.assignment_id, a.student_id)
      a.id, a.assignment_id, asg.exam_id, a.student_id, asg.mode, a.score, a.max_score, a.submitted_at
    from attempts a
    inner join assignments asg on asg.id = a.assignment_id
    where ${sql.join(where, sql` and `)}
    order by a.assignment_id, a.student_id, a.score desc nulls last, a.submitted_at asc`;
}

/**
 * Thống kê từng câu của một bài giao: 1 truy vấn lấy dòng bài giao, rồi song song summary,
 * các câu của đề, và attempt_answers join bài được tính. Không kiểm quyền; route kiểm.
 */
export async function loadQuestionStats(db: Db, row: typeof assignments.$inferSelect): Promise<QuestionStatsView> {
  const assignmentId = row.id;
  const [summary, qrows, arows] = await Promise.all([
    summarize(db, [row]),
    db
      .select({ number: questions.number, type: questions.type, answer: questions.answer, tags: questions.tags, level: questions.level })
      .from(questions)
      .where(eq(questions.examId, row.examId)),
    rowsOf<{ attempt_id: string; question_number: number | null; response: AnswerResponse | null; correct: boolean | null }>(
      db.execute(sql`select c.id as attempt_id, aa.question_number, aa.response, aa.correct
        from (${countedAttemptsSql({ assignmentId })}) c
        left join attempt_answers aa on aa.attempt_id = c.id`),
    ),
  ]);
  const countedIds = [...new Set(arows.map((r) => r.attempt_id))];
  const stats = computeQuestionStats(
    qrows.map((q) => ({ ...q, type: q.type as StatQuestion["type"], answer: q.answer as StatQuestion["answer"] })),
    countedIds,
    arows
      .filter((r) => r.question_number !== null)
      .map((r) => ({ attemptId: r.attempt_id, number: r.question_number!, response: r.response, correct: r.correct })),
  );
  return { assignment: summary[0]!, counted: countedIds.length, questions: stats, mostMissed: pickMostMissed(stats) };
}

/** Thống kê một học sinh; `scope.teacherId` giới hạn ở bài giao của giáo viên đó. 3 truy vấn gộp. */
export async function loadStudentStats(
  db: Db,
  studentId: string,
  now: Date,
  scope?: { teacherId: string },
): Promise<StudentStats> {
  const counted = countedAttemptsSql({ studentId, teacherId: scope?.teacherId });
  // Giáo viên chỉ thấy số liệu của bài giao: bài tự làm trong thư viện không tính.
  const teacherCond = scope ? sql` and asg.teacher_id = ${scope.teacherId}::uuid and asg.audience = 'students'` : sql``;
  const [best, topicRows, flagged, selfPractice] = await Promise.all([
    rowsOf<{ id: string; assignment_id: string; title: string; mode: AssignmentMode; score: string | number | null; max_score: string | number; submitted_at: Date | string }>(
      db.execute(sql`select c.id, c.assignment_id, e.title, c.mode, c.score, c.max_score, c.submitted_at
        from (${counted}) c inner join exams e on e.id = c.exam_id`),
    ),
    rowsOf<{ tags: string[]; total: string | number; correct: string | number }>(
      db.execute(sql`select q.tags, count(*) as total, count(*) filter (where aa.correct) as correct
        from (${counted}) c
        inner join questions q on q.exam_id = c.exam_id
        left join attempt_answers aa on aa.attempt_id = c.id and aa.question_number = q.number
        group by q.exam_id, q.number, q.tags
        order by q.exam_id, q.number`),
    ),
    rowsOf<{ n: string | number }>(
      db.execute(sql`select count(*) as n from (
          select distinct asg.exam_id, aa.question_number
          from attempts a
          inner join assignments asg on asg.id = a.assignment_id
          inner join attempt_answers aa on aa.attempt_id = a.id
          where a.student_id = ${studentId}::uuid and a.status = 'submitted' and aa.flagged${teacherCond}
        ) f`),
    ),
    scope
      ? Promise.resolve(null)
      : rowsOf<{ n: string | number }>(
          db.execute(sql`select count(*) as n
            from attempts a
            inner join assignments asg on asg.id = a.assignment_id
            where a.student_id = ${studentId}::uuid
              and a.status in ('submitted', 'awaiting_review')
              and asg.audience = 'library'`),
        ),
  ]);
  const attempts: CountedAttempt[] = best.map((r) => ({
    attemptId: r.id,
    assignmentId: r.assignment_id,
    examTitle: r.title,
    mode: r.mode,
    score: Number(r.score ?? 0),
    maxScore: Number(r.max_score),
    submittedAt: new Date(r.submitted_at),
  }));
  // Mỗi câu tính một lần cho mỗi chuyên đề (các cách viết cùng tagKey chỉ lấy cách đầu tiên); thứ tự câu cố định
  // nên nhãn hiển thị do mergeTopics chọn ("thấy đầu tiên") luôn giống nhau giữa các lần gọi.
  const topics = mergeTopics(
    topicRows.flatMap((r) => {
      const seen = new Set<string>();
      return r.tags.flatMap((tag) => {
        const k = tagKey(tag);
        if (seen.has(k)) return [];
        seen.add(k);
        return [{ tag, total: Number(r.total), correct: Number(r.correct) }];
      });
    }),
  );
  return {
    ...summarizeStudent(attempts, now),
    topics,
    weakTopics: pickWeakTopics(topics),
    flaggedCount: Number(flagged[0]?.n ?? 0),
    ...(selfPractice ? { selfPracticeCount: Number(selfPractice[0]?.n ?? 0) } : {}),
  };
}

/** Đúng/tổng theo (đề, số câu) trên bài giao của `teacherId`. Khoá `${examId}:${number}`. 1 truy vấn. */
export async function loadExamCorrectness(
  db: Db,
  teacherId: string,
  examIds: string[],
): Promise<Map<string, { counted: number; correct: number }>> {
  const out = new Map<string, { counted: number; correct: number }>();
  if (!examIds.length) return out;
  const rows = await rowsOf<{ exam_id: string; number: number; counted: string | number; correct: string | number }>(
    db.execute(sql`select q.exam_id, q.number, count(*) as counted, count(*) filter (where aa.correct) as correct
      from (${countedAttemptsSql({ teacherId, examIds })}) c
      inner join questions q on q.exam_id = c.exam_id
      left join attempt_answers aa on aa.attempt_id = c.id and aa.question_number = q.number
      group by q.exam_id, q.number`),
  );
  for (const r of rows) out.set(`${r.exam_id}:${r.number}`, { counted: Number(r.counted), correct: Number(r.correct) });
  return out;
}
