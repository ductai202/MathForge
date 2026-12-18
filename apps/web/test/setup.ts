import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup, configure } from "@testing-library/react";

// Test dựng cả router chạy song song nhiều file nên findBy*/waitFor mặc định (1 giây) hay hết hạn khi máy bận;
// 5 giây đủ rộng mà vẫn nhanh khi có lỗi thật. (testTimeout 20000 nằm ở vitest.config.ts.)
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
