export type Rational = { num: bigint; den: bigint };

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
}

const PART = /^([+-]?)(\d+)(?:\.(\d+))?$/;

function parsePart(s: string): Rational | null {
  const m = PART.exec(s);
  if (!m) return null;
  const frac = m[3] ?? "";
  let num = BigInt(m[2]! + frac);
  if (m[1] === "-") num = -num;
  return { num, den: 10n ** BigInt(frac.length) };
}

function normalizeSpaces(s: string): string {
  // mọi khoảng trắng (kể cả nbsp), dấu trừ Unicode -> '-'
  return s.normalize("NFC").replace(/[\s   ]+/g, "").replace(/[−–—]/g, "-");
}

/**
 * Đọc số kiểu Việt Nam: `1,5`, `−3`, `- 3`, `4/6`, `-1/2`.
 * Quy ước: khoảng trắng bên trong bị bỏ ("1 000" = 1000); dấu `,` hoặc `.` đều là dấu thập phân
 * ("1.000" = 1). Trả về phân số đã rút gọn, mẫu > 0; null nếu không phải số hoặc mẫu bằng 0.
 */
export function parseNumeric(s: string): Rational | null {
  const t = normalizeSpaces(s).replace(/,/g, ".");
  if (!t) return null;
  const parts = t.split("/");
  if (parts.length > 2) return null;
  const a = parsePart(parts[0]!);
  if (!a) return null;
  let num = a.num;
  let den = a.den;
  if (parts.length === 2) {
    const b = parsePart(parts[1]!);
    if (!b || b.num === 0n) return null;
    num *= b.den;
    den *= b.num;
  }
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  if (num === 0n) return { num: 0n, den: 1n };
  const g = gcd(num, den);
  return { num: num / g, den: den / g };
}

function normalizeText(s: string): string {
  return normalizeSpaces(s).toLowerCase();
}

/** So đáp án trả lời ngắn: theo giá trị nếu cả hai là số, ngược lại so chuỗi đã chuẩn hoá. */
export function shortAnswerMatches(response: string, answer: string, accept: string[] = []): boolean {
  const normResp = normalizeText(response);
  if (!normResp) return false;
  const numResp = parseNumeric(response);
  for (const cand of [answer, ...accept]) {
    if (numResp) {
      const numCand = parseNumeric(cand);
      if (numCand && numCand.num === numResp.num && numCand.den === numResp.den) return true;
    }
    if (normalizeText(cand) === normResp) return true;
  }
  return false;
}
