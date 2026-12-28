import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Block, QuestionInput, TableBlock, VariationBlock } from "@ttc/core";
import { BlocksField } from "../src/components/teacher/BlocksField";
import { QuestionEditor } from "../src/components/teacher/QuestionEditor";
import { mockApi } from "./helpers";

const A1 = "11111111-1111-4111-8111-111111111111";
const textA: Block = { type: "text", text: "Đoạn đầu" };
const textB: Block = { type: "text", text: "Đoạn cuối" };
const c = (...xs: string[]) => xs.map((text) => ({ text }));

const statsTable: TableBlock = {
  type: "table",
  headerRows: 1,
  rows: [c("Nhóm", "[0;5)", "[5;10)"), c("Tần số", "3", "7")],
};

const flatArrowTable: TableBlock = {
  type: "table",
  rows: [
    c("$x$", "$-\\infty$", "", "$0$", "", "$2$", "", "$+\\infty$"),
    c("$y'$", "", "$+$", "$0$", "$-$", "$0$", "+", ""),
    c("$y$", "$-\\infty$", "$\\nearrow$", "$0$", "$\\searrow$", "$-4$", "$\\nearrow$", "$+\\infty$"),
  ],
};

const brokenArrowTable: TableBlock = {
  type: "table",
  rows: [
    flatArrowTable.rows[0]!,
    c("$y'$", "", "$-$", "$0$", "$-$", "$0$", "+", ""),
    flatArrowTable.rows[2]!,
  ],
};

const cubic: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
    { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
    { x: "$2$", d: "0", f: { text: "$-4$", at: "low" } },
    { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
  ],
  signs: ["+", "-", "+"],
};

function renderField(initial: Block[], label = "Đề bài") {
  let latest = initial;
  function Wrapper() {
    const [blocks, setBlocks] = useState<Block[]>(initial);
    return (
      <BlocksField
        label={label}
        blocks={blocks}
        onChange={(next) => {
          latest = next;
          setBlocks(next);
        }}
      />
    );
  }
  const view = render(<Wrapper />);
  return { ...view, last: () => latest };
}

describe("BlocksField", () => {
  it("replaces a table by an uploaded image in the same position", async () => {
    const api = mockApi({ "PUT /assets": { status: 201, json: { id: A1, url: "" } } });
    const { last } = renderField([textA, statsTable, textB]);
    const input = screen.getByLabelText("Thay bằng ảnh – Đề bài (bảng 1)");
    const png = new File(["png-bytes"], "hinh.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [png] } });
    await waitFor(() => expect(last()).toEqual([textA, { type: "image", src: `asset:${A1}` }, textB]));
    expect(api.to("PUT", "/assets")).toHaveLength(1);
  });

  it("adds, describes, resizes and removes a figure", async () => {
    mockApi({ "PUT /assets": { status: 201, json: { id: A1, url: "" } } });
    const { last } = renderField([textA]);
    const addInput = screen.getByLabelText("Thêm hình vào Đề bài");
    const png = new File(["png-bytes"], "do-thi.png", { type: "image/png" });
    fireEvent.change(addInput, { target: { files: [png] } });
    await waitFor(() => expect(last()).toEqual([textA, { type: "image", src: `asset:${A1}` }]));

    fireEvent.change(screen.getByLabelText("Mô tả hình"), { target: { value: "Đồ thị hàm số" } });
    expect(last()[1]).toEqual({ type: "image", src: `asset:${A1}`, alt: "Đồ thị hàm số" });

    fireEvent.change(screen.getByLabelText("Độ rộng (%)"), { target: { value: "50" } });
    expect(last()[1]).toEqual({ type: "image", src: `asset:${A1}`, alt: "Đồ thị hàm số", widthPct: 50 });

    fireEvent.change(screen.getByLabelText("Độ rộng (%)"), { target: { value: "" } });
    expect(last()[1]).toEqual({ type: "image", src: `asset:${A1}`, alt: "Đồ thị hàm số" });
    expect("widthPct" in last()[1]!).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Xoá hình" }));
    expect(last()).toEqual([textA]);
  });

  it("moves a block up and down", () => {
    const img: Block = { type: "image", src: `asset:${A1}` };
    const { last } = renderField([textA, img, textB]);

    const up = () => screen.getByRole("button", { name: "Đưa lên" });
    const down = () => screen.getByRole("button", { name: "Đưa xuống" });

    expect(up()).toBeEnabled();
    expect(down()).toBeEnabled();

    fireEvent.click(up());
    expect(last()).toEqual([img, textA, textB]);
    expect(up()).toBeDisabled();
    expect(down()).toBeEnabled();

    fireEvent.click(down());
    expect(last()).toEqual([textA, img, textB]);
    fireEvent.click(down());
    expect(last()).toEqual([textA, textB, img]);
    expect(up()).toBeEnabled();
    expect(down()).toBeDisabled();
  });

  it("converts an arrow table into a variation table", () => {
    const { last, unmount } = renderField([flatArrowTable]);
    fireEvent.click(screen.getByRole("button", { name: "Đổi sang bảng biến thiên" }));
    expect(last()).toEqual([{ ...cubic, labels: { x: "$x$", d: "$y'$", f: "$y$" } }]);
    unmount();

    renderField([statsTable]);
    expect(screen.queryByRole("button", { name: "Đổi sang bảng biến thiên" })).toBeNull();
    unmount();

    const broken = renderField([brokenArrowTable]);
    fireEvent.click(screen.getByRole("button", { name: "Đổi sang bảng biến thiên" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Không đọc được bảng này, hãy thay bằng ảnh");
    expect(broken.last()).toEqual([brokenArrowTable]);
  });

  it("edits a variation table and shows the contradiction", () => {
    renderField([cubic]);
    fireEvent.change(screen.getByLabelText("Dấu khoảng 1"), { target: { value: "-" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Dấu và chiều mũi tên không khớp ở khoảng 1");
  });

  it("adding a point keeps signs in step", () => {
    const { last } = renderField([cubic]);
    fireEvent.click(screen.getByRole("button", { name: "Thêm điểm" }));
    const v = last()[0] as VariationBlock;
    expect(v.points).toHaveLength(5);
    expect(v.signs).toHaveLength(4);
  });

  it("rejects a PDF or a 16 MB image without calling the API", async () => {
    const api = mockApi({ "PUT /assets": { status: 201, json: { id: A1, url: "" } } });
    renderField([textA]);
    const addInput = screen.getByLabelText("Thêm hình vào Đề bài");

    const pdf = new File(["%PDF-1.4"], "tai-lieu.pdf", { type: "application/pdf" });
    fireEvent.change(addInput, { target: { files: [pdf] } });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(api.to("PUT", "/assets")).toHaveLength(0);

    const big = new File(["x"], "lon.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 16 * 1024 * 1024 });
    fireEvent.change(addInput, { target: { files: [big] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/15\s*MB/i);
    expect(api.to("PUT", "/assets")).toHaveLength(0);
  });

  it("a failed upload keeps the table", async () => {
    mockApi({ "PUT /assets": { status: 507, json: { error: "storage_full" } } });
    const { last } = renderField([textA, statsTable, textB]);
    const input = screen.getByLabelText("Thay bằng ảnh – Đề bài (bảng 1)");
    const png = new File(["png-bytes"], "hinh.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [png] } });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Kho lưu trữ sắp đầy");
    expect(alert.textContent).not.toMatch(/storage_full|507/);
    expect(last()).toEqual([textA, statsTable, textB]);
  });

  it("adds a variation template and toggles discontinuity", () => {
    const { last } = renderField([textA]);
    fireEvent.click(screen.getByRole("button", { name: "Thêm bảng biến thiên" }));
    expect(last()).toHaveLength(2);
    const v = last()[1] as VariationBlock;
    expect(v.type).toBe("variation");
    expect(v.points).toHaveLength(3);
    expect(v.signs).toEqual(["+", "-"]);

    const checkboxes = screen.getAllByRole("checkbox", { name: "Gián đoạn" });
    fireEvent.click(checkboxes[1]!);
    const updated = last()[1] as VariationBlock;
    expect(updated.points[1]!.left).toBeDefined();
    expect(updated.points[1]!.right).toBeDefined();
    expect(updated.points[1]!.f).toBeUndefined();
  });
});

describe("QuestionEditor guards", () => {
  const baseQ: QuestionInput = {
    type: "short_answer",
    number: 1,
    content: [cubic],
    answer: "2",
  };

  function renderEditor(q: QuestionInput) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <QuestionEditor examId="e1" q={q} published={false} onClose={() => {}} />
      </QueryClientProvider>,
    );
  }

  it("blocks Save when a variation block is invalid", () => {
    const api = mockApi({ "PATCH /exams/e1/questions/1": { json: {} } });
    renderEditor(baseQ);
    const dlg = screen.getByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText("Dấu khoảng 1"), { target: { value: "-" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Lưu câu" }));
    expect(api.to("PATCH", "/exams/e1/questions/1")).toHaveLength(0);
    expect(dlg).toHaveTextContent("Bảng biến thiên chưa hợp lệ ở: đề bài.");
  });

  it("disables Save while an image upload is in progress", async () => {
    let finishUpload!: () => void;
    mockApi({
      "PUT /assets": () => new Promise((r) => (finishUpload = () => r({ status: 201, json: { id: A1, url: "" } }))),
    });
    renderEditor({ type: "short_answer", number: 1, content: [textA], answer: "2" });
    const dlg = screen.getByRole("dialog");
    const png = new File(["png"], "a.png", { type: "image/png" });
    fireEvent.change(within(dlg).getByLabelText("Thêm hình vào Đề bài"), { target: { files: [png] } });
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Đang tải ảnh…" })).toBeDisabled());
    finishUpload();
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Lưu câu" })).toBeEnabled());
  });
});

