import { describe, expect, it } from "vitest";
import { isBlank } from "../src/index";

describe("isBlank", () => {
  it("blank", () => {
    expect(isBlank(null)).toBe(true);
    expect(isBlank({ tf: [null, null, null, null] })).toBe(true);
    expect(isBlank({ text: "  " })).toBe(true);
  });
  it("not blank", () => {
    expect(isBlank({ choice: "A" })).toBe(false);
    expect(isBlank({ tf: [true, null, null, null] })).toBe(false);
    expect(isBlank({ text: "0" })).toBe(false);
  });
});
