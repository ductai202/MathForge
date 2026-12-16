import { parseArgs } from "node:util";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { createNeonDb } from "../src/db/client";
import { upsertTeacher } from "../src/auth/teacher";

// DATABASE_URL=... TTC_PASSWORD=... pnpm --filter @ttc/api create-teacher --username <u> --name "<tên>"
const { values } = parseArgs({
  options: { username: { type: "string" }, name: { type: "string" } },
});
const url = process.env.DATABASE_URL;
const password = process.env.TTC_PASSWORD;
if (!url || !password || !values.username || !values.name) {
  console.error(
    'Usage: DATABASE_URL=... TTC_PASSWORD=... pnpm --filter @ttc/api create-teacher --username <u> --name "<tên>"',
  );
  process.exit(1);
}

neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
const db = createNeonDb(url);
const r = await upsertTeacher(db, { username: values.username, displayName: values.name, password });
console.log(`${r.created ? "Created" : "Updated"} teacher "${values.username}" (${r.id})`);
process.exit(0);
