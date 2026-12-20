import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { canReadDocumentViaLibrary, canSeeNode, unlockedTracks, visibleItem, visibleNodeIds } from "../src/catalog/access";
import type { Db } from "../src/db/client";
import { classMembers, classes } from "../src/db/schema";
import { createTestDb } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

let db: Db;
let fx: LibraryFx;
beforeEach(async () => {
  db = await createTestDb();
  fx = await seedLibrary(db);
});
const seen = async (studentId: string) =>
  ((await db.execute(sql`${visibleNodeIds(studentId)}`)) as unknown as { rows: { id: string }[] }).rows.map((r) => r.id).sort();
const ids = (...xs: string[]) => [...xs].sort();

describe("visibleNodeIds", () => {
  it("grade 10: the opened node and its descendants only (not the parent, not siblings)", async () => {
    expect(await seen(fx.s10)).toEqual(ids(fx.A1, fx.A1a));
  });
  it("grade 11 sees toan10 nodes opened for its class", async () => expect(await seen(fx.s11)).toEqual(ids(fx.B)));
  it("other grade: a stale row opening a toan10 node for a grade-12 class grants nothing", async () => {
    expect(await seen(fx.s12)).toEqual(ids(fx.C));
  });
  it("HSA sees only hsa", async () => expect(await seen(fx.sHsa)).toEqual(ids(fx.H)));
  it("pending member, archived class, class without grade: nothing", async () => {
    expect(await seen(fx.sPend)).toEqual([]);
    expect(await seen(fx.sArch)).toEqual([]);
    expect(await seen(fx.sNull)).toEqual([]);
  });
  it("cross-class: each class contributes only its own openings", async () => {
    expect(await seen(fx.sBoth)).toEqual(ids(fx.A1, fx.A1a, fx.H));
  });
  it("cross-teacher: a class cannot open another teacher's node", async () => expect(await seen(fx.sT2)).toEqual(ids(fx.X)));
  it("follows grade changes and membership changes", async () => {
    await db.update(classes).set({ grade: "11" }).where(eq(classes.id, fx.c10));
    expect(await seen(fx.s10)).toEqual(ids(fx.A1, fx.A1a));
    await db.update(classes).set({ grade: "12" }).where(eq(classes.id, fx.c10));
    expect(await seen(fx.s10)).toEqual([]);
    await db.update(classes).set({ grade: "10" }).where(eq(classes.id, fx.c10));
    await db.update(classMembers).set({ status: "rejected" }).where(eq(classMembers.userId, fx.s10));
    expect(await seen(fx.s10)).toEqual([]);
  });
});

describe("wrappers", () => {
  it("unlockedTracks follows grades", async () => {
    expect(await unlockedTracks(db, fx.s10)).toEqual(["toan10"]);
    expect(await unlockedTracks(db, fx.s12)).toEqual(["toan11", "toan12", "thptqg"]);
    expect(await unlockedTracks(db, fx.sBoth)).toEqual(["toan10", "hsa"]);
    expect(await unlockedTracks(db, fx.sNull)).toEqual([]);
    expect(await unlockedTracks(db, fx.sArch)).toEqual([]);
  });
  it("canSeeNode: ancestor of an opened node is not visible; bad id is false", async () => {
    expect(await canSeeNode(db, fx.s10, fx.A1a)).toBe(true);
    expect(await canSeeNode(db, fx.s10, fx.A)).toBe(false);
    expect(await canSeeNode(db, fx.s10, "not-a-uuid")).toBe(false);
  });
  it("visibleItem hides draft exams and items of unseen nodes", async () => {
    expect(await visibleItem(db, fx.s10, fx.items.eA1)).not.toBeNull();
    expect(await visibleItem(db, fx.s10, fx.items.eDraft)).toBeNull();
    expect(await visibleItem(db, fx.s10, fx.items.eB)).toBeNull();
    expect(await visibleItem(db, fx.s12, fx.items.eA1)).toBeNull();
    expect(await visibleItem(db, fx.sHsa, fx.items.eA1)).toBeNull();
  });
  it("canReadDocumentViaLibrary uses node visibility, not the document's own class", async () => {
    expect(await canReadDocumentViaLibrary(db, fx.s10, fx.dA1)).toBe(true);
    expect(await canReadDocumentViaLibrary(db, fx.s12, fx.dA1)).toBe(false); // dA1.classId = c12, but A1 is not visible to grade 12
  });
});
