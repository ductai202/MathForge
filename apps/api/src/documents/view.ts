import { classLabel, type DocKind, type DocVisibility, type StudentDocument, type TeacherDocument } from "@ttc/core";
import { classes, documents } from "../db/schema";
import { asciiFileName } from "../export/respond";

/**
 * Cột đọc ra cho payload. Cố ý không có `r2Key` (khoá R2 không bao giờ ra khỏi máy chủ) và không có
 * `teacherId`. Dùng kèm `leftJoin(classes, eq(classes.id, documents.classId))`.
 */
export const docColumns = {
  id: documents.id,
  title: documents.title,
  category: documents.category,
  kind: documents.kind,
  bytes: documents.bytes,
  pageCount: documents.pageCount,
  videoUrl: documents.videoUrl,
  videoMinutes: documents.videoMinutes,
  visibility: documents.visibility,
  classId: documents.classId,
  className: classes.name,
  downloads: documents.downloads,
  createdAt: documents.createdAt,
  updatedAt: documents.updatedAt,
};

export type DocRow = {
  id: string;
  title: string;
  category: string;
  kind: string;
  bytes: number | null;
  pageCount: number | null;
  videoUrl: string | null;
  videoMinutes: number | null;
  visibility: string;
  classId: string | null;
  className: string | null;
  downloads: number;
  createdAt: Date;
  updatedAt: Date;
};

export const fileUrl = (id: string) => `/api/v1/documents/${id}/file`;

export function toTeacherDocument(r: DocRow): TeacherDocument {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    kind: r.kind as DocKind,
    bytes: r.bytes,
    pageCount: r.pageCount,
    videoUrl: r.videoUrl,
    videoMinutes: r.videoMinutes,
    visibility: r.visibility as DocVisibility,
    classId: r.classId,
    className: r.className,
    downloads: r.downloads,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function audienceLabel(visibility: string, className: string | null): string {
  if (visibility === "class") return className ? classLabel(className) : "Lớp";
  return visibility === "students" ? "Mọi học sinh" : "Công khai";
}

export function toStudentDocument(r: DocRow): StudentDocument {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    kind: r.kind as DocKind,
    bytes: r.bytes,
    pageCount: r.pageCount,
    videoUrl: r.videoUrl,
    videoMinutes: r.videoMinutes,
    audience: audienceLabel(r.visibility, r.className),
    fileUrl: r.kind === "pdf" ? fileUrl(r.id) : null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** RFC 5987: `encodeURIComponent` còn để lọt `'()*`, mã hoá nốt. */
const encodeRfc5987 = (s: string) =>
  encodeURIComponent(s).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

/** `inline; filename="<ASCII>.pdf"; filename*=UTF-8''<tiêu đề gốc>.pdf`. Toàn bộ header là ASCII. */
export function pdfContentDisposition(title: string): string {
  const ascii = asciiFileName(title);
  return `inline; filename="${ascii === "export" ? "tai-lieu" : ascii}.pdf"; filename*=UTF-8''${encodeRfc5987(`${title}.pdf`)}`;
}
