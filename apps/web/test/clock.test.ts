import { describe, expect, it } from "vitest";
import { formatClock, remainingMs, serverOffsetMs } from "../src/lib/clock";

const T = (hms: string) => `2026-12-17T${hms}.000Z`;

describe("clock", () => {
  it("uses the server offset when the device clock is 10 minutes fast", () => {
    const client = Date.parse(T("10:10:00"));
    const off = serverOffsetMs(T("10:00:00"), client);
    expect(off).toBe(-10 * 60_000);
    expect(remainingMs(T("10:30:00"), off, client)).toBe(30 * 60_000);
    // 1 phút sau trên máy học sinh
    expect(remainingMs(T("10:30:00"), off, client + 60_000)).toBe(29 * 60_000);
  });

  it("handles a slow device clock and never goes negative", () => {
    const client = Date.parse(T("09:50:00"));
    const off = serverOffsetMs(T("10:00:00"), client);
    expect(remainingMs(T("10:30:00"), off, client)).toBe(30 * 60_000);
    expect(remainingMs(T("10:30:00"), off, client + 31 * 60_000)).toBe(0);
  });

  it("formats the clock", () => {
    expect(formatClock(3_134_000)).toBe("52:14");
    expect(formatClock(222_000)).toBe("03:42");
    expect(formatClock(3_909_000)).toBe("1:05:09");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(500)).toBe("00:01");
    expect(formatClock(-5)).toBe("00:00");
  });
});
