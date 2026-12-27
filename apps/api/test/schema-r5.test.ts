import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const drizzleDir = fileURLToPath(new URL("../drizzle", import.meta.url));
const migrationFiles = () => readdirSync(drizzleDir).filter((f) => f.endsWith(".sql")).sort();
const readSql = (f: string) => readFileSync(`${drizzleDir}/${f}`, "utf8").replaceAll("--> statement-breakpoint", "");
const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("R5a migration on existing database", () => {
  it("r5_shuffle_choices copies existing default_shuffle into default_shuffle_choices", async () => {
    const files = migrationFiles();
    const mig = files.find((f) => f.includes("r5_shuffle_choices"));
    if (!mig) throw new Error("missing r5_shuffle_choices migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < mig)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('${U(1)}', 'teacher', 'gv1', 'Thầy 1', 'x'), ('${U(2)}', 'teacher', 'gv2', 'Thầy 2', 'x');
      insert into teacher_settings (teacher_id, default_shuffle)
        values ('${U(1)}', false), ('${U(2)}', true);
    `);
    await client.exec(readSql(mig));
    const rows = (
      await client.query("select teacher_id, default_shuffle, default_shuffle_choices from teacher_settings order by teacher_id")
    ).rows;
    expect(rows).toEqual([
      { teacher_id: U(1), default_shuffle: false, default_shuffle_choices: false },
      { teacher_id: U(2), default_shuffle: true, default_shuffle_choices: true },
    ]);
    await client.close();
  });
});
