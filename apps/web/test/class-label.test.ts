import { describe, expect, it } from "vitest";
import { classLabel } from "../src/lib/format";

describe("classLabel", () => {
  it("adds 'Lớp' only when the name does not already start with it", () => {
    expect(classLabel("12A1")).toBe("Lớp 12A1");
    expect(classLabel("Lớp QA")).toBe("Lớp QA");
    expect(classLabel("lớp 12A1")).toBe("lớp 12A1");
    expect(classLabel("Lớpabc")).toBe("Lớp Lớpabc");
  });
});
