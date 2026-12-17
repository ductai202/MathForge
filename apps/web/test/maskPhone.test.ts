import { describe, expect, it } from "vitest";
import { maskPhone } from "../src/lib/teacher-errors";

describe("maskPhone", () => {
  it("keeps the first 4 and last 3 digits", () => {
    expect(maskPhone("0903123118")).toBe("0903 xxx 118");
    expect(maskPhone("0985123402")).toBe("0985 xxx 402");
  });
  it("leaves unexpected strings alone", () => {
    expect(maskPhone("12345")).toBe("12345");
  });
});
