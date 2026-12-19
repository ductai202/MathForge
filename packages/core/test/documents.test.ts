import { describe, expect, it } from "vitest";
import { isYoutubeUrl } from "../src";

describe("isYoutubeUrl", () => {
  it("accepts https YouTube hosts", () => {
    for (const u of ["https://youtu.be/abc", "https://www.youtube.com/watch?v=abc", "https://youtube.com/watch?v=a", "https://m.youtube.com/watch?v=a"])
      expect(isYoutubeUrl(u)).toBe(true);
  });
  it("rejects http, other hosts, userinfo, ports, junk", () => {
    for (const u of [
      "http://youtu.be/abc", "https://evil.com/watch?v=a", "https://youtube.com.evil.com/a", "https://user:pw@youtu.be/a",
      "https://user@youtu.be/a", "https://youtu.be:8443/a", "not a url", "", "javascript:alert(1)", `https://youtu.be/${"a".repeat(2000)}`,
    ])
      expect(isYoutubeUrl(u)).toBe(false);
  });
});
