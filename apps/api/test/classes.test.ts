import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createStudent, nextStudentCode } from "../src/classes/students";
import { classMembers, sessions, users } from "../src/db/schema";
import { createHarness, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

let h: Harness;
let A: { id: string; cookie: string };
let B: { id: string; cookie: string };
beforeAll(async () => {
  h = await createHarness({ config: { zaloUrl: "https://zalo.me/g/abc" } });
  A = await h.login();
  B = await h.login();
});

const mk = async (cookie: string, code: string, extra: Record<string, unknown> = {}) =>
  h.req("POST", "/classes", { cookie, body: { name: `Lớp ${code}`, code, selfRegister: true, ...extra } });

describe("classes CRUD", () => {
  it("normalizes code, rejects duplicates and bad formats", async () => {
    const res = await mk(A.cookie, " hsa-k25 ");
    expect(res.status).toBe(201);
    const c = await j(res);
    expect(c.code).toBe("HSA-K25");
    expect(c.studentCount).toBe(0);
    expect(c.avg10).toBeNull();
    expect((await mk(A.cookie, "HSA-K25")).status).toBe(409);
    expect((await j(await mk(B.cookie, "hsa-k25"))).error).toBe("class_code_exists");
    expect((await mk(A.cookie, "ab")).status).toBe(400);
    expect((await j(await mk(A.cookie, "bad code!"))).error).toBe("invalid_body");
  });

  it("hides other teachers' classes", async () => {
    const c = await j(await mk(A.cookie, "OWN-A1"));
    expect((await h.req("GET", `/classes/${c.id}`, { cookie: B.cookie })).status).toBe(404);
    expect((await h.req("PATCH", `/classes/${c.id}`, { cookie: B.cookie, body: { name: "x" } })).status).toBe(404);
    expect((await h.req("GET", `/classes/${c.id}`, { cookie: A.cookie })).status).toBe(200);
    const list = await j(await h.req("GET", "/classes", { cookie: B.cookie }));
    expect(list.some((x: any) => x.id === c.id)).toBe(false);
  });

  it("lists open classes before archived; archive turns off selfRegister", async () => {
    const t = await h.login();
    const c1 = await j(await mk(t.cookie, "ORD-1"));
    const c2 = await j(await mk(t.cookie, "ORD-2"));
    const p = await h.req("PATCH", `/classes/${c1.id}`, { cookie: t.cookie, body: { archived: true, selfRegister: true } });
    const patched = await j(p);
    expect(patched.archivedAt).not.toBeNull();
    expect(patched.selfRegister).toBe(false);
    const list = await j(await h.req("GET", "/classes", { cookie: t.cookie }));
    expect(list.map((x: any) => x.id)).toEqual([c2.id, c1.id]);
  });
});

describe("student accounts", () => {
  it("creates sequential codes with usable temp passwords", async () => {
    const h2 = await createHarness();
    const t = await h2.login();
    const c = await j(await h2.req("POST", "/classes", { cookie: t.cookie, body: { name: "L", code: "SEQ-1", selfRegister: true } }));
    const r1 = await h2.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "An", phone: "0912 345 678" } });
    expect(r1.status).toBe(201);
    const s1 = await j(r1);
    const s2 = await j(await h2.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "Bình" } }));
    expect(s1.username).toBe("TTC-0001");
    expect(s2.username).toBe("TTC-0002");
    expect(s1.tempPassword).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
    const cookie = await h2.loginWith(s1.username, s1.tempPassword);
    const me = await j(await h2.req("GET", "/auth/me", { cookie }));
    expect(me.user.mustChangePassword).toBe(true);
    expect(me.user.phone).toBe("0912345678");
    const dup = await h2.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "Trùng", phone: "+84912345678" } });
    expect(dup.status).toBe(409);
    expect((await j(dup)).error).toBe("phone_exists");
    const d = await j(await h2.req("GET", `/classes/${c.id}`, { cookie: t.cookie }));
    expect(d.members.map((m: any) => m.username)).toEqual(["TTC-0001", "TTC-0002"]);
    expect(d.class.studentCount).toBe(2);
    expect(d.members[0].avg10).toBeNull();
    expect(d.members[0].submittedCount).toBe(0);
    expect((await h2.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "x", phone: "123" } })).status).toBe(400);
  });
});

describe("self registration & approval", () => {
  it("register -> pending -> approve / reject", async () => {
    const t = await h.login();
    const c = await j(await mk(t.cookie, "REG-1"));
    const reg = (name: string, phone: string, extra: Record<string, unknown> = {}) =>
      h.req("POST", "/auth/register", { body: { classCode: "reg-1", name, phone, password: "matkhau123", ...extra } });
    const r = await reg("Cường", "0933000001");
    expect(r.status).toBe(201);
    expect(await j(r)).toEqual({ status: "pending" });
    const d = await j(await h.req("GET", `/classes/${c.id}`, { cookie: t.cookie }));
    expect(d.pending).toHaveLength(1);
    expect(d.members).toHaveLength(0);
    expect(d.class.pendingCount).toBe(1);
    const sid = d.pending[0].userId;
    const login = () => h.req("POST", "/auth/login", { body: { username: "0933000001", password: "matkhau123" } });
    expect((await j(await login())).error).toBe("pending_approval");
    expect((await h.req("POST", `/classes/${c.id}/members/${sid}/approve`, { cookie: t.cookie })).status).toBe(204);
    expect((await login()).status).toBe(200);

    await reg("Dũng", "0933000002");
    const d2 = await j(await h.req("GET", `/classes/${c.id}`, { cookie: t.cookie }));
    const did = d2.pending[0].userId;
    expect((await h.req("POST", `/classes/${c.id}/members/${did}/reject`, { cookie: t.cookie })).status).toBe(204);
    const res = await h.req("POST", "/auth/login", { body: { username: "0933000002", password: "matkhau123" } });
    expect(res.status).toBe(200);
    const cookie = /ttc_session=([^;]+)/.exec(res.headers.get("set-cookie")!)![1]!;
    const mine = await j(await h.req("GET", "/me/classes", { cookie: `ttc_session=${cookie}` }));
    expect(mine.filter((m: any) => m.status === "active")).toHaveLength(0);
  });

  it("validates registration input", async () => {
    const t = await h.login();
    await mk(t.cookie, "REG-2");
    const base = { classCode: "REG-2", name: "E", phone: "0933000010", password: "matkhau123" };
    const post = (b: object) => h.req("POST", "/auth/register", { body: { ...base, ...b } });
    expect((await post({ phone: "12" })).status).toBe(400);
    const weak = await post({ password: "short" });
    expect(weak.status).toBe(400);
    expect((await j(weak)).error).toBe("weak_password");
    expect((await post({ classCode: "NOPE-1" })).status).toBe(404);
    const long = await post({ password: "x".repeat(129) });
    expect(long.status).toBe(400);
    expect((await j(long)).error).toBe("weak_password");
    expect((await post({ school: "s".repeat(101) })).status).toBe(400);
    expect((await post({ grade: "g".repeat(21) })).status).toBe(400);
    expect((await post({ password: "x".repeat(128) })).status).toBe(201);
    const dup = await post({ name: "F", password: "matkhau123" });
    expect(dup.status).toBe(409);
    expect((await j(dup)).error).toBe("phone_exists");
  });

  it("approve-all approves every pending member", async () => {
    const t = await h.login();
    const c = await j(await mk(t.cookie, "REG-3"));
    for (const p of ["0944000001", "0944000002", "0944000003"]) {
      await h.req("POST", "/auth/register", { body: { classCode: "REG-3", name: p, phone: p, password: "matkhau123" }, headers: { "cf-connecting-ip": "10.0.0.3" } });
    }
    const r = await h.req("POST", `/classes/${c.id}/approve-all`, { cookie: t.cookie });
    expect(await j(r)).toEqual({ approved: 3 });
    const d = await j(await h.req("GET", `/classes/${c.id}`, { cookie: t.cookie }));
    expect(d.members).toHaveLength(3);
    expect(d.pending).toHaveLength(0);
  });
});

describe("reset password", () => {
  it("revokes sessions, clears request, new temp password works; ownership enforced", async () => {
    const t = await h.login();
    const other = await h.login();
    const s = await seedStudent(h.db, { phone: "0955000001" });
    await seedClass(h.db, t.id, { code: "RST-1", members: [{ userId: s.id, status: "active" }] });
    const old = await h.loginWith(s.username, s.password);
    await h.db.update(users).set({ resetRequestedAt: new Date() }).where(eq(users.id, s.id));
    expect((await h.req("POST", `/students/${s.id}/reset-password`, { cookie: other.cookie })).status).toBe(404);
    const r = await h.req("POST", `/students/${s.id}/reset-password`, { cookie: t.cookie });
    expect(r.status).toBe(200);
    const { tempPassword } = await j(r);
    expect((await h.req("GET", "/auth/me", { cookie: old })).status).toBe(401);
    const row = (await h.db.select().from(users).where(eq(users.id, s.id)))[0]!;
    expect(row.resetRequestedAt).toBeNull();
    expect(row.mustChangePassword).toBe(true);
    expect((await h.db.select().from(sessions).where(eq(sessions.userId, s.id)))).toHaveLength(0);
    const cookie = await h.loginWith(s.username, tempPassword);
    expect((await j(await h.req("GET", "/auth/me", { cookie }))).user.mustChangePassword).toBe(true);
  });

  it("is refused for students only pending/rejected in the teacher's class", async () => {
    const a = await h.login();
    const b = await h.login();
    const s = await seedStudent(h.db);
    const r = await seedStudent(h.db);
    await seedClass(h.db, a.id, { code: "RST-A", members: [{ userId: s.id, status: "active" }, { userId: r.id, status: "active" }] });
    const clsB = await seedClass(h.db, b.id, { code: "RST-B", members: [{ userId: s.id, status: "pending" }, { userId: r.id, status: "rejected" }] });
    const old = await h.loginWith(s.username, s.password);
    expect((await h.req("POST", `/students/${s.id}/reset-password`, { cookie: b.cookie })).status).toBe(404);
    expect((await h.req("POST", `/students/${r.id}/reset-password`, { cookie: b.cookie })).status).toBe(404);
    expect((await h.req("GET", "/auth/me", { cookie: old })).status).toBe(200);
    await h.db.update(classMembers).set({ status: "active" }).where(and(eq(classMembers.classId, clsB.id), eq(classMembers.userId, s.id)));
    expect((await h.req("POST", `/students/${s.id}/reset-password`, { cookie: b.cookie })).status).toBe(200);
  });

  it("searches active students of own classes", async () => {
    const t = await h.login();
    const other = await h.login();
    const s = await seedStudent(h.db, { name: "Nguyễn Tìm Thấy", phone: "0955000002" });
    const p = await seedStudent(h.db, { name: "Nguyễn Tìm Chờ" });
    await seedClass(h.db, t.id, { code: "SRCH-1", name: "Lớp tìm", members: [{ userId: s.id, status: "active" }, { userId: p.id, status: "pending" }] });
    const res = await j(await h.req("GET", "/students?q=t%C3%ACm", { cookie: t.cookie }));
    expect(res).toEqual([{ userId: s.id, name: "Nguyễn Tìm Thấy", username: s.username, classNames: ["Lớp tìm"] }]);
    expect(await j(await h.req("GET", "/students?q=0955000002", { cookie: t.cookie }))).toHaveLength(1);
    expect(await j(await h.req("GET", "/students?q=t%C3%ACm", { cookie: other.cookie }))).toEqual([]);
  });
});

describe("public + me", () => {
  it("public class lookup and config", async () => {
    const t = await h.login();
    await mk(t.cookie, "PUB-1");
    const ok = await h.req("GET", "/public/classes/pub-1");
    expect(ok.status).toBe(200);
    expect(await j(ok)).toEqual({ name: "Lớp PUB-1", teacherName: `Người dùng ${t.username}` });
    const arc = await j(await mk(t.cookie, "PUB-2"));
    await h.req("PATCH", `/classes/${arc.id}`, { cookie: t.cookie, body: { archived: true } });
    const a = await h.req("GET", "/public/classes/PUB-2");
    expect(a.status).toBe(404);
    expect((await j(a)).error).toBe("class_not_found");
    const off = await j(await mk(t.cookie, "PUB-3", { selfRegister: false }));
    expect(off.selfRegister).toBe(false);
    const o = await h.req("GET", "/public/classes/PUB-3");
    expect(o.status).toBe(403);
    expect((await j(o)).error).toBe("registration_closed");
    expect(await j(await h.req("GET", "/public/config"))).toEqual({ zaloUrl: "https://zalo.me/g/abc", turnstileSiteKey: null });
  });

  it("join: pending, already_member, rejected re-requests", async () => {
    const t = await h.login();
    const c = await j(await mk(t.cookie, "JOIN-1"));
    const s = await seedStudent(h.db);
    const cookie = await h.loginWith(s.username, s.password);
    const join = () => h.req("POST", "/me/classes/join", { cookie, body: { code: " join-1" } });
    expect((await join()).status).toBe(201);
    const again = await join();
    expect(again.status).toBe(409);
    expect((await j(again)).error).toBe("already_member");
    const mine = await j(await h.req("GET", "/me/classes", { cookie }));
    expect(mine).toEqual([{ id: c.id, name: "Lớp JOIN-1", teacherName: `Người dùng ${t.username}`, studentCount: 0, status: "pending" }]);
    await h.req("POST", `/classes/${c.id}/members/${s.id}/reject`, { cookie: t.cookie });
    expect((await join()).status).toBe(201);
    expect((await j(await h.req("GET", "/me/classes", { cookie })))[0].status).toBe("pending");
    expect((await h.req("GET", "/me/classes", { cookie: t.cookie })).status).toBe(403);
  });
});

describe("teacher isolation on mutations", () => {
  it("teacher B gets 404 on approve, reject, approve-all and create student", async () => {
    const t = await h.login();
    const other = await h.login();
    const s = await seedStudent(h.db);
    const c = await seedClass(h.db, t.id, { code: "ISO-1", members: [{ userId: s.id, status: "pending" }] });
    const ck = other.cookie;
    expect((await h.req("POST", `/classes/${c.id}/members/${s.id}/approve`, { cookie: ck })).status).toBe(404);
    expect((await h.req("POST", `/classes/${c.id}/members/${s.id}/reject`, { cookie: ck })).status).toBe(404);
    expect((await h.req("POST", `/classes/${c.id}/approve-all`, { cookie: ck })).status).toBe(404);
    expect((await h.req("POST", `/classes/${c.id}/students`, { cookie: ck, body: { name: "X" } })).status).toBe(404);
    const d = await j(await h.req("GET", `/classes/${c.id}`, { cookie: t.cookie }));
    expect(d.pending).toHaveLength(1);
    expect(d.members).toHaveLength(0);
  });

  it("sets no-store on tempPassword responses", async () => {
    const t = await h.login();
    const c = await j(await mk(t.cookie, "NS-1"));
    const r = await h.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "N" } });
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { userId } = await j(r);
    const rr = await h.req("POST", `/students/${userId}/reset-password`, { cookie: t.cookie });
    expect(rr.headers.get("cache-control")).toBe("no-store");
    expect((await h.req("POST", `/classes/${c.id}/students`, { cookie: t.cookie, body: { name: "N", school: "s".repeat(101) } })).status).toBe(400);
  });
});

describe("createStudent retry", () => {
  it("retries with a fresh code after a unique violation on the username", async () => {
    const h3 = await createHarness();
    const t = await h3.login();
    const cls = await seedClass(h3.db, t.id, { code: "RT-1" });
    await seedStudent(h3.db, { code: "TTC-0001" });
    let calls = 0;
    const racing = async (db: Parameters<typeof nextStudentCode>[0]) => (calls++ === 0 ? "TTC-0001" : nextStudentCode(db));
    const s = await createStudent(
      h3.db,
      { name: "R", phone: null, school: null, grade: null, password: "matkhau123", mustChangePassword: false, classId: cls.id, status: "active" },
      new Date(),
      racing,
    );
    expect(calls).toBe(2);
    expect(s.username).toBe("TTC-0002");
  });
});
