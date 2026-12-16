import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { generateTempPassword } from "../src/auth/passwords-temp";
import { users } from "../src/db/schema";
import { createHarness, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

let h: Harness;
let teacherId: string;
beforeAll(async () => {
  h = await createHarness();
  teacherId = (await h.login()).id;
});

const userRow = async (id: string) => (await h.db.select().from(users).where(eq(users.id, id)))[0]!;

describe("student login", () => {
  it("accepts phone (any format) and student code in any case", async () => {
    const s = await seedStudent(h.db, { code: "TTC-0001", phone: "0912345678" });
    for (const u of ["0912 345 678", "ttc-0001", "TTC-0001", "+84912345678"]) {
      const res = await h.req("POST", "/auth/login", { body: { username: u, password: s.password } });
      expect(res.status, u).toBe(200);
      const body = await j(res);
      expect(body.user.username).toBe("TTC-0001");
      expect(body.user.phone).toBe("0912345678");
      expect(body.user.mustChangePassword).toBe(false);
    }
    expect((await userRow(s.id)).lastLoginAt).not.toBeNull();
  });

  it("blocks students whose only memberships are pending", async () => {
    const s = await seedStudent(h.db, { code: "TTC-0002" });
    await seedClass(h.db, teacherId, { code: "PEND-1", members: [{ userId: s.id, status: "pending" }] });
    const res = await h.req("POST", "/auth/login", { body: { username: s.username, password: s.password } });
    expect(res.status).toBe(403);
    expect((await j(res)).error).toBe("pending_approval");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("lets pending+active students in", async () => {
    const s = await seedStudent(h.db, { code: "TTC-0003" });
    await seedClass(h.db, teacherId, {
      code: "PEND-2",
      members: [{ userId: s.id, status: "pending" }],
    });
    await seedClass(h.db, teacherId, { code: "ACT-2", members: [{ userId: s.id, status: "active" }] });
    const res = await h.req("POST", "/auth/login", { body: { username: s.username, password: s.password } });
    expect(res.status).toBe(200);
  });
});

describe("must change password", () => {
  it("guards routes before role check, but allows /auth/me", async () => {
    const s = await seedStudent(h.db, { mustChange: true });
    const cookie = await h.loginWith(s.username, s.password);
    const exams = await h.req("GET", "/exams", { cookie });
    expect(exams.status).toBe(403);
    expect((await j(exams)).error).toBe("must_change_password");
    const meRes = await h.req("GET", "/auth/me", { cookie });
    expect(meRes.status).toBe(200);
    expect((await j(meRes)).user.mustChangePassword).toBe(true);
  });

  it("changes password without currentPassword, drops other sessions", async () => {
    const s = await seedStudent(h.db, { mustChange: true });
    const cookie = await h.loginWith(s.username, s.password);
    const other = await h.loginWith(s.username, s.password);
    const res = await h.req("POST", "/auth/change-password", { cookie, body: { newPassword: "newpass123" } });
    expect(res.status).toBe(204);
    const meRes = await h.req("GET", "/auth/me", { cookie });
    expect((await j(meRes)).user.mustChangePassword).toBe(false);
    expect((await h.req("GET", "/auth/me", { cookie: other })).status).toBe(401);
    await h.loginWith(s.username, "newpass123");
  });

  it("rejects weak passwords", async () => {
    const s = await seedStudent(h.db, { mustChange: true });
    const cookie = await h.loginWith(s.username, s.password);
    const res = await h.req("POST", "/auth/change-password", { cookie, body: { newPassword: "1234567" } });
    expect(res.status).toBe(400);
    expect((await j(res)).error).toBe("weak_password");
  });

  it("rejects passwords longer than 128 characters", async () => {
    const s = await seedStudent(h.db, { mustChange: true });
    const cookie = await h.loginWith(s.username, s.password);
    const long = await h.req("POST", "/auth/change-password", { cookie, body: { newPassword: "a".repeat(129) } });
    expect(long.status).toBe(400);
    expect((await j(long)).error).toBe("weak_password");
    const ok = await h.req("POST", "/auth/change-password", { cookie, body: { newPassword: "a".repeat(128) } });
    expect(ok.status).toBe(204);
  });

  it("requires a correct currentPassword otherwise", async () => {
    const s = await seedStudent(h.db);
    const cookie = await h.loginWith(s.username, s.password);
    const missing = await h.req("POST", "/auth/change-password", { cookie, body: { newPassword: "newpass123" } });
    expect(missing.status).toBe(401);
    const wrong = await h.req("POST", "/auth/change-password", {
      cookie,
      body: { currentPassword: "nope nope nope", newPassword: "newpass123" },
    });
    expect(wrong.status).toBe(401);
    const ok = await h.req("POST", "/auth/change-password", {
      cookie,
      body: { currentPassword: s.password, newPassword: "newpass123" },
    });
    expect(ok.status).toBe(204);
  });
});

describe("forgot password", () => {
  it("is silent for unknown phones and flags known ones", async () => {
    const s = await seedStudent(h.db, { phone: "0988777666" });
    const unknown = await h.req("POST", "/auth/forgot", { body: { phone: "0300000000" } });
    expect(unknown.status).toBe(204);
    expect((await userRow(s.id)).resetRequestedAt).toBeNull();
    const known = await h.req("POST", "/auth/forgot", { body: { phone: "0988 777 666" } });
    expect(known.status).toBe(204);
    expect((await userRow(s.id)).resetRequestedAt).not.toBeNull();
  });
});

describe("generateTempPassword", () => {
  it("uses the allowed alphabet", () => {
    for (let i = 0; i < 50; i++) expect(generateTempPassword()).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
  });
});
