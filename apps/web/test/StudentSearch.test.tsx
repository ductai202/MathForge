import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { LibrarySearchResult } from "@ttc/core";
import { mockApi, renderRoute, stubViewport, student } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const result: LibrarySearchResult = {
  q: "vecto",
  hits: [
    { type: "node", nodeId: "n2", itemId: null, title: "Chương 4. Vectơ", path: ["Toán 10", "Ôn tập"], badge: "CHUYÊN ĐỀ", filter: "chuyen-de" },
    { type: "item", nodeId: "n5", itemId: "i1", title: "Tóm tắt công thức vectơ", path: ["Toán 10", "Sách và tài liệu"], badge: "TÓM TẮT", filter: "tom-tat" },
    { type: "item", nodeId: "n6", itemId: "i2", title: "Đề ôn cuối kỳ I số 2 — có câu vectơ", path: ["Toán 10", "Cuối kỳ I"], badge: "ĐỀ THI", filter: "de-thi" },
  ],
};
const setup = () =>
  mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /me/library/search": ({ search }) => ({ json: { ...result, hits: search.includes("filter=de-thi") ? [result.hits[2]!] : result.hits } }),
  });

it("searches, lists hits with paths and badges, and links to the node", async () => {
  const api = setup();
  renderRoute("/search?q=vecto");
  expect(await screen.findByText("3 kết quả · chỉ tìm trong phần lớp của em được xem")).toBeInTheDocument();
  expect(api.to("GET", "/me/library/search")[0]!.search).toBe("?q=vecto&filter=all");
  const link = screen.getByRole("link", { name: /Tóm tắt công thức vectơ/ });
  expect(link).toHaveAttribute("href", "/library/n5?item=i1");
  expect(screen.getByRole("link", { name: /Chương 4\. Vectơ/ })).toHaveAttribute("href", "/library/n2");
  expect(link).toHaveTextContent("Toán 10 › Sách và tài liệu");
  expect(link).toHaveTextContent("TÓM TẮT");
});

it("a filter chip refetches and updates the URL", async () => {
  const api = setup();
  const { router } = renderRoute("/search?q=vecto");
  await screen.findByText("3 kết quả · chỉ tìm trong phần lớp của em được xem");
  fireEvent.click(screen.getByRole("button", { name: "Đề thi" }));
  await screen.findByText("1 kết quả · chỉ tìm trong phần lớp của em được xem");
  expect(api.to("GET", "/me/library/search").at(-1)!.search).toBe("?q=vecto&filter=de-thi");
  expect(router.state.location.search).toContain("filter=de-thi");
});

it("a query shorter than two characters does not call the API", async () => {
  const api = setup();
  renderRoute("/search?q=v");
  expect(await screen.findByText("Gõ ít nhất 2 chữ để tìm.")).toBeInTheDocument();
  expect(api.to("GET", "/me/library/search")).toHaveLength(0);
});

it("says so when nothing matches", async () => {
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library/search": { json: { q: "zzz", hits: [] } } });
  renderRoute("/search?q=zzz");
  expect(await screen.findByText("Không tìm thấy bài nào khớp.")).toBeInTheDocument();
});

it("phone: typing waits 250 ms before searching", async () => {
  const api = setup();
  const { router } = renderRoute("/search");
  const input = await screen.findByLabelText("Tìm bài, đề, sách");
  fireEvent.change(input, { target: { value: "vecto" } });
  expect(api.to("GET", "/me/library/search")).toHaveLength(0);
  await waitFor(() => expect(router.state.location.search).toContain("q=vecto"), { timeout: 2000 });
  await screen.findByText("3 kết quả · chỉ tìm trong phần lớp của em được xem");
});

it("desktop: title shows the query; the header box searches on Enter", async () => {
  stubViewport(1280);
  setup();
  const { router } = renderRoute("/search?q=vecto");
  expect(await screen.findByRole("heading", { level: 1, name: "Kết quả cho “vecto”" })).toBeInTheDocument();
  const box = screen.getByLabelText("Tìm bài, đề, sách");
  fireEvent.change(box, { target: { value: "hàm số" } });
  fireEvent.submit(box.closest("form")!);
  await waitFor(() => expect(router.state.location.search).toBe("?q=h%C3%A0m%20s%E1%BB%91"));
});
