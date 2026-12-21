import { describe, expect, it } from "vitest";
import { aiSecrets, keyAad, publicHttpsOrigin, signedImageUrl } from "../src/grading/secrets";

const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const s = aiSecrets(SECRET)!;
const now = new Date("2026-12-21T10:00:00Z");
const nowS = Math.floor(now.getTime() / 1000);
const FAKE_KEY = "sk-test-FAKE-0000000000000000007Q2F";

describe("API key encryption", () => {
  it("round-trips and never stores the plaintext", async () => {
    const enc = await s.encryptKey(FAKE_KEY, keyAad("t1", "claude"));
    expect(enc).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(enc).not.toContain("7Q2F");
    expect(await s.decryptKey(enc, keyAad("t1", "claude"))).toBe(FAKE_KEY);
    expect(await s.encryptKey(FAKE_KEY, keyAad("t1", "claude"))).not.toBe(enc); // random IV
  });
  it("binds the ciphertext to teacher and provider, and to the secret", async () => {
    const enc = await s.encryptKey(FAKE_KEY, keyAad("t1", "claude"));
    expect(await s.decryptKey(enc, keyAad("t2", "claude"))).toBeNull();
    expect(await s.decryptKey(enc, keyAad("t1", "openai"))).toBeNull();
    expect(await aiSecrets("another-secret-0123456789-abcdefghijkl")!.decryptKey(enc, keyAad("t1", "claude"))).toBeNull();
    expect(await s.decryptKey("v1.garbage", keyAad("t1", "claude"))).toBeNull();
    const [v, iv, ct] = enc.split(".");
    // Đổi hẳn ký tự áp chót sang một ký tự khác (nếu trùng thì bản mã không đổi và test sẽ chập chờn).
    const at = ct!.length - 2;
    const swap = ct![at] === "A" ? "B" : "A";
    const flipped = `${v}.${iv}.${ct!.slice(0, at)}${swap}${ct!.slice(at + 1)}`;
    expect(await s.decryptKey(flipped, keyAad("t1", "claude"))).toBeNull();
  });
  it("is disabled without a long enough secret", () => {
    expect(aiSecrets(undefined)).toBeNull();
    expect(aiSecrets("short")).toBeNull();
  });
});

describe("signed image URLs", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  it("verifies until expiry (15 minutes), then fails", async () => {
    const sig = await s.signImage(id, now);
    expect(sig.exp).toBe(nowS + 900);
    expect(await s.verifyImage(id, String(sig.exp), sig.sig, now)).toBe(true);
    expect(await s.verifyImage(id, String(sig.exp), sig.sig, new Date((sig.exp) * 1000))).toBe(true);
    expect(await s.verifyImage(id, String(sig.exp), sig.sig, new Date((sig.exp + 1) * 1000))).toBe(false);
  });
  it("rejects tampering with id, exp or sig, and far-future exp even if signed", async () => {
    const sig = await s.signImage(id, now);
    expect(await s.verifyImage("11111111-2222-4333-8444-555555555556", String(sig.exp), sig.sig, now)).toBe(false);
    expect(await s.verifyImage(id, String(sig.exp + 60), sig.sig, now)).toBe(false);
    expect(await s.verifyImage(id, String(sig.exp), sig.sig.replace(/^./, (c) => (c === "A" ? "B" : "A")), now)).toBe(false);
    expect(await s.verifyImage(id, `${sig.exp}.0`, sig.sig, now)).toBe(false);
    expect(await s.verifyImage(id, String(sig.exp), "", now)).toBe(false);
    const future = await s.signImage(id, new Date(now.getTime() + 86_400_000)); // exp ≈ now + 1 day
    expect(await s.verifyImage(id, String(future.exp), future.sig, now)).toBe(false);
    const other = aiSecrets("another-secret-0123456789-abcdefghijkl")!;
    expect(await other.verifyImage(id, String(sig.exp), sig.sig, now)).toBe(false);
  });
  it("builds the URL and accepts only public https origins", () => {
    expect(signedImageUrl("https://ttc.example.com", id, { exp: 5, sig: "abc" })).toBe(`https://ttc.example.com/api/v1/essay-images/${id}/signed?exp=5&sig=abc`);
    expect(publicHttpsOrigin("https://ttc.example.com")).toBe("https://ttc.example.com");
    for (const o of ["http://ttc.example.com", "https://localhost:8787", "https://127.0.0.1", "https://app.localhost", "https://x.test", "https://192.168.1.5", null]) {
      expect(publicHttpsOrigin(o)).toBeNull();
    }
  });
});
