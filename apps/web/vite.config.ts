import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { downloads } from "./downloads";
import tailwindcss from "@tailwindcss/vite";

/**
 * KaTeX đặt `font-display: block` nên công thức vô hình cho tới khi tải xong font (mạng 4G chậm).
 * Đổi sang `swap` (hiện chữ dự phòng ngay) và chỉ giữ woff2: bỏ woff/ttf khỏi build (~1,5 MB không dùng).
 */
function katexFontSwap(): Plugin {
  return {
    name: "ttc-katex-font-swap",
    enforce: "pre",
    transform(code, id) {
      if (!/katex[\\/]dist[\\/]katex(\.min)?\.css/.test(id.split("?")[0]!)) return null;
      return code
        .replace(/font-display:\s*block/g, "font-display:swap")
        .replace(/,\s*url\([^)]*\.woff\)\s*format\("woff"\)/g, "")
        .replace(/,\s*url\([^)]*\.ttf\)\s*format\("truetype"\)/g, "");
    },
  };
}

export default defineConfig({
  plugins: [katexFontSwap(), react(), tailwindcss(), downloads()],
  server: { port: 5173, proxy: { "/api": "http://localhost:8787" } },
  build: { outDir: "dist", sourcemap: false },
});
