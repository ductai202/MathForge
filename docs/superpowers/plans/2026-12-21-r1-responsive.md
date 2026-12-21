# R1 Đợt 1: Responsive và giáo viên dùng điện thoại — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web dùng tốt ở 375px, 768px, 1280px+. Học sinh từ `lg` (1024px) có header ngang và nội dung rộng tối đa 1200px; màn làm bài/ôn tập có cột bảng số câu bên phải. Giáo viên dưới `md` (768px) có thanh trên cùng + menu ngăn kéo; Tổng quan trên điện thoại đưa "Quản lý đề / Giao đề / Xem kết quả" lên đầu, thống kê thu gọn được. Mọi bảng chỉ cuộn ngang bên trong bảng; trang không cuộn ngang ở 375px.

**Architecture:** Chỉ sửa `apps/web`; không đổi API, DB, `packages/core`.
- **Chuyển bố cục làm hai cách, chọn theo việc có trùng phần tử hay không:**
  - Học sinh (header ngang ↔ thanh tab; bảng số câu ↔ sheet) dùng hook `useIsDesktop()` (`matchMedia("(min-width: 64rem)")`, đúng mốc `lg` của Tailwind) và chỉ render **một** bố cục. Lý do: hai bố cục cùng có `nav "Điều hướng chính"` và các nút "Câu N"; render cả hai rồi ẩn bằng CSS làm trùng phần tử trong test (jsdom không áp media query) và trùng focus/landmark khi CSS chưa tải.
  - Giáo viên (sidebar ↔ thanh trên) và Tổng quan dùng class Tailwind (`hidden md:flex`, `md:hidden`); ngăn kéo chỉ render khi mở, nên không trùng `nav "Menu giáo viên"` lúc đóng.
- jsdom không có `window.matchMedia` ⇒ `useIsDesktop()` trả `false` ⇒ mọi test hiện có chạy bố cục điện thoại như cũ. Test bố cục máy tính gọi `stubViewport(1280)` (helper mới trong `test/helpers.tsx`).
- Khung có chỗ cho thanh danh mục của đợt 2: `DesktopShell` nhận prop `aside` (đợt 1 không truyền).
- Khách (`/k/:code/test`) vẫn khung điện thoại giữa màn hình: `TestSession` có prop `layout="phone"`.
- Bảng: component `TableScroll` duy nhất bọc mọi `<table>`; một test đọc mã nguồn bắt buộc điều đó.

**Tech Stack:** React 19, React Router 7, TanStack Query 5, Tailwind 4 (mốc mặc định `md` = 48rem, `lg` = 64rem), Vitest + Testing Library + jsdom. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-21-chinh-giao-dien-design.md` §"Đợt 1".

**Design:** `HsThuVienMayTinh`, `HsDeDuocGiaoMayTinh`, `HsChiTietDeMayTinh`, `HsLichSuMayTinh` (header máy tính), `HsLamBaiMayTinh` (cột bảng số câu), `GvTongQuanDienThoai` (thanh trên, ngăn kéo, tổng quan điện thoại), `GvBangDiemDienThoai` (bảng cuộn trong khung). Màn đăng nhập/đăng ký/khách giữ thiết kế hiện tại (`Main`, `DangKy`, `KhachVao`…).

**Branch / PR:** một PR cho đợt 1, nhánh do người điều phối tạo; mỗi task một commit như ghi ở bước cuối.

## Global Constraints

Chép từ spec (§Quyết định đã chốt, §Ràng buộc chung):
- 4 đợt, mỗi đợt một PR.
- Thiết kế chuẩn: `docs/design/*.dc.html`. Frontend bám thiết kế. Tên bài, lớp, điểm trên màn là dữ liệu mẫu.
- Chữ trên giao diện tiếng Việt; code, commit tiếng Anh.
- Chi phí: ở trong gói miễn phí Cloudflare (10 ms CPU mỗi request) và Neon.
- Không commit nội dung đề thật; fixture tự bịa. Không mở `.local/pgdata` từ hai tiến trình (dùng `TTC_LOCAL_DIR` và `PORT` riêng).
- Migration phải chạy được trên DB đang có dữ liệu (đợt 1 không có migration).

Thêm cho plan này:
- Không đổi hành vi lưu/nộp bài (`TestSession`, `PracticeSession`): chỉ đổi bố cục. Mọi test hiện có trong `apps/web/test` phải xanh mà không sửa (trừ chỗ plan ghi rõ).
- Thanh danh mục, ô tìm kiếm, mục "Thư viện" của header và "Thư viện theo khối" trong menu giáo viên thuộc đợt 2: **không** làm ở đây.
- Lệnh: `pnpm --filter @ttc/web exec vitest run <file>`; cả bộ `pnpm --filter @ttc/web test`; kiểu `pnpm --filter @ttc/web typecheck`. Ổ đĩa thiếu chỗ khi chạy thì xoá `apps/web/dist`, `node_modules/.vite` rồi chạy lại.

## Review Focus

- Test hiện có không bị sửa để "cho qua"; bố cục điện thoại mặc định giữ nguyên DOM.
- Không có hai `nav` cùng tên hoặc hai bộ nút "Câu N" cùng lúc trong cùng một bố cục.
- `TestSession` ở bố cục máy tính vẫn qua đúng một đường nộp (`submit(false)`), giữ cảnh báo câu chưa làm trước khi nộp.
- Ngăn kéo giáo viên: focus vào trong khi mở, Escape/backdrop/đổi trang đều đóng, focus trả về nút "Mở menu".
- Những gì jsdom không kiểm được (cuộn ngang trang, ẩn/hiện theo `md:`/`lg:`, thứ tự `order-*`) được kiểm ở Task 6 trên trình duyệt thật.

---

### Task 1: Media-query hook and viewport test helper

**Files:**
- Create: `apps/web/src/lib/useMediaQuery.ts`
- Modify: `apps/web/test/helpers.tsx`
- Test: `apps/web/test/useMediaQuery.test.tsx`

**Interfaces:**
- Produces:
  - `export const LG_QUERY = "(min-width: 64rem)";`
  - `export function useMediaQuery(query: string): boolean;` — `useSyncExternalStore`; subscribe bằng `mql.addEventListener("change", …)`; trả `false` khi `typeof window.matchMedia !== "function"`.
  - `export function useIsDesktop(): boolean;` — `useMediaQuery(LG_QUERY)`.
  - (test) `export function stubViewport(width: number): { resize(width: number): void };` — `vi.stubGlobal("matchMedia", …)` (setup.ts đã `unstubAllGlobals` sau mỗi test). Hiểu `(min-width: Nrem|Npx)` và `(max-width: Nrem|Npx)` (1rem = 16px). `resize` đổi bề rộng, gọi listener `change` của những query đổi kết quả, bọc trong `act`.

- [ ] **Step 1: Write the failing test** — `apps/web/test/useMediaQuery.test.tsx`

```tsx
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useIsDesktop, useMediaQuery } from "../src/lib/useMediaQuery";
import { stubViewport } from "./helpers";

function Probe() {
  return <span>{useIsDesktop() ? "desktop" : "phone"}</span>;
}
function MdProbe() {
  return <span>{useMediaQuery("(min-width: 48rem)") ? "md" : "small"}</span>;
}

describe("useMediaQuery", () => {
  it("is false when matchMedia is missing (plain jsdom)", () => {
    render(<Probe />);
    expect(screen.getByText("phone")).toBeInTheDocument();
  });

  it("uses the Tailwind lg breakpoint (1024px)", () => {
    stubViewport(1023);
    const { unmount } = render(<Probe />);
    expect(screen.getByText("phone")).toBeInTheDocument();
    unmount();
    stubViewport(1024);
    render(<Probe />);
    expect(screen.getByText("desktop")).toBeInTheDocument();
  });

  it("re-renders when the viewport crosses the breakpoint", () => {
    const vp = stubViewport(1280);
    render(<><Probe /><MdProbe /></>);
    expect(screen.getByText("desktop")).toBeInTheDocument();
    act(() => vp.resize(800));
    expect(screen.getByText("phone")).toBeInTheDocument();
    expect(screen.getByText("md")).toBeInTheDocument();
    act(() => vp.resize(375));
    expect(screen.getByText("small")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it** — `pnpm --filter @ttc/web exec vitest run test/useMediaQuery.test.tsx` → FAIL (module not found).
- [ ] **Step 3: Implement** `useMediaQuery.ts` and `stubViewport` per the interfaces. `resize` itself calls `act` only if the test does not; simplest: `resize` mutates width and dispatches, test wraps in `act` (as above).
- [ ] **Step 4: Run tests** — the file above passes; `pnpm --filter @ttc/web test` all green; `pnpm --filter @ttc/web typecheck`.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/useMediaQuery.ts apps/web/test/helpers.tsx apps/web/test/useMediaQuery.test.tsx && git commit -m "feat(web): add useMediaQuery hook and viewport stub for tests"`

---

### Task 2: Student desktop shell (header + wide content)

**Files:**
- Create: `apps/web/src/components/student/DesktopHeader.tsx`, `apps/web/src/components/student/DesktopShell.tsx`
- Modify: `apps/web/src/pages/student/Layout.tsx`, `apps/web/src/lib/format.ts` (move `initials`), `apps/web/src/pages/student/Home.tsx`, `AssignmentDetail.tsx`, `History.tsx`, `Documents.tsx`, `Account.tsx`, `Result.tsx`
- Test: `apps/web/test/StudentLayout.test.tsx` (add cases), `apps/web/test/auth-pages.test.tsx` (add one case)

**Interfaces:**
- Consumes: `useIsDesktop()` (Task 1), `stubViewport` (Task 1).
- Produces:
  - `lib/format.ts`: `export function initials(name: string): string;` (moved verbatim from `Home.tsx`; `Home.tsx` keeps `export { initials } from "../../lib/format";` so `Account.tsx` and existing tests keep working).
  - `export function DesktopHeader({ userName }: { userName: string }): JSX.Element;` — theo `HsDeDuocGiaoMayTinh`: `<header>` trắng, viền dưới; `Link "/"` gồm logo `/logo-ttc.png` + "Toán Thực Chiến"; `<nav aria-label="Điều hướng chính">` với `NavLink` theo thứ tự **"Đề được giao" (`/`, `end`), "Kết quả" (`/history`), "Tài liệu" (`/docs`)**, link đang chọn có `font-bold text-navy`, còn lại `text-muted`; cuối nav là `Link to="/me" aria-label="Tài khoản"` tròn 44px chứa `initials(userName)`. Không có ô tìm kiếm, không có "Thư viện" (đợt 2).
  - `export function DesktopShell({ header, aside, children }: { header?: ReactNode; aside?: ReactNode; children: ReactNode }): JSX.Element;` — gốc `data-layout="desktop"` `min-h-dvh flex flex-col bg-bg`; dưới header là `<div data-testid="desktop-content" className="flex-1 w-full max-w-[1200px] mx-auto flex gap-6 px-6 py-6 box-border">`; `aside` (nếu có) bọc `<aside aria-label="Danh mục" className="flex-[1_1_260px] max-w-[300px]">`; `children` trong `<main className="flex-[999_1_560px] min-w-0 flex flex-col">`.
  - `Layout.tsx`: `const SESSION = /^\/(attempts|practice)\/[^/]+\/?$/;` (làm bài/ôn tập, **không** gồm `/attempts/:id/result`). Khi `useIsDesktop()`:
    - `SESSION` khớp → `<div data-layout="desktop" className="min-h-dvh flex flex-col bg-bg"><Outlet /></div>` (không header; màn tự có header navy như `HsLamBaiMayTinh`).
    - còn lại → `<DesktopShell header={<DesktopHeader userName={user.displayName} />}><Outlet /></DesktopShell>` (kể cả `/assignments/:id` và kết quả, đúng `HsChiTietDeMayTinh`).
    - Không desktop → giữ nguyên `MobileFrame` + `TabBar` như hiện tại (cùng regex `FULL_SCREEN` cũ cho việc ẩn tab).
  - Trang học sinh: bọc nội dung trả về trong `<div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[…]">` với bề rộng theo design: Home `900px`, AssignmentDetail `760px`, History `1100px`, Documents `900px`, Account `760px`, Result `900px`. Home: khi `useIsDesktop()` thì **không render** header điện thoại (logo + lời chào + avatar) vì header máy tính đã có; tiêu đề "Đề được giao" đổi thành `text-[17px] lg:text-2xl`.

- [ ] **Step 1: Write the failing tests** — thêm vào `apps/web/test/StudentLayout.test.tsx` (import thêm `stubViewport`):

```tsx
describe("StudentLayout on desktop (>= lg)", () => {
  it("shows the horizontal header instead of the tab bar", async () => {
    stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [] } });
    const { container } = renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Đề được giao", "Kết quả", "Tài liệu", "NA"]);
    expect(within(nav).getByRole("link", { name: "Đề được giao" })).toHaveClass("font-bold");
    expect(within(nav).getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/me");
    expect(screen.getAllByRole("navigation", { name: "Điều hướng chính" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Tài khoản" })).toHaveLength(1); // Home hides its phone header
    expect(container.querySelector('[data-testid="desktop-content"]')).toHaveClass("max-w-[1200px]");
    expect(await screen.findByText("Chưa có đề nào được giao.")).toBeInTheDocument();
  });

  it("keeps the header on assignment detail but drops it while taking a test", async () => {
    stubViewport(1280);
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a1": { status: 404, json: { error: "not_found" } },
      "GET /attempts/x1": { status: 404, json: { error: "not_found" } },
    });
    renderRoute("/assignments/a1");
    await screen.findByRole("alert");
    expect(screen.getByRole("navigation", { name: "Điều hướng chính" })).toBeInTheDocument();
  });

  it("has no app header on the test-taking screen", async () => {
    stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/x1": { status: 404, json: { error: "not_found" } } });
    renderRoute("/attempts/x1");
    await screen.findByRole("alert");
    expect(screen.queryByRole("navigation", { name: "Điều hướng chính" })).toBeNull();
  });

  it("stays the phone frame with tab bar below lg", async () => {
    stubViewport(1023);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [] } });
    const { container } = renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(within(nav).getByRole("link", { name: "Trang chủ" })).toBeInTheDocument();
    expect(container.querySelector('[data-layout="desktop"]')).toBeNull();
  });
});
```

Thêm vào `apps/web/test/auth-pages.test.tsx` (giữ khung giữa màn hình ở mọi bề rộng):

```tsx
it("keeps the centred phone frame on desktop for login", async () => {
  stubViewport(1280);
  mockApi({ "GET /auth/me": { status: 401, json: { error: "unauthorized" } } });
  const { container } = renderRoute("/login");
  expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  expect(container.querySelector(".sm\\:max-w-\\[390px\\]")).not.toBeNull();
  expect(container.querySelector('[data-layout="desktop"]')).toBeNull();
});
```

(Nếu `auth-pages.test.tsx` dùng mock khác cho `/login`, sao chép cách mock của test đăng nhập đầu tiên trong file.)

- [ ] **Step 2: Run** — `pnpm --filter @ttc/web exec vitest run test/StudentLayout.test.tsx test/auth-pages.test.tsx` → các case mới FAIL (desktop chưa có header "Đề được giao").
- [ ] **Step 3: Implement** theo Interfaces. Không đổi `MobileFrame`, `TabBar`, trang đăng nhập/đăng ký/khách.
- [ ] **Step 4: Run tests** — hai file trên xanh; `pnpm --filter @ttc/web test` (đặc biệt `student-home`, `History`, `StudentDocuments`, `Result`, `too-many-attempts` không đổi); typecheck.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): student desktop header and wide content from lg"` (add các file đã liệt kê).

---

### Task 3: Question grid column on test and practice screens (>= lg)

**Files:**
- Create: `apps/web/src/components/student/QuestionGridPanel.tsx`, `apps/web/src/components/student/SubmitConfirm.tsx`
- Modify: `apps/web/src/components/student/QuestionNavSheet.tsx` (export helpers), `apps/web/src/pages/student/TakeTest.tsx`, `apps/web/src/pages/student/Practice.tsx`, `apps/web/src/pages/guest/GuestTest.tsx`
- Test: `apps/web/test/TakeTest.test.tsx`, `apps/web/test/Practice.test.tsx`, `apps/web/test/GuestTest.test.tsx` (add cases)

**Interfaces:**
- Consumes: `useIsDesktop()`; `NavCell` from `QuestionNavSheet.tsx`; `useDialogFocus` from `lib/useDialogFocus.ts`; `Timer` (`role="timer"`).
- Produces:
  - `QuestionNavSheet.tsx` (tách từ code hiện có, sheet dùng lại nên DOM sheet không đổi):
    - `export function cellLabel(c: NavCell): string;` — đúng chuỗi aria-label hiện tại (`"Câu 1, đã đánh dấu, chưa làm"`…).
    - `export function SubmitWarning({ blank }: { blank: number[] }): JSX.Element;` — khối vàng "Bạn còn **n câu chưa làm** (câu …)…" / "Bạn đã làm hết các câu…".
  - `QuestionGridPanel.tsx`:
    - `export type GridTone = "done" | "flagged" | "blank" | "correct" | "wrong";`
    - `export type GridCell = { position: number; tone: GridTone; label: string };`
    - `export function testCells(cells: NavCell[]): GridCell[];` — tone: `flagged` nếu đánh dấu, else `done` nếu đã làm, else `blank`; `label = cellLabel(c)`.
    - `export function QuestionGridPanel(p: { cells: GridCell[]; current: number; onPick(position: number): void; top?: ReactNode; legend: string; footer?: ReactNode }): JSX.Element;` — `<aside aria-label="Bảng số câu" className="flex-[1_1_280px] max-w-[320px] sticky top-6 self-start">`, thẻ trắng; lưới `grid-cols-5 gap-2`, nút cao 40px `aria-label={cell.label}`, `aria-current="true"` cho câu hiện tại (viền `border-2 border-blue font-extrabold`); màu: done `bg-navy text-white`, flagged `bg-warn-chip border border-warn-border text-warn-ink`, blank `bg-white border border-border`, correct `bg-ok text-white`, wrong `bg-bad text-white`.
  - `SubmitConfirm.tsx`: `export function SubmitConfirm(p: { blank: number[]; submitting: boolean; error: string | null; onClose(): void; onSubmit(): void }): JSX.Element;` — overlay cố định, `<section role="dialog" aria-modal="true" aria-label="Nộp bài">`, `useDialogFocus` (focus đầu vào "Làm tiếp"), nội dung `SubmitWarning`, lỗi `role="alert"`, nút "Làm tiếp" và "Nộp bài"/"Đang nộp…".
  - `TestSession({ view, endpoints, layout = "auto" }: { view: AttemptView; endpoints: AttemptEndpoints; layout?: "auto" | "phone" })`; `wide = layout === "auto" && useIsDesktop()`. Khi `wide` (theo `HsLamBaiMayTinh`):
    - header navy giữ tiêu đề + nhãn lưu; **không** có `Timer`, nút "Câu x/y" và thanh tiến độ ở header.
    - thân `max-w-[1200px] mx-auto w-full flex flex-wrap gap-6 px-7 py-6 items-start`: `<main>` (đoạn dẫn, câu hỏi, rồi hàng nút "‹ Câu trước"/"Câu n ›" trong `nav aria-label="Chuyển câu"` **không** có nút "Danh sách câu hỏi"; ở câu cuối nút phải là "Nộp bài ›" mở `SubmitConfirm`) + `QuestionGridPanel` với `top` = "Thời gian còn lại" + `<Timer ms={left} />` (chỉ khi có hạn giờ), `legend` = "Xanh đậm: đã làm · Vàng: đánh dấu · Viền xanh: câu hiện tại", `footer` = nút "Nộp bài" mở `SubmitConfirm`.
    - `SubmitConfirm.onSubmit` gọi đúng `submit(false)` hiện có; hết giờ vẫn tự nộp như cũ. `QuestionNavSheet` không render khi `wide`.
    - Không `wide`: DOM y như hiện tại.
  - `GuestTest.tsx`: `<TestSession … layout="phone" />`.
  - `PracticeSession`: `wide = useIsDesktop()`. Khi `wide`: thân hai cột như trên; `QuestionGridPanel` với cells từ `items` + `checked`: đã kiểm tra đúng → `correct`, sai → `wrong`, chưa kiểm tra mà đã chọn → `done`, còn lại `blank`; `label` = `Câu ${position}` + (`", đúng"` | `", sai"` | `""`); `top` = `"${done}/${total} câu đã kiểm tra"`; `legend` = "Xanh lá: đúng · Đỏ: sai · Viền xanh: câu hiện tại"; bấm ô thì `setIndex` tới câu đó (xoá `error`). Thanh nút dưới (đánh dấu + nút chính) giữ nguyên, đặt cuối `<main>`. Dưới `lg` giữ nguyên (ôn tập hiện không có sheet; không thêm).

- [ ] **Step 1: Write the failing tests**

`apps/web/test/TakeTest.test.tsx` (import thêm `stubViewport` từ `./helpers`):

```tsx
describe("TakeTest on desktop", () => {
  beforeEach(() => localStorage.clear());

  it("shows the question grid beside the question and submits after confirming", async () => {
    stubViewport(1280);
    const api = setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    expect(screen.queryByRole("button", { name: "Danh sách câu hỏi" })).toBeNull();
    expect(screen.getAllByRole("timer")).toHaveLength(1);
    expect(within(panel).getByRole("timer")).toBeInTheDocument();
    const cells = within(panel).getAllByRole("button", { name: /^Câu \d+/ });
    expect(cells.map((c) => c.textContent)).toEqual(["1", "2", "3", "4"]);
    expect(within(panel).getByRole("button", { name: "Câu 1" })).toHaveAttribute("aria-current", "true");
    expect(within(panel).getByRole("button", { name: "Câu 4" })).toHaveClass("bg-navy"); // number 3 answered
    fireEvent.click(within(panel).getByRole("button", { name: "Câu 3" }));
    expect(screen.getByText("Câu hỏi ba")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Câu 3" })).toHaveAttribute("aria-current", "true");

    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    const dlg = screen.getByRole("dialog", { name: "Nộp bài" });
    expect(dlg).toHaveTextContent("3 câu chưa làm");
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Nộp bài" }));
    expect(await screen.findByText("TRANG KẾT QUẢ")).toBeInTheDocument();
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1);
  });

  it("closes the confirm dialog with Làm tiếp without submitting", async () => {
    stubViewport(1280);
    const api = setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Nộp bài" })).getByRole("button", { name: "Làm tiếp" }));
    expect(screen.queryByRole("dialog", { name: "Nộp bài" })).toBeNull();
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(0);
  });
});
```

`apps/web/test/Practice.test.tsx`:

```tsx
it("on desktop shows the grid with checked results and jumps to a question", async () => {
  stubViewport(1280);
  setup(view({ checked: [{ number: 7, correct: false, points: 0, answer: "-3", solution: [], videoUrl: null }] }));
  renderPractice();
  const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
  expect(within(panel).getByRole("button", { name: "Câu 1, sai" })).toHaveClass("bg-bad");
  expect(within(panel).getByText("1/2 câu đã kiểm tra")).toBeInTheDocument();
  fireEvent.click(within(panel).getByRole("button", { name: "Câu 2" }));
  expect(screen.getByText("Câu hỏi hai")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Kiểm tra" })).toBeDisabled();
});
```

`apps/web/test/GuestTest.test.tsx`:

```tsx
it("keeps the phone layout for guests even on a wide screen", async () => {
  stubViewport(1280);
  setup(view());
  renderGuestTest();
  expect(await screen.findByText("Câu khách một")).toBeInTheDocument();
  expect(screen.queryByRole("complementary", { name: "Bảng số câu" })).toBeNull();
  expect(screen.getByRole("button", { name: "Danh sách câu hỏi" })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run** — `pnpm --filter @ttc/web exec vitest run test/TakeTest.test.tsx test/Practice.test.tsx test/GuestTest.test.tsx` → case mới FAIL (không có `complementary "Bảng số câu"`), case cũ xanh.
- [ ] **Step 3: Implement** theo Interfaces. Giữ nguyên logic autosave/submit/timeUp; chỉ tách phần render thành nhánh `wide` / không `wide`.
- [ ] **Step 4: Run tests** — ba file xanh, cả bộ xanh, typecheck.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): fixed question grid column on test and practice screens from lg"`

---

### Task 4: Teacher top bar and drawer below md

**Files:**
- Create: `apps/web/src/components/teacher/TeacherTopBar.tsx`
- Modify: `apps/web/src/components/TeacherSidebar.tsx`, `apps/web/src/pages/teacher/Layout.tsx`
- Test: `apps/web/test/Layout.test.tsx` (add cases)

**Interfaces:**
- Consumes: `TeacherSidebar`, `SidebarKey`, `useDialogFocus`.
- Produces:
  - `TeacherSidebar.tsx`: `export function sidebarLabel(key: SidebarKey): string;` — nhãn mục trong `GROUPS`; `"tongquan"` và `""` → `"Toán Thực Chiến"` (design: Tổng quan hiện tên app, Bảng điểm hiện "Bảng điểm"). `TeacherSidebar` thêm prop tùy chọn `onNavigate?: () => void` gọi khi bấm một `Link` (để đóng ngăn kéo).
  - `TeacherTopBar.tsx`: `export function TeacherTopBar(p: { title: string; logoUrl?: string | null; onOpenMenu(): void }): JSX.Element;` — `<header className="md:hidden sticky top-0 z-20 bg-navy text-white flex items-center gap-2 px-2 py-2.5">`: nút `aria-label="Mở menu"` 44×44 (icon ba gạch), `<span>` tiêu đề (không phải heading, để không trùng `h1` của trang), logo 36px.
  - `TeacherTopBar.tsx`: `export function TeacherDrawer(p: { children: ReactNode; onClose(): void }): JSX.Element;` — `fixed inset-0 z-30 flex md:hidden`; `<div role="dialog" aria-modal="true" aria-label="Menu" className="w-[270px] max-w-[85vw] h-full overflow-auto">` chứa `children`; backdrop `<button aria-label="Đóng menu" className="flex-1 bg-[#3A4F5A]/60">`; dùng `useDialogFocus` (Escape đóng, focus trả về nút mở).
  - `Layout.tsx`:
    - gốc `min-h-dvh flex flex-col md:flex-row bg-bg text-ink`;
    - sidebar desktop `<div className="hidden md:flex w-60 shrink-0 bg-navy">` (luôn render; hành vi, nhãn, `aria-current` như cũ);
    - `<TeacherTopBar title={sidebarLabel(active)} … onOpenMenu={() => setMenu(true)} />`;
    - `menu && <TeacherDrawer onClose={close}><TeacherSidebar … onNavigate={close} /></TeacherDrawer>`; đóng thêm khi `pathname` đổi (`useEffect`);
    - `<main className="flex-1 min-w-0 px-4 py-4 md:px-8 md:py-7 flex flex-col gap-5 box-border">`.

- [ ] **Step 1: Write the failing tests** — thêm vào `apps/web/test/Layout.test.tsx`:

```tsx
describe("Teacher layout on phone", () => {
  it("has a top bar with the section title and a closed drawer", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /assignments": { json: [] } });
    renderRoute("/teacher/scores");
    const open = await screen.findByRole("button", { name: "Mở menu" });
    const bar = open.closest("header")!;
    expect(bar).toHaveClass("md:hidden");
    expect(within(bar).getByText("Bảng điểm")).toBeInTheDocument();
    expect(screen.getAllByRole("navigation", { name: "Menu giáo viên" })).toHaveLength(1); // desktop sidebar only
    expect(screen.getByRole("navigation", { name: "Menu giáo viên" }).parentElement).toHaveClass("hidden", "md:flex");
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("shows the app name on the overview", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    const bar = (await screen.findByRole("button", { name: "Mở menu" })).closest("header")!;
    expect(within(bar).getByText("Toán Thực Chiến")).toBeInTheDocument();
  });

  it("opens the drawer, navigates and closes it; Escape and backdrop also close", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } }, "GET /exams": { json: { items: [] } } });
    const { router } = renderRoute("/teacher");
    const open = await screen.findByRole("button", { name: "Mở menu" });
    fireEvent.click(open);
    let drawer = screen.getByRole("dialog", { name: "Menu" });
    expect(within(drawer).getByRole("navigation", { name: "Menu giáo viên" })).toBeInTheDocument();
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(within(drawer).getByRole("link", { name: "Đề thi" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/exams"));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(screen.getByRole("button", { name: "Mở menu" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    drawer = screen.getByRole("dialog", { name: "Menu" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng menu" }));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("logs out from the drawer", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } }, "POST /auth/logout": { status: 204 } });
    const { router } = renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Mở menu" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Menu" })).getByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(api.to("POST", "/auth/logout")).toHaveLength(1);
  });
});
```

(Trang Bảng điểm gọi `GET /assignments` như trong `Scores.test.tsx`; test chỉ quan tâm thanh trên.)

- [ ] **Step 2: Run** — `pnpm --filter @ttc/web exec vitest run test/Layout.test.tsx` → case mới FAIL; case cũ xanh.
- [ ] **Step 3: Implement** theo Interfaces.
- [ ] **Step 4: Run tests** — `Layout`, `Bank`, `Documents`, `GuestLinks`, `Settings` (các file đang tìm `nav "Menu giáo viên"`) xanh; cả bộ; typecheck.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): teacher top bar and menu drawer below md"`

---

### Task 5: Teacher overview on phone

**Files:**
- Modify: `apps/web/src/pages/teacher/Overview.tsx`
- Test: `apps/web/test/Overview.test.tsx` (add cases)

**Interfaces:**
- Consumes: `TeacherOverview` (không đổi API).
- Produces (theo `GvTongQuanDienThoai`, bố cục bằng class):
  - `function QuickLinks({ o }: { o: TeacherOverview }): JSX.Element` — `<nav aria-label="Lối tắt" className="md:hidden flex flex-col gap-2.5">`, ba thẻ `Link` (icon 44px, tiêu đề, dòng phụ, "›"):
    - "Quản lý đề" → `/teacher/exams`, phụ: `o.todos.flaggedExams > 0 ? "${flaggedExams} đề nháp cần kiểm tra" : "Đề thi, nhập đề, ngân hàng"`;
    - "Giao đề" → `/teacher/assign`, phụ "Chọn lớp, đặt hạn";
    - "Xem kết quả" → `/teacher/scores`, phụ `"${o.submissions7d} bài nộp trong 7 ngày"`.
  - Lời chào `<div className="hidden md:flex flex-col gap-1">` (thanh trên đã có tên app).
  - Khối thống kê: `<section aria-label="Thống kê" className="order-1 md:order-none">`; nút `md:hidden` "Thống kê" `aria-expanded={statsOpen}` `aria-controls="overview-stats"` kèm dấu `▸`/`▾` (`aria-hidden`); lưới `id="overview-stats"` có class `${statsOpen ? "grid" : "hidden"} md:grid gap-3.5 grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]`. `statsOpen` mặc định `false`. Trên `md+` nút ẩn, lưới luôn hiện như cũ.
  - Thứ tự DOM: lỗi/đang tải → `QuickLinks` → lời chào → thống kê (`order-1` trên điện thoại ⇒ xuống cuối) → hàng "Việc cần làm" + "Bài giao đang mở". `main` của layout là `flex-col` nên `order` có tác dụng.

- [ ] **Step 1: Write the failing tests** — thêm vào `apps/web/test/Overview.test.tsx`:

```tsx
it("puts the three shortcuts first on phones", async () => {
  setup();
  renderRoute("/teacher");
  const quick = await screen.findByRole("navigation", { name: "Lối tắt" });
  expect(quick).toHaveClass("md:hidden");
  const links = within(quick).getAllByRole("link");
  expect(links.map((l) => l.getAttribute("href"))).toEqual(["/teacher/exams", "/teacher/assign", "/teacher/scores"]);
  expect(within(quick).getByText("Quản lý đề")).toBeInTheDocument();
  expect(within(quick).getByText("1 đề nháp cần kiểm tra")).toBeInTheDocument();
  expect(within(quick).getByText("126 bài nộp trong 7 ngày")).toBeInTheDocument();
  const todo = screen.getByRole("heading", { name: "Việc cần làm" });
  expect(quick.compareDocumentPosition(todo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Chào thầy Long" }).parentElement).toHaveClass("hidden", "md:flex");
});

it("collapses the stats on phones and expands them on tap", async () => {
  setup();
  renderRoute("/teacher");
  const toggle = await screen.findByRole("button", { name: /Thống kê/ });
  expect(toggle).toHaveClass("md:hidden");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  const grid = document.getElementById("overview-stats")!;
  expect(grid).toHaveClass("hidden", "md:grid");
  expect(screen.getByRole("region", { name: "Thống kê" })).toHaveClass("order-1", "md:order-none");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(grid).toHaveClass("grid");
  expect(grid).not.toHaveClass("hidden");
});
```

(Import `fireEvent` nếu file chưa có. Test cũ `getByText("126")` vẫn duy nhất vì dòng phụ là chuỗi dài hơn.)

- [ ] **Step 2: Run** — `pnpm --filter @ttc/web exec vitest run test/Overview.test.tsx test/overview-label.test.tsx` → case mới FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests** — hai file xanh, cả bộ, typecheck.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): phone-first teacher overview with shortcuts and collapsible stats"`

---

### Task 6: Tables scroll inside themselves; no page-level horizontal scroll

**Files:**
- Create: `apps/web/src/components/TableScroll.tsx`
- Modify (mọi file có `<table`): `components/RichContent.tsx`, `components/stats/StudentStatsBlocks.tsx`, `components/teacher/ImportStudentsDialog.tsx` (2 bảng), `components/teacher/QuestionEditor.tsx`, `pages/teacher/ApiKeys.tsx`, `ClassDetail.tsx`, `Documents.tsx`, `Exams.tsx`, `GuestLinks.tsx`, `Guests.tsx`, `Scores.tsx`, `StudentStats.tsx`; thêm `min-w-0` / `max-w-full` ở những khối flex phát hiện tràn trong Step 6.
- Test: `apps/web/test/table-scroll.test.tsx`

**Interfaces:**
- Produces: `export function TableScroll({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }): JSX.Element;` — `<div className={`max-w-full overflow-x-auto ${className}`} role={label ? "region" : undefined} aria-label={label} tabIndex={label ? 0 : undefined}>`. Không tự thêm nền/bo góc: nơi gọi truyền `className` (giữ nguyên `bg-white rounded-xl …` đang có; `ImportStudentsDialog` truyền `overflow-auto max-h-[50vh] border border-line rounded-lg`; `Scores` truyền `flex-[999_1_500px] min-w-0 bg-white rounded-xl max-[720px]:flex-auto`). Bảng giữ `min-w-[…]` hiện có để có cuộn ngang trong khung. Bảng điểm (`Scores`) thêm dòng chú thích `md:hidden` "Vuốt ngang trong bảng để xem thêm cột." dưới bảng (theo `GvBangDiemDienThoai`).

- [ ] **Step 1: Write the failing test** — `apps/web/test/table-scroll.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TableScroll } from "../src/components/TableScroll";

const sources = import.meta.glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("tables", () => {
  it("every <table> sits directly inside <TableScroll>", () => {
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      if (file.endsWith("/TableScroll.tsx")) continue;
      const lines = src.split("\n");
      lines.forEach((line, i) => {
        if (!/<table[\s>]/.test(line)) return;
        let j = i - 1;
        while (j >= 0 && lines[j]!.trim() === "") j--;
        if (!/^\s*<TableScroll[\s>]/.test(lines[j] ?? "")) offenders.push(`${file}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("scrolls horizontally inside its own box and can be a labelled region", () => {
    render(
      <TableScroll label="Bảng điểm" className="bg-white">
        <table><tbody><tr><td>x</td></tr></tbody></table>
      </TableScroll>,
    );
    const box = screen.getByRole("region", { name: "Bảng điểm" });
    expect(box).toHaveClass("overflow-x-auto", "max-w-full", "bg-white");
    expect(box).toHaveAttribute("tabindex", "0");
  });
});
```

- [ ] **Step 2: Run** — `pnpm --filter @ttc/web exec vitest run test/table-scroll.test.tsx` → FAIL (module missing; sau khi có module, test 1 liệt kê ~13 chỗ).
- [ ] **Step 3: Implement** `TableScroll`, thay mọi wrapper `<div className="overflow-x-auto …">` / `overflow-auto` quanh bảng bằng `<TableScroll className="…">` (giữ class hình thức); bọc bảng chuyên đề trong `StudentStatsBlocks` (hiện chưa bọc). Bảng chính của mỗi trang giáo viên truyền `label` bằng tên bảng (ví dụ Bảng điểm: "Bảng điểm", Đề thi: "Danh sách đề") để cuộn được bằng bàn phím; bảng trong nội dung đề (`RichContent`, `QuestionEditor`) không cần `label`.
- [ ] **Step 4: Run tests** — file trên xanh; cả bộ xanh (test cũ tìm bảng bằng `getByRole("table")` không đổi); typecheck.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): keep table overflow inside a scroll box"`
- [ ] **Step 6: Real-browser check (jsdom không kiểm được)** — chạy web với API cục bộ trên cổng riêng (`TTC_LOCAL_DIR` và `PORT` riêng, không mở `.local/pgdata` khi đã có tiến trình khác dùng), dữ liệu tự bịa. Ở 375×812, 768×1024, 1280×900, trên từng route dưới đây chạy trong console `document.documentElement.scrollWidth <= window.innerWidth` (phải `true`) và nhìn so với design:
  - Giáo viên: `/teacher`, `/teacher/exams`, `/teacher/exams/:id`, `/teacher/import`, `/teacher/huong-dan`, `/teacher/bank`, `/teacher/docs`, `/teacher/classes`, `/teacher/classes/:id`, `/teacher/students/:id`, `/teacher/assign`, `/teacher/scores`, `/teacher/api-keys`, `/teacher/guest-links`, `/teacher/guests`, `/teacher/settings`, `/teacher/attempts/:id`; mở từng hộp thoại (`ComposeDialog`, `DocumentDialog`, `ImportStudentsDialog`, `QrDialog`, `TempPasswordDialog`, `ExposedDialog`) ở 375px.
  - Học sinh: `/`, `/assignments/:id`, `/attempts/:id` (bảng số câu bên phải từ 1024px, sheet dưới 1024px), `/practice/:id`, `/attempts/:id/result`, `/history`, `/docs`, `/me`; khung điện thoại ở 768px, header ngang ở 1280px.
  - Khách & xác thực: `/login`, `/register`, `/forgot`, `/pending`, `/change-password`, `/k/:code`, `/k/:code/test`, `/k/:code/result`: khung 390px giữa màn ở 768/1280.
  - Giáo viên < 768px: sidebar ẩn, thanh trên hiện; ngăn kéo mở/đóng; Tổng quan: lối tắt trên cùng, thống kê thu gọn ở cuối; ≥ 768px giống hệt trước.
  - Bảng (đặc biệt `/teacher/scores`, `/teacher/classes/:id`, `/teacher/guests`): chỉ khung bảng cuộn ngang.
  - Chỗ nào tràn: sửa bằng `min-w-0`/`max-w-full`/`flex-wrap` tại chỗ (không đổi bố cục desktop), commit `fix(web): remove horizontal overflow at 375px on <page>`; ghi lại các route đã kiểm vào mô tả PR.
