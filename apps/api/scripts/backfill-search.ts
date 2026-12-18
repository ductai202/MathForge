import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { backfillSearchText } from "../src/bank/search-text";
import { connectNeon } from "../src/db/client";

// DATABASE_URL=... pnpm --filter @ttc/api backfill:search
// Điền `questions.search_text` cho câu còn null. Chạy lại nhiều lần vẫn an toàn (lần sau in 0).
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Usage: DATABASE_URL=... pnpm --filter @ttc/api backfill:search");
  process.exit(1);
}

neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
const { db, close } = connectNeon(url);
try {
  const n = await backfillSearchText(db);
  console.log(`Backfilled search_text for ${n} question(s)`);
} finally {
  await close();
}
process.exit(0);
