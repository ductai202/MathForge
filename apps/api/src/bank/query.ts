import {
  FLAG_TAG,
  foldVi,
  isTopicTag,
  tagKey,
  type BankFacets,
  type BankPage,
  type BankQuestion,
  type BankQuestionDetail,
  type QuestionType,
} from "@ttc/core";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { loadExamCorrectness } from "../stats/queries";
import { rowToQuestion } from "../exams/mapping";
import { exams, questionGroups, questions } from "../db/schema";
import { eq } from "drizzle-orm";
import { isUuid } from "../util";

export const BANK_PAGE_SIZE = 30;
export const BANK_MAX_OFFSET = 3000;
export const BANK_MAX_Q = 100;
const MAX_FILTER_TAGS = 100;
const MAX_TAG_LEN = 200;
const LEVELS = ["NB", "TH", "VD", "VDC"] as const;
const TYPES: QuestionType[] = ["mcq", "true_false", "short_answer", "essay"];

/**
 * Phạm vi ngân hàng: câu của mọi đề chưa lưu trữ (P1 coi đề là kho chung, hiện một giáo viên).
 * ĐÂY LÀ CHỖ DUY NHẤT quy định phạm vi; khi có nhiều giáo viên (Bản 2) chỉ cần sửa hàm này.
 * Viết tay tên bảng (`exams`) để dùng được cả trong truy vấn raw lẫn query builder có join `exams`.
 */
export function bankScope(): SQL {
  return sql`exams.status <> 'archived'`;
}

export type BankQueryParsed = {
  /** Chuỗi tìm đã bỏ dấu (rỗng = không lọc chữ). */
  q: string;
  /** Các biến thể nhãn nguyên văn (không trim: so khớp chính xác với `questions.tags`). */
  tags: string[];
  levels: string[];
  types: QuestionType[];
  offset: number;
};

/** Cùng phép chuẩn hoá với `questionSearchText`, để gõ `\sin` hay `$x$` vẫn khớp. */
function foldQuery(raw: string): string {
  return foldVi(raw.replace(/\\([a-zA-Z]+)/g, "$1").replace(/[${}]/g, " "));
}

/**
 * `multi.tags`: các giá trị của `tags` trong query. Từ hai giá trị trở lên (`tags=a&tags=b`) là tham số lặp: mỗi giá
 * trị là một nhãn nguyên văn, có thể chứa dấu phẩy. Chỉ một giá trị thì coi là dạng cũ `tags=a,b` (tách theo dấu
 * phẩy, giữ để tương thích ngược). Client muốn gửi MỘT nhãn có dấu phẩy thì lặp nhãn đó hai lần (server loại trùng).
 */
export function parseBankQuery(
  q: Record<string, string | undefined>,
  multi: { tags?: string[] } = {},
): BankQueryParsed | "invalid" {
  const text = q.q ?? "";
  if (text.length > BANK_MAX_Q) return "invalid";

  let tags: string[] = [];
  const repeated = multi.tags && multi.tags.length > 1 ? multi.tags.filter((t) => t.trim() !== "") : [];
  if (repeated.length) tags = [...new Set(repeated)];
  else if (q.tags) tags = q.tags.split(",").filter((t) => t.trim() !== "");
  if (tags.length > MAX_FILTER_TAGS || tags.some((t) => t.length > MAX_TAG_LEN)) return "invalid";

  let levels: string[] = [];
  if (q.levels) {
    levels = q.levels.split(",").map((l) => l.trim().toUpperCase());
    if (levels.some((l) => !(LEVELS as readonly string[]).includes(l))) return "invalid";
    levels = [...new Set(levels)];
  }

  let types: QuestionType[] = TYPES;
  if (q.types !== undefined) {
    const parts = q.types.split(",").map((x) => x.trim());
    if (!parts.length || parts.some((p) => !(TYPES as string[]).includes(p))) return "invalid";
    types = [...new Set(parts)] as QuestionType[];
  }

  let offset = 0;
  if (q.offset !== undefined) {
    if (!/^\d{1,4}$/.test(q.offset)) return "invalid";
    offset = Number(q.offset);
    if (offset % BANK_PAGE_SIZE !== 0 || offset > BANK_MAX_OFFSET) return "invalid";
  }
  return { q: foldQuery(text), tags, levels, types, offset };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
const textArray = (xs: string[]) => sql`array[${sql.join(xs.map((x) => sql`${x}`), sql`, `)}]::text[]`;

function bankWhere(f: BankQueryParsed): SQL {
  const w: SQL[] = [bankScope()];
  if (f.q) w.push(sql`questions.search_text like ${`%${escapeLike(f.q)}%`}`);
  if (f.tags.length) w.push(sql`questions.tags && ${textArray(f.tags)}`);
  if (f.levels.length) w.push(sql`questions.level = any(${textArray(f.levels)})`);
  if (f.types.length < TYPES.length) w.push(sql`questions.type = any(${textArray(f.types)})`);
  return sql.join(w, sql` and `);
}

type Rows<T> = { rows: T[] };
const rowsOf = async <T>(p: PromiseLike<unknown>): Promise<T[]> => ((await p) as Rows<T>).rows;
const FROM = sql`from questions inner join exams on exams.id = questions.exam_id`;

export async function bankFacets(db: Db): Promise<BankFacets> {
  const [totals, tagRows, levelRows] = await Promise.all([
    rowsOf<{ q: string | number; e: string | number }>(
      db.execute(sql`select count(*) as q, count(distinct exams.id) as e ${FROM} where ${bankScope()}`),
    ),
    // Mỗi (câu, nhãn nguyên văn) một dòng; đếm theo tagKey phải loại trùng theo câu (một câu có thể mang hai cách viết).
    rowsOf<{ qid: string; t: string; n: string | number; first_at: string | Date }>(
      db.execute(sql`select s.qid, s.t, 1 as n, s.created_at as first_at
        from (select distinct questions.id as qid, unnest(questions.tags) as t, exams.created_at ${FROM} where ${bankScope()}) s`),
    ),
    rowsOf<{ level: string; n: string | number }>(
      db.execute(sql`select questions.level, count(*) as n ${FROM}
        where ${bankScope()} and questions.level is not null group by questions.level`),
    ),
  ]);

  // Gộp các cách viết khác nhau của một chuyên đề theo tagKey.
  type V = { t: string; n: number; at: number; clean: boolean };
  const groups = new Map<string, { vs: Map<string, V>; qids: Set<string> }>();
  for (const r of tagRows) {
    if (!isTopicTag(r.t)) continue;
    const key = tagKey(r.t);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { vs: new Map(), qids: new Set() }));
    g.qids.add(r.qid); // mỗi câu đúng một lần cho mỗi tagKey
    const at = new Date(r.first_at).getTime();
    const v = g.vs.get(r.t);
    if (v) {
      v.n++;
      v.at = Math.min(v.at, at);
    } else {
      g.vs.set(r.t, { t: r.t, n: 1, at, clean: r.t === r.t.normalize("NFC").trim().replace(/\s+/g, " ") });
    }
  }
  const tags = [...groups].map(([key, g]) => {
    const vs = [...g.vs.values()];
    // Nhãn hiển thị: dạng sạch trước, rồi dạng nhiều nhất, rồi gặp sớm nhất; xếp cố định.
    vs.sort((a, b) => Number(b.clean) - Number(a.clean) || b.n - a.n || a.at - b.at || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    return { key, label: vs[0]!.t, count: g.qids.size, variants: vs.map((v) => v.t) };
  });
  tags.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const LEVEL_ORDER = [...LEVELS] as string[];
  const levels = levelRows
    .map((r) => ({ level: r.level, count: Number(r.n) }))
    .sort((a, b) => (LEVEL_ORDER.indexOf(a.level) + 1 || 99) - (LEVEL_ORDER.indexOf(b.level) + 1 || 99) || (a.level < b.level ? -1 : 1));
  return { totalQuestions: Number(totals[0]?.q ?? 0), totalExams: Number(totals[0]?.e ?? 0), tags, levels };
}

type PageRow = {
  id: string;
  exam_id: string;
  exam_title: string;
  number: number;
  type: QuestionType;
  tags: string[];
  level: string | null;
  content: BankQuestion["content"];
  group_range: number[] | null;
  group_member_ids: string[] | null;
};

/** Một trang ngân hàng. Không trả đáp án, lời giải, phương án. `teacherId` chỉ dùng cho % làm đúng. */
export async function bankPage(db: Db, teacherId: string, f: BankQueryParsed): Promise<BankPage> {
  const where = bankWhere(f);
  const [countRows, rows] = await Promise.all([
    rowsOf<{ n: string | number }>(db.execute(sql`select count(*) as n ${FROM} where ${where}`)),
    rowsOf<PageRow>(
      db.execute(sql`select questions.id, questions.exam_id, exams.title as exam_title, questions.number, questions.type,
          questions.tags, questions.level, questions.content,
          case when questions.group_id is null then null
               else (select array[min(g.number), max(g.number)] from questions g where g.group_id = questions.group_id) end as group_range,
          case when questions.group_id is null then null
               else (select array_agg(g.id::text order by g.number) from questions g where g.group_id = questions.group_id) end as group_member_ids
        ${FROM} where ${where}
        order by exams.created_at desc, exams.id asc, questions.number asc
        limit ${BANK_PAGE_SIZE} offset ${f.offset}`),
    ),
  ]);
  const total = Number(countRows[0]?.n ?? 0);
  const correctness = await loadExamCorrectness(db, teacherId, [...new Set(rows.map((r) => r.exam_id))]);
  const items: BankQuestion[] = rows.map((r) => {
    const c = correctness.get(`${r.exam_id}:${r.number}`);
    const counted = c?.counted ?? 0;
    return {
      id: r.id,
      examId: r.exam_id,
      examTitle: r.exam_title,
      number: r.number,
      type: r.type,
      tags: r.tags.filter((t) => t !== FLAG_TAG),
      level: r.level,
      content: r.content,
      groupRange: r.group_range && r.group_range.length === 2 ? [Number(r.group_range[0]), Number(r.group_range[1])] : null,
      groupMemberIds: r.group_member_ids,
      flagged: r.tags.includes(FLAG_TAG),
      counted,
      pctCorrect: c && counted > 0 ? Math.round((c.correct * 100) / counted) : null,
    };
  });
  const next = f.offset + BANK_PAGE_SIZE;
  return { total, items, nextOffset: next < total && next <= BANK_MAX_OFFSET ? next : null };
}

/** Chi tiết một câu (kèm đáp án): chỉ giáo viên, trong phạm vi ngân hàng. */
export async function bankQuestionDetail(db: Db, id: string): Promise<BankQuestionDetail | null> {
  if (!isUuid(id)) return null;
  const rows = await db
    .select({ q: questions, title: exams.title })
    .from(questions)
    .innerJoin(exams, eq(exams.id, questions.examId))
    .where(sql`${questions.id} = ${id}::uuid and ${bankScope()}`);
  const r = rows[0];
  if (!r) return null;
  let key: string | null = null;
  let group: BankQuestionDetail["group"] = null;
  if (r.q.groupId) {
    const [g] = await db.select().from(questionGroups).where(eq(questionGroups.id, r.q.groupId));
    if (g) {
      key = g.key;
      group = g.content as BankQuestionDetail["group"];
    }
  }
  return { examId: r.q.examId, examTitle: r.title, question: rowToQuestion(r.q, key), group };
}
