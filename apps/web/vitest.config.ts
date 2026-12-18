import { defineConfig } from "vitest/config";

// Tách khỏi vite.config.ts: vitest dùng bản vite riêng nên không dùng chung được kiểu của plugin.
export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
    css: false,
    // Chạy song song cả bộ test thì các test dựng cả router (student-home, ClassDetail...) vượt mốc 5 giây mặc định.
    testTimeout: 20000,
  },
});
