import { describe, expect, it, vi, afterEach } from "vitest";
import { buildProgram } from "../src/cli";

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.TTC_API_KEY;
  process.exitCode = undefined;
});

describe("cli program", () => {
  it("registers convert and push", () => {
    expect(buildProgram().commands.map((c) => c.name()).sort()).toEqual(["convert", "push"]);
  });

  it("push without an API key fails with a Vietnamese message", async () => {
    const program = buildProgram();
    await expect(program.parseAsync(["node", "ttc", "push", ".", "--api", "http://x.test"])).rejects.toThrow(/khoá API/);
  });

  it("push with nothing to push exits with code 1", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const program = buildProgram();
    await program.parseAsync(["node", "ttc", "push", "./khong-co-thu-muc-nay", "--api", "http://x.test", "--key", "ttc_k"]);
    expect(process.exitCode).toBe(1);
    expect(log.mock.calls.flat().join("\n")).toContain("exam.json");
  });
});
