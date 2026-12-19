import type { GuestLinkKind, GuestLinkStatus, GuestLinkSummary } from "@ttc/core";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attempts, exams, guestLinks, guests } from "../db/schema";

export function linkStatus(
  l: { kind: GuestLinkKind; lockedAt: Date | null; expiresAt: Date },
  submitted: number,
  now: Date,
): GuestLinkStatus {
  if (l.lockedAt) return "locked";
  if (l.kind === "invite" && submitted > 0) return "used";
  if (l.expiresAt.getTime() <= now.getTime()) return "expired";
  return "open";
}

/** Link của giáo viên (mới nhất trước), kèm số liệu gộp trong một truy vấn. */
export async function linkSummaries(
  db: Db,
  teacherId: string,
  now: Date,
  ids?: string[],
): Promise<GuestLinkSummary[]> {
  if (ids && ids.length === 0) return [];
  const rows = await db
    .select({
      id: guestLinks.id,
      name: guestLinks.name,
      code: guestLinks.code,
      kind: guestLinks.kind,
      examId: assignments.examId,
      examTitle: exams.title,
      showAnswers: guestLinks.showAnswers,
      expiresAt: guestLinks.expiresAt,
      lockedAt: guestLinks.lockedAt,
      openCount: guestLinks.openCount,
      createdAt: guestLinks.createdAt,
      attemptCount: sql<number>`(select count(*)::int from ${attempts} where ${attempts.assignmentId} = ${guestLinks.assignmentId} and ${attempts.guestId} is not null and ${attempts.status} = 'submitted')`,
      callbackCount: sql<number>`(select count(*)::int from ${guests} where ${guests.linkId} = ${guestLinks.id} and ${guests.callbackRequestedAt} is not null)`,
    })
    .from(guestLinks)
    .innerJoin(assignments, eq(assignments.id, guestLinks.assignmentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .where(and(eq(guestLinks.teacherId, teacherId), ids ? inArray(guestLinks.id, ids) : undefined))
    .orderBy(desc(guestLinks.createdAt), desc(guestLinks.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    kind: r.kind as GuestLinkKind,
    examId: r.examId,
    examTitle: r.examTitle,
    showAnswers: r.showAnswers,
    expiresAt: r.expiresAt.toISOString(),
    status: linkStatus({ kind: r.kind as GuestLinkKind, lockedAt: r.lockedAt, expiresAt: r.expiresAt }, r.attemptCount, now),
    openCount: r.openCount,
    attemptCount: r.attemptCount,
    callbackCount: r.callbackCount,
    createdAt: r.createdAt.toISOString(),
  }));
}
