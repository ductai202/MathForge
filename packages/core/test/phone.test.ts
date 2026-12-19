import { describe, expect, it } from "vitest";
import { formatPhone, maskPhone, normalizePhone } from "../src/index";

describe("phone", () => {
  it.each(["0912 345 678", "+84 912.345.678", "84912345678", "0912-345-678"])("normalizes %s", (s) => {
    expect(normalizePhone(s)).toBe("0912345678");
  });
  it.each(["12345", "09123456789", "abc"])("rejects %s", (s) => {
    expect(normalizePhone(s)).toBeNull();
  });
  it("formats", () => expect(formatPhone("0912345678")).toBe("0912 345 678"));
  it("format leaves non-0xxxxxxxxx strings alone", () => {
    expect(formatPhone("1234567890")).toBe("1234567890");
    expect(formatPhone("12345")).toBe("12345");
  });
  it("masks", () => expect(maskPhone("0987654321")).toBe("0987 xxx 321"));
  it("mask leaves odd strings", () => expect(maskPhone("12345")).toBe("12345"));
});
