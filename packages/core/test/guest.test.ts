import { describe, expect, it } from "vitest";
import { consentText, DEFAULT_CTA, GUEST_STATUS_LABEL, guestLevel, tagVerdicts, teacherRef } from "../src/index";

describe("guestLevel", () => {
  it.each([
    [31, 50, "Khá"], [40, 50, "Giỏi"], [20, 50, "Trung bình"], [19.5, 50, "Cần cố gắng"], [0, 0, "Cần cố gắng"],
    [30, 50, "Khá"], [39.9, 50, "Khá"], [40, 50, "Giỏi"], [20, 50, "Trung bình"], [19.9, 50, "Cần cố gắng"],
    [6, 10, "Khá"], [8, 10, "Giỏi"], [7.9, 10, "Khá"], [4, 10, "Trung bình"], [3.9, 10, "Cần cố gắng"],
    [10, 0, "Cần cố gắng"], [5, -1, "Cần cố gắng"],
  ] as const)("%s/%s -> %s", (s, m, l) => expect(guestLevel(s, m)).toBe(l));
  it("exact-percent boundaries on awkward denominators", () => {
    expect(guestLevel(2, 5)).toBe("Trung bình"); // 40%
    expect(guestLevel(3, 5)).toBe("Khá"); // 60%
    expect(guestLevel(4, 5)).toBe("Giỏi"); // 80%
    expect(guestLevel(7, 7)).toBe("Giỏi");
  });
});

describe("tagVerdicts", () => {
  it("picks top 2 good then bottom 2 improve, ignoring total < 2", () => {
    const r = tagVerdicts([
      { tag: "a", correct: 4, total: 5 }, { tag: "b", correct: 1, total: 4 }, { tag: "c", correct: 1, total: 1 },
      { tag: "d", correct: 3, total: 5 }, { tag: "e", correct: 2, total: 2 }, { tag: "f", correct: 0, total: 3 },
    ]);
    expect(r.map((x) => `${x.tag}:${x.verdict}`)).toEqual(["e:good", "a:good", "f:improve", "b:improve"]);
    expect(r[0]).toEqual({ tag: "e", verdict: "good", correct: 2, total: 2 });
  });
  it("ties keep input order", () => {
    const r = tagVerdicts([{ tag: "x", correct: 1, total: 2 }, { tag: "y", correct: 1, total: 2 }]);
    expect(r.map((t) => t.tag)).toEqual(["x", "y"]);
  });
});

describe("tagVerdicts edges", () => {
  it("caps improve at 2 and good at 2", () => {
    const r = tagVerdicts([
      { tag: "a", correct: 0, total: 4 }, { tag: "b", correct: 1, total: 4 }, { tag: "c", correct: 2, total: 4 },
      { tag: "d", correct: 4, total: 4 }, { tag: "e", correct: 3, total: 4 }, { tag: "f", correct: 3, total: 5 },
    ]);
    expect(r.map((x) => `${x.tag}:${x.verdict}`)).toEqual(["d:good", "e:good", "a:improve", "b:improve"]);
  });
  it("empty tags and tags with total < 2 yield nothing", () => {
    expect(tagVerdicts([])).toEqual([]);
    expect(tagVerdicts([{ tag: "z", correct: 1, total: 1 }, { tag: "w", correct: 0, total: 0 }])).toEqual([]);
  });
  it("single qualifying tag", () => {
    expect(tagVerdicts([{ tag: "z", correct: 1, total: 1 }, { tag: "y", correct: 2, total: 3 }])).toEqual([
      { tag: "y", verdict: "good", correct: 2, total: 3 },
    ]);
  });
});

describe("guest helpers", () => {
  it("teacherRef and consentText", () => {
    expect(teacherRef("Thầy Long")).toBe("thầy Long");
    expect(consentText("Thầy Long")).toBe("Thông tin chỉ dùng để thầy Long liên hệ tư vấn.");
  });
  it("labels and default cta", () => {
    expect(GUEST_STATUS_LABEL.new).toBe("Chưa liên hệ");
    expect(GUEST_STATUS_LABEL.wants_callback).toBe("Muốn tư vấn");
    expect(GUEST_STATUS_LABEL.called_enrolled).toBe("Đã gọi · đăng ký lớp");
    expect(GUEST_STATUS_LABEL.called_pending).toBe("Đã gọi · chưa chốt");
    expect(DEFAULT_CTA.title).toBe("Muốn tăng điểm nhanh hơn?");
  });
});
