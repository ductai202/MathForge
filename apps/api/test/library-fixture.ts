import { foldVi, type ClassGrade, type Track } from "@ttc/core";
import type { Db } from "../src/db/client";
import {
  assignments, catalogItems, catalogNodes, classCatalogAccess, classMembers, classes, documentClasses, documents, exams, questions,
} from "../src/db/schema";
import type { BlobStore } from "../src/storage";
import { minimalPdf, seedStudent, seedUser } from "./helpers";

export type LibraryFx = Awaited<ReturnType<typeof seedLibrary>>;

/** Dữ liệu thư viện tự bịa dùng chung cho các test quyền xem. */
export async function seedLibrary(db: Db, blobs?: BlobStore) {
  const teacher = await seedUser(db, { role: "teacher" });
  const teacher2 = await seedUser(db, { role: "teacher" });
  const T = teacher.id;
  const T2 = teacher2.id;

  const cls = async (teacherId: string, code: string, grade: ClassGrade | null, archived = false) => {
    const [c] = await db
      .insert(classes)
      .values({ teacherId, code, name: `Lớp ${code}`, grade, archivedAt: archived ? new Date("2026-06-01T00:00:00Z") : null })
      .returning({ id: classes.id });
    return c!.id;
  };
  const c10 = await cls(T, "L10", "10");
  const c11 = await cls(T, "L11", "11");
  const c12 = await cls(T, "L12", "12");
  const cHsa = await cls(T, "LHSA", "hsa");
  const cNull = await cls(T, "LNULL", null);
  const cArch = await cls(T, "LARCH", "10", true);
  const cT2 = await cls(T2, "LT2", "10");

  const node = async (teacherId: string, track: Track, title: string, parentId: string | null = null) => {
    const [n] = await db
      .insert(catalogNodes)
      .values({ teacherId, track, title, parentId, searchText: foldVi(title) })
      .returning({ id: catalogNodes.id });
    return n!.id;
  };
  const A = await node(T, "toan10", "Ôn tập");
  const A1 = await node(T, "toan10", "Chương 4. Vectơ", A);
  const A1a = await node(T, "toan10", "Bài 1. Các khái niệm mở đầu", A1);
  const B = await node(T, "toan10", "Cuối kỳ I");
  const C = await node(T, "toan12", "Chương 1. Ứng dụng đạo hàm");
  const H = await node(T, "hsa", "Tư duy định lượng");
  const X = await node(T2, "toan10", "Ôn tập");

  // Chèn thẳng DB, kể cả các dòng sai cố ý (cNull→A1, c12→A1, cT2→B) mà API không cho tạo.
  await db.insert(classCatalogAccess).values(
    [[c10, A1], [c11, B], [c12, C], [cHsa, H], [cNull, A1], [cArch, B], [cT2, X], [c12, A1], [cT2, B]].map(
      ([classId, nodeId]) => ({ classId: classId!, nodeId: nodeId! }),
    ),
  );

  const student = async (...classIds: string[]) => {
    const s = await seedStudent(db);
    await db.insert(classMembers).values(classIds.map((classId) => ({ classId, userId: s.id, status: "active" })));
    return s;
  };
  // Chỉ `pending` thì không đăng nhập được, nên thêm một lớp chưa có khối (không mở được gì).
  const sPendU = await student(cNull);
  await db.insert(classMembers).values({ classId: c10, userId: sPendU.id, status: "pending" });
  const users = {
    s10: await student(c10),
    sPend: sPendU,
    s11: await student(c11),
    s12: await student(c12),
    sHsa: await student(cHsa),
    sNull: await student(cNull),
    sArch: await student(cArch),
    sBoth: await student(c10, cHsa),
    sT2: await student(cT2),
  };

  const exam = async (code: string, title: string, status: "published" | "draft" = "published") => {
    const [e] = await db
      .insert(exams)
      .values({ code, title, source: "api", status, createdBy: T, durationMinutes: 90 })
      .returning({ id: exams.id });
    await db.insert(questions).values({
      examId: e!.id,
      number: 1,
      type: "mcq",
      content: [{ type: "text", text: "Tính $1+1$" }],
      choices: ["1", "2", "3", "4"].map((t) => [{ type: "text", text: t }]),
      answer: "B",
    });
    return e!.id;
  };
  const eA1 = await exam("lib-a1", "Luyện vectơ");
  const eSelf = await exam("lib-self", "Thi thử vectơ");
  const eDraft = await exam("lib-draft", "Nháp vectơ", "draft");
  const eC = await exam("lib-c", "Đạo hàm");
  const eB = await exam("lib-b", "Cuối kỳ vectơ");
  /** Đề đã xuất bản nhưng chưa xếp vào đâu. */
  const eG = await exam("lib-g", "Kiểm tra vectơ");

  const [doc] = await db
    .insert(documents)
    .values({
      teacherId: T, title: "Lý thuyết vectơ", category: "Sách lý thuyết", kind: "pdf", r2Key: "documents/lib-da1.pdf",
      bytes: 1024, pageCount: 3, visibility: "class", classId: null,
    })
    .returning({ id: documents.id });
  const dA1 = doc!.id;
  await db.insert(documentClasses).values({ documentId: dA1, classId: c12 });
  if (blobs) await blobs.put("documents/lib-da1.pdf", minimalPdf().buffer as ArrayBuffer, "application/pdf");

  const examItem = async (nodeId: string, examId: string, title: string, purpose: "practice" | "selftest") => {
    const [a] = await db
      .insert(assignments)
      .values({
        examId, teacherId: T, audience: "library", opensAt: new Date("2026-01-01T00:00:00Z"),
        mode: purpose === "practice" ? "practice" : "test", durationMinutes: purpose === "practice" ? null : 90,
      })
      .returning({ id: assignments.id });
    const [i] = await db
      .insert(catalogItems)
      .values({ nodeId, examId, purpose, assignmentId: a!.id, searchText: foldVi(title) })
      .returning({ id: catalogItems.id });
    return i!.id;
  };
  const items = {
    eA1: await examItem(A1a, eA1, "Luyện vectơ", "practice"),
    eSelf: await examItem(A1, eSelf, "Thi thử vectơ", "selftest"),
    eDraft: await examItem(A1, eDraft, "Nháp vectơ", "practice"),
    eC: await examItem(C, eC, "Đạo hàm", "practice"),
    eB: await examItem(B, eB, "Cuối kỳ vectơ", "practice"),
    dA1: (
      await db
        .insert(catalogItems)
        .values({ nodeId: A1, documentId: dA1, searchText: foldVi("Lý thuyết vectơ") })
        .returning({ id: catalogItems.id })
    )[0]!.id,
  };

  const ids = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.id])) as Record<keyof typeof users, string>;
  return {
    T, T2, teacherUsername: teacher.username, teacherPassword: teacher.password,
    teacher2Username: teacher2.username, teacher2Password: teacher2.password,
    c10, c11, c12, cHsa, cNull, cArch, cT2,
    A, A1, A1a, B, C, H, X,
    ...ids, users,
    eA1, eSelf, eDraft, eC, eB, eG, dA1, items,
  };
}
