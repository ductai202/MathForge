import { beforeAll, describe, expect, it, vi } from "vitest";
import * as password from "../src/auth/password";
import { createHarness, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

let h: Harness;
let A: { id: string; cookie: string };
let B: { id: string; cookie: string };
let cls: { id: string };
let other: { id: string };

beforeAll(async () => {
  h = await createHarness();
  A = await h.login();
  B = await h.login();
  const member = await seedStudent(h.db, { phone: "0911000001", code: "TTC-5001" });
  const pending = await seedStudent(h.db, { phone: "0911000003", code: "TTC-5003" });
  const elsewhere = await seedStudent(h.db, { phone: "0911000002", code: "TTC-5002" });
  cls = await seedClass(h.db, A.id, {
    code: "ROS-1",
    members: [
      { userId: member.id, status: "active" },
      { userId: pending.id, status: "pending" },
    ],
  });
  other = await seedClass(h.db, A.id, { code: "ROS-2", members: [{ userId: elsewhere.id, status: "active" }] });
});

const check = (rows: unknown, cookie = A.cookie, id = cls.id) =>
  h.req("POST", `/classes/${id}/students/import-check`, { cookie, body: { rows } });

describe("POST /classes/:id/students/import-check", () => {
  it("M6: a name made only of invisible characters is missing_name (same cleaning as creation)", async () => {
    const out = await j(await check([{ name: "\u200b\u200e\u2060", phone: "0912000777" }]));
    expect(out[0]).toMatchObject({ status: "error", error: "missing_name" });
  });
  it("returns one status per row in the documented order", async () => {
    const res = await check([
      { name: "Nguyễn Văn A", phone: "0912000001", school: "THPT X", grade: "12A1" },
      { name: "   ", phone: "0912000002" },
      { name: "Trần B", phone: "123" },
      { name: "Lê C", phone: "0912 000 001" },
      { name: "Phạm D", phone: "0911000001" },
      { name: "Hoàng E", phone: "0911000002" },
    ]);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const out = await j(res);
    expect(out).toEqual([
      { index: 0, status: "ok", phone: "0912000001" },
      { index: 1, status: "error", phone: "0912000002", error: "missing_name" },
      { index: 2, status: "error", phone: null, error: "invalid_phone" },
      { index: 3, status: "error", phone: "0912000001", error: "duplicate_in_file", dupOf: 0 },
      { index: 4, status: "already_member", phone: "0911000001", username: "TTC-5001" },
      { index: 5, status: "error", phone: "0911000002", error: "phone_exists", username: "TTC-5002" },
    ]);
  });

  it("treats pending members as already in the class and rows without phone as ok", async () => {
    const out = await j(await check([{ name: "Chờ duyệt", phone: "0911000003" }, { name: "Không SĐT" }, { name: "Rỗng", phone: "" }]));
    expect(out.map((r: any) => r.status)).toEqual(["already_member", "ok", "ok"]);
  });

  it("checks a member of another class of the same teacher as phone_exists", async () => {
    const out = await j(await check([{ name: "X", phone: "0911000001" }], A.cookie, other.id));
    expect(out[0]).toMatchObject({ status: "error", error: "phone_exists", username: "TTC-5001" });
  });

  it("flags names longer than the create-student limit, and the create route uses the same limit", async () => {
    const long = "A".repeat(201);
    const out = await j(await check([{ name: long }, { name: "A".repeat(200) }]));
    expect(out[0]).toMatchObject({ status: "error", error: "name_too_long" });
    expect(out[1].status).toBe("ok");
    const res = await h.req("POST", `/classes/${cls.id}/students`, { cookie: A.cookie, body: { name: long } });
    expect(res.status).toBe(400);
  });

  it("normalizes +84 phones", async () => {
    const out = await j(await check([{ name: "Số quốc tế", phone: "+84 912.345.678" }]));
    expect(out[0]).toEqual({ index: 0, status: "ok", phone: "0912345678" });
  });

  it("checks 300 rows without hashing any password", async () => {
    const spy = vi.spyOn(password, "hashPassword");
    const rows = Array.from({ length: 300 }, (_, i) => ({ name: `Học sinh ${i}`, phone: `0913${String(i).padStart(6, "0")}` }));
    const res = await check(rows);
    expect(res.status).toBe(200);
    const out = await j(res);
    expect(out).toHaveLength(300);
    expect(out.every((r: any) => r.status === "ok")).toBe(true);
    expect(spy).toHaveBeenCalledTimes(0);
    // Spy có hiệu lực: tạo một tài khoản thì băm đúng 1 lần.
    const t = await h.login();
    const c2 = await seedClass(h.db, t.id, { code: "ROS-SPY" });
    expect((await h.req("POST", `/classes/${c2.id}/students`, { cookie: t.cookie, body: { name: "Spy" } })).status).toBe(201);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("rejects 301 rows, empty or malformed bodies, and oversized payloads", async () => {
    const rows = Array.from({ length: 301 }, (_, i) => ({ name: `HS ${i}` }));
    const res = await check(rows);
    expect(res.status).toBe(400);
    expect(await j(res)).toEqual({ error: "too_many_rows" });
    for (const bad of [[], "x", null, [{ name: 1 }], [{ name: "a", phone: 912345678 }], ["a"]]) {
      const r = await check(bad);
      expect(r.status).toBe(400);
      expect((await j(r)).error).toBe("invalid_body");
    }
    const big = await check([{ name: "x".repeat(300 * 1024) }]);
    expect(big.status).toBe(413);
    expect((await j(big)).error).toBe("payload_too_large");
  });

  it("hides another teacher's class and requires a teacher", async () => {
    const res = await check([{ name: "A" }], B.cookie);
    expect(res.status).toBe(404);
    expect(await j(res)).toEqual({ error: "not_found" });
    expect((await check([{ name: "A" }], B.cookie, "not-a-uuid")).status).toBe(404);
    const s = await seedStudent(h.db, { code: "TTC-5099" });
    const sc = await h.loginWith(s.username, s.password);
    expect((await check([{ name: "A" }], sc)).status).toBe(403);
    expect((await h.req("POST", `/classes/${cls.id}/students/import-check`, { body: { rows: [{ name: "A" }] } })).status).toBe(401);
  });

  it("does not create any account", async () => {
    await check([{ name: "Không tạo", phone: "0914000001" }]);
    const again = await j(await check([{ name: "Không tạo", phone: "0914000001" }]));
    expect(again[0].status).toBe("ok");
    const d = await j(await h.req("GET", `/classes/${cls.id}`, { cookie: A.cookie }));
    expect(d.members.map((m: any) => m.username)).toEqual(["TTC-5001"]);
  });
});
