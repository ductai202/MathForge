import { TRACK_LABELS, type Track } from "@ttc/core";

type Node = { id: string; parentId: string | null; sortOrder: number; title: string };
export type TreeRow<T extends Node> = T & { depth: number; hasChildren: boolean };

const cmp = (a: Node, b: Node) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, "vi");

/** Cây phẳng theo DFS; con của mục chưa mở rộng bị ẩn. Mục mồ côi (cha không có trong danh sách) coi như gốc. */
export function flattenTree<T extends Node>(nodes: T[], expanded: Set<string>): TreeRow<T>[] {
  const ids = new Set(nodes.map((n) => n.id));
  const kids = new Map<string | null, T[]>();
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    kids.set(key, [...(kids.get(key) ?? []), n]);
  }
  const out: TreeRow<T>[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const n of [...(kids.get(parent) ?? [])].sort(cmp)) {
      const has = (kids.get(n.id) ?? []).length > 0;
      out.push({ ...n, depth, hasChildren: has });
      if (has && expanded.has(n.id)) walk(n.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Nhãn khối rồi tên các cấp từ gốc tới mục. */
export function pathOf<T extends Node>(nodes: T[], id: string, track: Track): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const names: string[] = [];
  const seen = new Set<string>();
  for (let cur = byId.get(id); cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
    seen.add(cur.id);
    names.unshift(cur.title);
  }
  return [TRACK_LABELS[track], ...names];
}

export const catalogKey = ["catalog"] as const;
export const nodeItemsKey = (nodeId: string) => ["catalog", nodeId, "items"] as const;
export const nodeClassesKey = (nodeId: string) => ["catalog", nodeId, "classes"] as const;

export const PURPOSE_OPTIONS = [
  { value: "practice", label: "Ôn tập (xem lời giải ngay)" },
  { value: "selftest", label: "Tự kiểm tra / Thi thử (không vào điểm lớp)" },
  { value: "graded", label: "Kiểm tra lấy điểm (chỉ hiện cho lớp được giao)" },
] as const;
