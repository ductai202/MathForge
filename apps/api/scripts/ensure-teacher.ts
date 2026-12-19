import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { createNeonDb } from "../src/db/client";
import { ensureTeacher } from "../src/auth/teacher";

// Chạy trong deploy.yml: DATABASE_URL, TEACHER_PASSWORD (chỉ cần ở lần đầu), TEACHER_USERNAME, TEACHER_NAME.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Thiếu DATABASE_URL");
  process.exit(1);
}
const username = process.env.TEACHER_USERNAME || "thaylong";

neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
const result = await ensureTeacher(createNeonDb(url), {
  username,
  displayName: process.env.TEACHER_NAME || "Thầy Long",
  password: process.env.TEACHER_PASSWORD,
});
console.log(result === "created" ? `Đã tạo tài khoản giáo viên "${username}"` : "Đã có tài khoản giáo viên, bỏ qua");
process.exit(0);
