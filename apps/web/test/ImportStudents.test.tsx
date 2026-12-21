import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClassDetail, ClassMember, RosterCheck, RosterRow } from "@ttc/core";
import { readXlsxRows } from "../src/lib/xlsx-read";
import { mockApi, renderRoute, teacher, type MockReq } from "./helpers";

const mem = (o: Partial<ClassMember> = {}): ClassMember => ({
  userId: "u-anh", name: "Nguyễn Minh Anh", username: "TTC-0001", phone: "0912345678", school: null, grade: null,
  status: "active", lastLoginAt: null, requestedAt: "2026-12-01T00:00:00Z", submittedCount: 0, avg10: null,
  resetRequested: false, ...o,
});

const detail = (members: ClassMember[] = [mem()]): ClassDetail => ({
  class: { id: "c1", name: "Luyện thi HSA K25", code: "HSA-K25", selfRegister: true, archivedAt: null, studentCount: members.length, pendingCount: 0, openAssignments: 0, avg10: null, grade: null },
  members,
  pending: [],
});

/** Kiểm tra giả: SĐT 0912345678 đã trong lớp, 0912999000 thuộc TTC-0042, thiếu tên/trùng SĐT là lỗi, còn lại hợp lệ. */
function fakeCheck(req: MockReq) {
  const rows = (req.body as { rows: RosterRow[] }).rows;
  const seen = new Map<string, number>();
  const out: RosterCheck[] = rows.map((r, index) => {
    const phone = r.phone ? r.phone.replace(/\s/g, "") : null;
    if (!r.name.trim()) return { index, status: "error", phone, error: "missing_name" };
    if (phone && seen.has(phone)) return { index, status: "error", phone, error: "duplicate_in_file", dupOf: seen.get(phone)! };
    if (phone) seen.set(phone, index);
    if (phone === "0912345678") return { index, status: "already_member", phone, username: "TTC-0001" };
    if (phone === "0912999000") return { index, status: "error", phone, error: "phone_exists", username: "TTC-0042" };
    return { index, status: "ok", phone };
  });
  return { json: out };
}

const CSV3 = "Họ tên;SĐT;Trường;Lớp\r\nTrần Văn Bình;0912000001;THPT X;12\r\n;0912000002;;\r\nLê Thu Cúc;;THPT Y;11\r\n";

function setup(create?: (req: MockReq) => unknown) {
  let seq = 2;
  const api = mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /classes/c1": { json: detail() },
    "GET /classes/c1/assignments": { json: [] },
    "POST /classes/c1/students/import-check": fakeCheck,
    "POST /classes/c1/students": async (req) => {
      const r = (await create?.(req)) as { status: number; json: unknown } | undefined;
      if (r) return r;
      seq++;
      return { status: 201, json: { userId: `u${seq}`, username: `TTC-${String(seq).padStart(4, "0")}`, tempPassword: `matkhau${seq}` } };
    },
  });
  return api;
}

/** jsdom chưa có `Blob.arrayBuffer`: đọc qua FileReader. */
const bytesOf = (b: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(b);
  });

// Cả bộ test web chạy song song thì trang tải chậm hơn mốc chờ 1 giây mặc định.
configure({ asyncUtilTimeout: 5000 });

let blobs: Blob[];
beforeEach(() => {
  blobs = [];
  Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:x"), revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

async function openDialog() {
  renderRoute("/teacher/classes/c1");
  fireEvent.click(await screen.findByRole("button", { name: "Nhập danh sách từ Excel" }));
  return screen.findByRole("dialog", { name: "Nhập danh sách từ Excel" });
}

const pick = (dialog: HTMLElement, content: BlobPart, name: string) =>
  fireEvent.change(within(dialog).getByLabelText("Chọn file danh sách"), { target: { files: [new File([content], name)] } });

describe("ImportStudentsDialog", () => {
  it("shows instructions and builds the template with toXlsx", async () => {
    setup();
    const d = await openDialog();
    expect(within(d).getByText("File .xlsx hoặc .csv, dòng đầu là tiêu đề: Họ tên, SĐT, Trường, Lớp. Tối đa 300 học sinh.")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Tải file mẫu" }));
    expect(blobs).toHaveLength(1);
    const rows = readXlsxRows(await bytesOf(blobs[0]!));
    expect(rows[0]).toEqual(["Họ tên", "SĐT", "Trường", "Lớp"]);
    expect(rows).toHaveLength(2);
  });

  it("previews a 3-row CSV, creates the 2 valid accounts and downloads the account file", async () => {
    const api = setup();
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    expect(await within(d).findByText("2 hợp lệ · 1 lỗi · 0 đã trong lớp")).toBeInTheDocument();
    const table = within(d).getByRole("table");
    for (const h of ["#", "Họ tên", "SĐT", "Trường", "Lớp", "Kiểm tra"]) expect(within(table).getByRole("columnheader", { name: h })).toBeInTheDocument();
    expect(within(table).getByText("Thiếu họ tên")).toBeInTheDocument();
    expect(within(table).getAllByText("Hợp lệ")).toHaveLength(2);
    expect(api.to("POST", "/classes/c1/students/import-check")[0]!.body).toEqual({
      rows: [
        { name: "Trần Văn Bình", phone: "0912000001", school: "THPT X", grade: "12" },
        { name: "", phone: "0912000002" },
        { name: "Lê Thu Cúc", school: "THPT Y", grade: "11" },
      ],
    });

    fireEvent.click(within(d).getByRole("button", { name: "Tạo 2 tài khoản" }));
    expect(await within(d).findByText("TTC-0003")).toBeInTheDocument();
    expect(within(d).getByText("TTC-0004")).toBeInTheDocument();
    expect(within(d).getByText("Đã tạo 2 tài khoản")).toBeInTheDocument();
    expect(within(d).getByText("Mật khẩu tạm chỉ hiện một lần. Hãy tải file trước khi đóng.")).toBeInTheDocument();
    const posts = api.to("POST", "/classes/c1/students");
    expect(posts).toHaveLength(2);
    expect(posts.map((p) => (p.body as { name: string }).name).sort()).toEqual(["Lê Thu Cúc", "Trần Văn Bình"]);

    // Mật khẩu tạm không nằm trong storage.
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toMatch(/matkhau/);

    fireEvent.click(within(d).getByRole("button", { name: "Tải danh sách tài khoản (Excel)" }));
    const file = readXlsxRows(await bytesOf(blobs.at(-1)!));
    expect(file[0]).toEqual(["Họ tên", "Mã HS", "SĐT", "Mật khẩu tạm"]);
    expect(file.slice(1).sort((a, b) => a[1]!.localeCompare(b[1]!)).map((r) => r[1])).toEqual(["TTC-0003", "TTC-0004"]);
    expect(file.find((r) => r[0] === "Trần Văn Bình")).toEqual(["Trần Văn Bình", expect.stringMatching(/^TTC-/), "0912000001", expect.stringMatching(/^matkhau/)]);

    fireEvent.click(within(d).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("marks a 409 row as 'SĐT đã có tài khoản' without offering a retry", async () => {
    setup((req) => ((req.body as { phone: string }).phone === "0912000001" ? { status: 409, json: { error: "phone_exists" } } : undefined));
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 2 tài khoản" }));
    expect(await within(d).findByText("SĐT đã có tài khoản")).toBeInTheDocument();
    expect(within(d).getByText("Đã tạo 1 tài khoản · 1 dòng chưa tạo được")).toBeInTheDocument();
    expect(within(d).queryByRole("button", { name: "Thử lại các dòng lỗi" })).toBeNull();
  });

  it("shows progress, keeps network failures for retry and does not recreate accounts that were made", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const api = setup(async () => {
      calls++;
      await gate;
      if (calls <= 2) throw new TypeError("Failed to fetch");
      return undefined;
    });
    const d = await openDialog();
    pick(d, "Họ tên,SĐT\r\nAn,0912000001\r\nBình,0912000002\r\nCường,\r\n", "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 3 tài khoản" }));
    expect(await within(d).findByText("Đang tạo 0/3…")).toBeInTheDocument();
    expect(within(d).getByRole("button", { name: "Đóng" })).toBeDisabled();
    release();
    expect(await within(d).findByRole("button", { name: "Thử lại các dòng lỗi" })).toBeInTheDocument();
    expect(within(d).getAllByText("Mất kết nối, chưa tạo được")).toHaveLength(2);
    expect(within(d).getByText("TTC-0003")).toBeInTheDocument();

    // "An" thực ra đã được tạo trên máy chủ (mất phản hồi): không tạo lại.
    api.set("GET /classes/c1", { json: detail([mem(), mem({ userId: "u-an", name: "An", username: "TTC-0010", phone: "0912000001" }), mem({ userId: "u3", name: "Cường", username: "TTC-0003", phone: null })]) });
    fireEvent.click(within(d).getByRole("button", { name: "Thử lại các dòng lỗi" }));
    expect(await within(d).findByText(/Đã tạo TTC-0010 nhưng chưa nhận được mật khẩu/)).toBeInTheDocument();
    expect(await within(d).findByText("TTC-0004")).toBeInTheDocument();
    const posts = api.to("POST", "/classes/c1/students").map((p) => (p.body as { name: string }).name);
    expect(posts.filter((n) => n === "An")).toHaveLength(1);
    expect(posts.filter((n) => n === "Bình")).toHaveLength(2);
    expect(within(d).queryByRole("button", { name: "Thử lại các dòng lỗi" })).toBeNull();
  });

  it("asks before closing when the account file was not downloaded", async () => {
    setup();
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 2 tài khoản" }));
    await within(d).findByText("TTC-0003");
    fireEvent.click(within(d).getByRole("button", { name: "Đóng" }));
    expect(within(d).getByText(/Bạn chưa tải file tài khoản/)).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Quay lại" }));
    expect(within(d).getByText("TTC-0003")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(within(d).getByRole("button", { name: "Vẫn đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("rejects .xls files and bad headers with Vietnamese messages", async () => {
    const api = setup();
    const d = await openDialog();
    pick(d, "x", "lop.xls");
    expect(await within(d).findByText("Hãy lưu file dưới dạng .xlsx hoặc .csv")).toBeInTheDocument();
    pick(d, "Tên trường,SĐT\r\nA,0912345678\r\n", "lop.csv");
    expect(await within(d).findByText("Không thấy cột Họ tên")).toBeInTheDocument();
    expect(api.to("POST", "/classes/c1/students/import-check")).toHaveLength(0);
  });

  it("shows already-member and server errors from the check", async () => {
    const api = setup();
    const d = await openDialog();
    pick(d, "Họ tên,SĐT\r\nAnh,0912345678\r\nMới,0912999999\r\n", "lop.csv");
    expect(await within(d).findByText("1 hợp lệ · 0 lỗi · 1 đã trong lớp")).toBeInTheDocument();
    expect(within(d).getByText("Đã trong lớp")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Chọn file khác" }));
    api.set("POST /classes/c1/students/import-check", { status: 400, json: { error: "too_many_rows" } });
    pick(screen.getByRole("dialog"), "Họ tên\r\nA\r\n", "lop.csv");
    expect(await screen.findByText("Tối đa 300 học sinh mỗi lần")).toBeInTheDocument();
  });

  it("shows duplicate, existing-phone and cut-cell messages in the preview", async () => {
    setup();
    const d = await openDialog();
    pick(d, `Họ tên,SĐT,Trường\r\nAn,0912000001,THPT\r\nBình,0912 000 001,\r\nCúc,0912999000,\r\nDung,,${"T".repeat(120)}\r\n`, "lop.csv");
    expect(await within(d).findByText("Trùng SĐT với dòng 1")).toBeInTheDocument();
    expect(within(d).getByText("SĐT đã có tài khoản (TTC-0042)")).toBeInTheDocument();
    expect(within(d).getByText("2 hợp lệ · 2 lỗi · 0 đã trong lớp")).toBeInTheDocument();
    expect(within(d).getAllByText("(đã cắt bớt)")).toHaveLength(1);
  });

  it("warns again on close when more accounts were created after the last download", async () => {
    let calls = 0;
    setup(() => (++calls === 2 ? Promise.reject(new TypeError("Failed to fetch")) : undefined));
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 2 tài khoản" }));
    await within(d).findByRole("button", { name: "Thử lại các dòng lỗi" });
    fireEvent.click(within(d).getByRole("button", { name: "Tải danh sách tài khoản (Excel)" }));
    fireEvent.click(within(d).getByRole("button", { name: "Thử lại các dòng lỗi" }));
    expect(await within(d).findByText("TTC-0004")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Đóng" }));
    expect(within(d).getByText(/Bạn chưa tải file tài khoản/)).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Quay lại" }));
    fireEvent.click(within(d).getByRole("button", { name: "Tải danh sách tài khoản (Excel)" }));
    const file = readXlsxRows(await bytesOf(blobs.at(-1)!));
    expect(file).toHaveLength(3);
    fireEvent.click(within(d).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("treats a 409 during retry as 'created but password not received' when the phone is now in the class", async () => {
    let calls = 0;
    const api = setup((req) => {
      calls++;
      if (calls === 1) return Promise.reject(new TypeError("Failed to fetch"));
      if ((req.body as { phone: string }).phone === "0912000001" && calls > 2) return { status: 409, json: { error: "phone_exists" } };
      return undefined;
    });
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 2 tài khoản" }));
    await within(d).findByRole("button", { name: "Thử lại các dòng lỗi" });
    // Lượt đầu "Trần Văn Bình" mất phản hồi; danh sách lớp lúc thử lại chưa có em, nhưng tạo lại thì 409.
    let gets = 0;
    api.set("GET /classes/c1", () => {
      gets++;
      return { json: gets === 1 ? detail() : detail([mem(), mem({ userId: "u-binh", name: "Trần Văn Bình", username: "TTC-0020", phone: "0912000001" })]) };
    });
    fireEvent.click(within(d).getByRole("button", { name: "Thử lại các dòng lỗi" }));
    expect(await within(d).findByText(/Đã tạo TTC-0020 nhưng chưa nhận được mật khẩu/)).toBeInTheDocument();
    expect(within(d).queryByText("SĐT đã có tài khoản")).toBeNull();
  });

  it("asks the browser to confirm leaving while accounts are not downloaded", async () => {
    setup();
    const d = await openDialog();
    pick(d, CSV3, "lop.csv");
    fireEvent.click(await within(d).findByRole("button", { name: "Tạo 2 tài khoản" }));
    await within(d).findByText("TTC-0004");
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.click(within(d).getByRole("button", { name: "Tải danh sách tài khoản (Excel)" }));
    const ev2 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
  });
});
