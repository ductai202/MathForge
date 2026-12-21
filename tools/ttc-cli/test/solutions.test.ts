import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attachAnswers } from "../src/dethi/merge";
import { parseDethiExam } from "../src/dethi/parse-exam";
import { convertProject } from "../src/dethi/project";

const parse = (src: string) => parseDethiExam(`\\de{1}{}\n${src}`, "t.tex");
const j = (x: unknown) => JSON.stringify(x ?? null);
const CHON = "\\begin{chon}\\task a\\task b\\task c\\task d\\end{chon}";
const DS = "\\begin{ds}\\task a\\task b\\task c\\task d\\end{ds}";
const flagged = (q: { tags?: string[] }) => q.tags?.includes("can-kiem-tra") ?? false;

describe("\\loigiai", () => {
  const forms: [string, (stem: string, marker: string) => string][] = [
    ["sau phương án", (s, m) => `\\cau{${s}}${m}\n\\loigiai{Bí mật {lồng {sâu}} $x^{2}$}`],
    ["trước phương án", (s, m) => `\\cau{${s}}\n\\loigiai{Bí mật {lồng {sâu}} $x^{2}$}\n${m}`],
    ["trong \\cau", (s, m) => `\\cau{${s} \\loigiai{Bí mật {lồng {sâu}} $x^{2}$}}${m}`],
    ["môi trường", (s, m) => `\\cau{${s}}${m}\n\\begin{loigiai}\nBí mật {lồng {sâu}}\n\n$x^{2}$\n\\begin{itemize}\\item ý một\\end{itemize}\n\\end{loigiai}`],
  ];
  for (const [name, make] of forms) {
    for (const [kind, marker] of [["mcq", CHON], ["ds", DS], ["short", "\\hsaO"], ["KQ", "\\KQ[4]"]]) {
      it(`${name} / ${kind}: vào solution của đúng câu, kể cả câu cuối`, () => {
        const e = parse(`${make("Hỏi một", marker)}\n${make("Hỏi hai", marker)}`);
        expect(e.groups).toEqual([]);
        for (const q of e.questions) {
          expect(j(q.solution)).toContain("Bí mật");
          expect(j(q.solution)).toContain("$x^{2}$");
          expect(j([q.content, q.choices, q.statements])).not.toContain("Bí mật");
          expect(q.groupId ?? null).toBeNull();
          expect(flagged(q)).toBe(false);
        }
      });
    }
  }
  it("không đóng ngoặc: vẫn không lộ, gắn can-kiem-tra", () => {
    const e = parse("\\cau{A}\\hsaO\n\\loigiai{Bí mật\n\\cau{B}\\hsaO");
    expect(j([e.groups, e.questions.map((q) => q.content)])).not.toContain("Bí mật");
    expect(flagged(e.questions[0])).toBe(true);
  });
  it("trước câu đầu tiên: không thành đoạn dẫn, có cảnh báo", () => {
    const e = parse("\\loigiai{Bí mật}\n\\cau{A}\\hsaO");
    expect(e.groups).toEqual([]);
    expect(e.warnings.length).toBeGreaterThan(0);
    expect(flagged(e.questions[0])).toBe(true);
  });
  it("attachAnswers giữ solution cho mọi loại", () => {
    const e = parse(`\\cau{A}${CHON}\\loigiai{S1}\n\\cau{B}${DS}\\loigiai{S2}\n\\cau{C}\\hsaO\\loigiai{S3}`);
    const r = attachAnswers(e.questions, new Map([[1, "A"], [2, "ĐĐĐĐ"], [3, "1"]]), () => {});
    expect(r.map((q) => j(q.solution).match(/S\d/)?.[0])).toEqual(["S1", "S2", "S3"]);
  });
});

describe("\\dapso", () => {
  it("câu trả lời ngắn: thành đáp án, không vào đề", () => {
    const e = parse("\\cau{A}\\dapso{$12{,}5$}\\hsaO\n\\cau{B}\\hsaO\n\\dapso{7}");
    expect(j(e.questions.map((q) => q.content))).not.toMatch(/12|7/);
    const w: string[] = [];
    const r = attachAnswers(e.questions, undefined, (m) => w.push(m));
    expect(r.map((q) => ("answer" in q ? q.answer : undefined))).toEqual(["12,5", "7"]);
    expect(r.some(flagged)).toBe(false);
  });
  it("lệch với bảng đáp án: giữ bảng, cảnh báo, gắn nhãn; khớp thì không", () => {
    const e = parse("\\cau{A}\\hsaO\\dapso{5}\n\\cau{B}\\hsaO\\dapso{0,5}");
    const w: string[] = [];
    const r = attachAnswers(e.questions, new Map([[1, "6"], [2, "1/2"]]), (m) => w.push(m));
    expect(r.map((q) => ("answer" in q ? q.answer : undefined))).toEqual(["6", "1/2"]);
    expect(r.map(flagged)).toEqual([true, false]);
    expect(w).toHaveLength(1);
  });
  it("\\dapso thay cho dấu hiệu đáp án", () => {
    const e = parse("\\cau{A}\\dapso{3}\n\\cau{B}\\hsaO");
    expect(e.questions[0].type).toBe("short_answer");
    expect(e.warnings).toEqual([]);
  });
  it("trắc nghiệm, đúng/sai, đáp số dài, và trong lời giải: vào solution", () => {
    const e = parse(`\\cau{A}${CHON}\\dapso{42}\n\\cau{B}${DS}\\dapso{43}\n\\cau{C}\\hsaO\\dapso{$\\sqrt{44}$}\n\\cau{D}\\hsaO\\loigiai{Giải. \\dapso{45}}`);
    expect(e.groups).toEqual([]);
    expect(j(e.questions.map((q) => [q.content, q.choices, q.statements]))).not.toMatch(/4[2345]/);
    expect(e.questions.map((q) => j(q.solution).match(/4[2345]/)?.[0])).toEqual(["42", "43", "44", "45"]);
  });
});

describe("chữ lạ giữa các câu", () => {
  for (const stray of ["Lời giải: bí mật.", "\\huongdan{bí mật}", "Đáp số: bí mật từ 2 đến 3", "Ghi chú bí mật"]) {
    it(`${stray}: không thành đoạn dẫn, gắn can-kiem-tra`, () => {
      const e = parse(`\\cau{A}\\hsaO\n${stray}\n\\cau{B}\\hsaO`);
      expect(e.groups).toEqual([]);
      expect(j(e.questions.map((q) => q.content))).not.toContain("bí mật");
      expect(j(e.questions[0].solution)).toContain("bí mật");
      expect(e.questions.map(flagged)).toEqual([true, true]);
      expect(e.warnings.some((w) => w.includes("câu 1") && w.includes("không phải đoạn dẫn"))).toBe(true);
    });
  }
  it("sau câu cuối và trước câu đầu", () => {
    const e = parse("Ghi chú đầu\n\\cau{A}\\hsaO\n\\cau{B}\\hsaO\nbí mật cuối");
    expect(e.groups).toEqual([]);
    expect(e.questions.map(flagged)).toEqual([true, true]);
    expect(j(e.questions[1].solution)).toContain("bí mật cuối");
  });
  it("lời giải đứng trước câu đoạn dẫn: không kéo vào đoạn dẫn", () => {
    const e = parse("\\cau{A}\\hsaO\nLời giải bí mật.\n\n\\emph{Dựa vào dữ kiện sau, trả lời các câu từ 2 đến 2.}\n\\cau{B}\\hsaO");
    expect(e.groups).toEqual([]);
    expect(e.questions.map(flagged)).toEqual([true, true]);
  });
  it("câu không có dấu hiệu đáp án được gắn nhãn", () => {
    expect(flagged(parse("\\cau{A}\nchữ thừa").questions[0])).toBe(true);
  });
});

describe("số phương án khác 4", () => {
  it("gắn can-kiem-tra và cảnh báo", () => {
    const e = parse("\\cau{A}\\begin{chon}\\task a\\task b\\task c\\end{chon}\n\\cau{B}\\begin{ds}\\task a\\task b\\task c\\task d\\task e\\end{ds}");
    expect(e.questions.map(flagged)).toEqual([true, true]);
    expect(attachAnswers(e.questions, new Map([[1, "A"], [2, "ĐĐĐĐ"]]), () => {}).map(flagged)).toEqual([true, true]);
    expect(e.warnings).toHaveLength(2);
  });
});

describe("BOM", () => {
  it("convert đọc được file .tex có BOM", async () => {
    const d = await mkdtemp(join(tmpdir(), "ttc-bom-"));
    await mkdir(join(d, "chapters"));
    await writeFile(join(d, "chapters", "ch01.tex"), "\uFEFF\\input{chapters/a}\n");
    await writeFile(join(d, "chapters", "a.tex"), "\uFEFF\\de{1}{}\n\\cau{Hỏi}\\hsaO\n");
    const out = await mkdtemp(join(tmpdir(), "ttc-bom-out-"));
    const r = await convertProject(d, out, { codePrefix: "bom", skipFigures: true });
    expect(r.exams).toHaveLength(1);
    expect(await readFile(join(out, "bom-de01", "exam.json"), "utf8")).not.toContain("\uFEFF");
  });
});
