export const MAX_DOC_BYTES = 52_428_800;
export const STORAGE_QUOTA_BYTES = 10 * 1024 ** 3;
export const ROSTER_MAX_ROWS = 300;
export const DOC_CATEGORIES = ["Lý thuyết", "Đề + đáp án", "Công thức", "Khác"] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];
