import {
  isBlank,
  isTopicTag,
  tagKey,
  type AnswerResponse,
  type AssignmentMode,
  type CommonWrong,
  type Letter,
  type AnswerKey,
  type QuestionStat,
  type QuestionType,
  type StudentStats,
  type TopicStat,
} from "@ttc/core";

/** Hàm thuần: không đụng DB, không đọc đồng hồ (giờ hiện tại truyền vào). */

export type StatQuestion = {
  number: number;
  type: QuestionType;
  answer: AnswerKey | null;
  tags: string[];
  level: string | null;
};
export type StatAnswer = {
  attemptId: string;
  number: number;
  response: AnswerResponse | null;
  correct: boolean | null;
};
export type CountedAttempt = {
  attemptId: string;
  assignmentId: string;
  examTitle: string;
  mode: AssignmentMode;
  score: number;
  maxScore: number;
  submittedAt: Date;
};

const LETTERS: Letter[] = ["A", "B", "C", "D"];
const DAY = 86_400_000;

const round1 = (x: number) => Math.round(x * 10) / 10;
const pct = (num: number, den: number) => (den > 0 ? Math.round((num * 100) / den) : null);
/** Khoá gộp câu trả lời chữ: NFC, trim, gộp khoảng trắng. */
const textKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");

/** Phần tử có số đếm lớn nhất; hoà thì lấy phần tử xuất hiện trước. */
function topOf<T>(items: { v: T; count: number }[]): { v: T; count: number } | null {
  let best: { v: T; count: number } | null = null;
  for (const it of items) if (it.count > 0 && (!best || it.count > best.count)) best = it;
  return best;
}

export function computeQuestionStats(qs: StatQuestion[], countedIds: string[], answers: StatAnswer[]): QuestionStat[] {
  const counted = new Set(countedIds);
  const n = counted.size;
  const byQ = new Map<number, Map<string, StatAnswer>>();
  for (const a of answers) {
    if (!counted.has(a.attemptId)) continue;
    let m = byQ.get(a.number);
    if (!m) byQ.set(a.number, (m = new Map()));
    m.set(a.attemptId, a);
  }
  return [...qs]
    .sort((x, y) => x.number - y.number)
    .map((q): QuestionStat => {
      const rows = byQ.get(q.number);
      let correct = 0;
      let blank = 0;
      const choices: Record<Letter, number> = { A: 0, B: 0, C: 0, D: 0 };
      const statementsWrong: [number, number, number, number] = [0, 0, 0, 0];
      const texts = new Map<string, number>(); // theo thứ tự gặp đầu tiên
      for (const id of counted) {
        const a = rows?.get(id);
        const r = a?.response ?? null;
        const isCorrect = a?.correct === true;
        if (isCorrect) correct++;
        if (isBlank(r)) {
          blank++;
          continue;
        }
        if (q.type === "mcq") {
          const c = (r as { choice?: Letter }).choice;
          if (c && c in choices) choices[c]++;
        } else if (q.type === "true_false") {
          const tf = (r as { tf?: (boolean | null)[] }).tf ?? [];
          const ans = q.answer as boolean[];
          for (let i = 0; i < 4; i++) if (tf[i] != null && tf[i] !== ans[i]) statementsWrong[i]!++;
        } else if (q.type !== "essay" && !isCorrect) {
          const k = textKey((r as { text: string }).text);
          texts.set(k, (texts.get(k) ?? 0) + 1);
        }
      }
      const base = {
        number: q.number,
        type: q.type,
        tags: q.tags,
        level: q.level,
        counted: n,
        correct,
        blank,
        pctCorrect: pct(correct, n),
      };
      let commonWrong: CommonWrong | null = null;
      if (q.type === "mcq") {
        const top = topOf(LETTERS.filter((l) => l !== q.answer).map((l) => ({ v: l, count: choices[l] })));
        if (top && top.count >= 2) {
          commonWrong = { kind: "choice", letter: top.v, count: top.count, majority: top.count * 2 > n - blank - correct };
        }
        return { ...base, choices, commonWrong };
      }
      if (q.type === "true_false") {
        const top = topOf(statementsWrong.map((count, i) => ({ v: i, count })));
        if (top && top.count >= 2) commonWrong = { kind: "statement", index: top.v, count: top.count };
        return { ...base, statementsWrong, commonWrong };
      }
      if (q.type === "essay") return { ...base, commonWrong: null }; // tự luận: không có đáp án sai phổ biến
      const sorted = [...texts.entries()]
        .map(([text, count], order) => ({ text, count, order }))
        .sort((x, y) => y.count - x.count || x.order - y.order);
      const topWrongTexts = sorted.slice(0, 3).map(({ text, count }) => ({ text, count }));
      const first = topWrongTexts[0];
      if (first && first.count >= 2) commonWrong = { kind: "text", text: first.text, count: first.count };
      return { ...base, topWrongTexts, commonWrong };
    });
}

/** Tối đa k số câu có người làm và chưa đúng hết, % đúng tăng dần rồi theo số câu. */
export function pickMostMissed(stats: QuestionStat[], k = 3): number[] {
  return stats
    .filter((s) => s.counted >= 1 && s.pctCorrect !== null && s.pctCorrect < 100)
    .sort((a, b) => a.pctCorrect! - b.pctCorrect! || a.number - b.number)
    .slice(0, k)
    .map((s) => s.number);
}

/** Gộp nhãn theo `tagKey`, bỏ nhãn cờ và dòng không có lượt nào; sắp pct tăng dần rồi theo nhãn. */
export function mergeTopics(rows: { tag: string; correct: number; total: number }[]): TopicStat[] {
  const map = new Map<string, TopicStat>();
  for (const r of rows) {
    if (!isTopicTag(r.tag) || r.total <= 0) continue;
    const key = tagKey(r.tag);
    const cur = map.get(key) ?? { key, tag: r.tag, correct: 0, total: 0, pct: 0 };
    cur.correct += r.correct;
    cur.total += r.total;
    map.set(key, cur);
  }
  const out = [...map.values()];
  for (const t of out) t.pct = Math.round((t.correct * 100) / t.total);
  return out.sort((a, b) => a.pct - b.pct || a.tag.localeCompare(b.tag, "vi"));
}

export function pickWeakTopics(topics: TopicStat[]): TopicStat[] {
  return topics
    .filter((t) => t.total >= 5 && t.pct < 70)
    .sort((a, b) => a.pct - b.pct || b.total - a.total)
    .slice(0, 3);
}

export function summarizeStudent(
  best: CountedAttempt[],
  now: Date,
): Pick<StudentStats, "avg10" | "doneCount" | "delta30d" | "recentTests"> {
  const tests = best
    .filter((b) => b.mode === "test" && b.maxScore > 0)
    .map((b) => ({ ...b, score10: (b.score / b.maxScore) * 10 }))
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  const avg = (xs: { score10: number }[]) => (xs.length ? round1(xs.reduce((s, x) => s + x.score10, 0) / xs.length) : null);
  const t = now.getTime();
  const recent = tests.filter((x) => x.submittedAt.getTime() >= t - 30 * DAY && x.submittedAt.getTime() < t);
  const prev = tests.filter((x) => x.submittedAt.getTime() >= t - 60 * DAY && x.submittedAt.getTime() < t - 30 * DAY);
  const ar = avg(recent);
  const ap = avg(prev);
  return {
    avg10: avg(tests),
    doneCount: best.length,
    delta30d: ar !== null && ap !== null ? round1(ar - ap) : null,
    recentTests: tests.slice(-6).map((x) => ({
      attemptId: x.attemptId,
      examTitle: x.examTitle,
      score10: round1(x.score10),
      submittedAt: x.submittedAt.toISOString(),
    })),
  };
}
