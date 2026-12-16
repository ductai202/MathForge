import { describe, expect, it } from "vitest";
import { EXAM_FORMAT } from "../src/index";

describe("smoke", () => {
  it("exposes the exam format id", () => {
    expect(EXAM_FORMAT).toBe("ttc-exam/v1");
  });
});
