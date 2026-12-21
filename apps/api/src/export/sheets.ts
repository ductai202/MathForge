import {
  formatPhone,
  GUEST_STATUS_LABEL,
  isTopicTag,
  type GuestRow,
  type SheetCell,
  type ClassMember,
  type CommonWrong,
  type QuestionStatsView,
  type QuestionType,
  type ScoresView,
  type Sheet,
} from "@ttc/core";

/** Việt Nam không có giờ mùa hè: UTC+7 cố định, rẻ hơn Intl trên Worker. */
const VN_OFFSET_MS = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, "0");
const vn = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS);

/** `dd/MM/yyyy HH:mm` theo giờ Asia/Ho_Chi_Minh. */
export function formatVnDateTime(d: Date | string): string {
  const t = vn(typeof d === "string" ? new Date(d) : d);
  return `${pad(t.getUTCDate())}/${pad(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** `yyyymmdd` theo giờ Asia/Ho_Chi_Minh, dùng trong tên file. */
export function ymdVn(d: Date): string {
  const t = vn(d);
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

const TYPE_LABEL: Record<QuestionType, string> = { mcq: "Trắc nghiệm", true_false: "Đúng / Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" };

/** Câu chữ "sai nhiều nhất", đúng như định nghĩa thống kê. */
export function commonWrongText(cw: CommonWrong | null): string | null {
  if (!cw) return null;
  if (cw.kind === "choice") return cw.majority ? `đa số chọn ${cw.letter}` : `nhiều em chọn ${cw.letter}`;
  if (cw.kind === "statement") return `ý ${"abcd"[cw.index] ?? cw.index + 1} sai nhiều`;
  return `nhiều em ghi ${cw.text}`;
}

/**
 * Bảng điểm: một dòng mỗi học sinh được giao (theo thứ tự của `ScoresView`), rồi điểm từng câu.
 * `perQuestion`: attemptId -> (số câu -> điểm đạt được, `null` khi bỏ trống).
 */
export function scoresSheet(
  v: ScoresView,
  perQuestion: Map<string, Map<number, number | null>>,
  numbers: number[],
): Sheet {
  const max = v.assignment.maxScore;
  const header: SheetCell[] = [
    "#", "Học sinh", "Mã HS", "Điểm", "Điểm tối đa", "Thang 10", "Thời gian (phút)", "Nộp lúc", "Tự nộp",
    ...numbers.map((n) => `Câu ${n}`),
  ];
  let rank = 0;
  const rows: SheetCell[][] = v.rows.map((r) => {
    if (r.pendingReview) {
      return [null, r.name, r.username, null, max, null, null, "Chờ chấm", null, ...numbers.map(() => null)];
    }
    if (r.score == null || !r.attemptId) {
      return [null, r.name, r.username, null, max, null, null, "Chưa làm", null, ...numbers.map(() => null)];
    }
    const pq = perQuestion.get(r.attemptId);
    return [
      ++rank,
      r.name,
      r.username,
      r.score,
      max,
      max > 0 ? round1((r.score / max) * 10) : null,
      r.durationMinutes,
      r.submittedAt ? formatVnDateTime(r.submittedAt) : null,
      r.autoSubmitted ? "Có" : null,
      ...numbers.map((n) => pq?.get(n) ?? null),
    ];
  });
  return {
    name: "Bảng điểm",
    rows: [header, ...rows],
    widths: [5, 28, 14, 8, 11, 9, 15, 17, 8, ...numbers.map(() => 8)],
  };
}

/** Thống kê từng câu của một bài giao (chỉ có trong xlsx). */
export function questionSheet(v: QuestionStatsView): Sheet {
  const header: SheetCell[] = ["Câu", "Loại", "Chuyên đề", "Mức độ", "Số bài", "Đúng", "Bỏ trống", "% đúng", "Sai nhiều nhất"];
  const rows: SheetCell[][] = [...v.questions]
    .sort((a, b) => a.number - b.number)
    .map((q) => [
      q.number,
      TYPE_LABEL[q.type],
      q.tags.filter(isTopicTag).join(", ") || null,
      q.level,
      q.counted,
      q.correct,
      q.blank,
      q.pctCorrect,
      commonWrongText(q.commonWrong),
    ]);
  return { name: "Thống kê câu", rows: [header, ...rows], widths: [6, 14, 28, 9, 8, 8, 10, 8, 22] };
}

const STATUS_LABEL = { active: "Đang học", pending: "Chờ duyệt" } as const;

/** Danh sách lớp: thành viên đang học rồi chờ duyệt. SĐT và mã HS luôn là chuỗi. */
export function rosterSheet(_cls: { code: string }, members: ClassMember[]): Sheet {
  const header: SheetCell[] = ["Họ tên", "Mã HS", "SĐT", "Trường", "Lớp", "Trạng thái", "Bài đã nộp", "Điểm TB /10", "Đăng nhập gần nhất"];
  const rows: SheetCell[][] = members
    .filter((m): m is ClassMember & { status: "active" | "pending" } => m.status === "active" || m.status === "pending")
    .map((m) => [
      m.name,
      m.username,
      m.phone ? formatPhone(m.phone) : null,
      m.school,
      m.grade,
      STATUS_LABEL[m.status],
      m.submittedCount,
      m.avg10,
      m.lastLoginAt ? formatVnDateTime(m.lastLoginAt) : null,
    ]);
  return { name: "Danh sách lớp", rows: [header, ...rows], widths: [28, 14, 14, 24, 8, 11, 11, 12, 19] };
}

/** Danh sách khách (đã lọc). SĐT là chuỗi `0987 654 321`; tên khách do khách tự gõ nên đi qua bộ ghi chống chèn công thức. */
export function guestsSheet(rows: GuestRow[]): Sheet {
  const header: SheetCell[] = ["Họ tên", "SĐT", "Trường", "Lớp", "Link", "Nguồn (src)", "Điểm", "Điểm tối đa", "Làm lúc", "Trạng thái"];
  const body: SheetCell[][] = rows.map((g) => [
    g.name,
    g.phone,
    g.school,
    g.grade,
    g.linkName,
    g.src,
    g.score,
    g.maxScore,
    formatVnDateTime(g.submittedAt ?? g.startedAt),
    GUEST_STATUS_LABEL[g.status],
  ]);
  return { name: "Danh sách khách", rows: [header, ...body], widths: [26, 15, 24, 8, 22, 16, 8, 11, 17, 16] };
}
