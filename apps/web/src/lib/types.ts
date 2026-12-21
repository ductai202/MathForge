import type { Block, QuestionInput } from "@ttc/core";

export type ExamStatus = "draft" | "published" | "archived";
export type ExamSource = "api" | "cli" | "web";

/** `GET /exams` */
export type ExamListItem = {
  id: string;
  code: string;
  title: string;
  status: ExamStatus;
  source: ExamSource;
  questionCount: number;
  flaggedCount: number;
  createdAt: string;
  publishedAt: string | null;
};

/** `GET /exams/:id`: cùng hình dạng ExamBundle, `exam` có thêm trường quản lý. */
export type ExamDetail = {
  exam: {
    id?: string;
    code: string;
    title: string;
    status?: ExamStatus;
    source?: ExamSource;
    durationMinutes?: number | null;
    tags?: string[];
    description?: string | null;
    createdAt?: string;
    publishedAt?: string | null;
    catalogPath?: string[] | null;
  };
  groups: { id: string; content: Block[] }[];
  questions: QuestionInput[];
};

export type ApiKeyItem = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};
