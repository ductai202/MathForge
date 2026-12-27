import { z } from "zod";
import { VariationBlockSchema } from "./variation";

export const TextBlockSchema = z.object({ type: z.literal("text"), text: z.string() });

export const ImageBlockSchema = z.object({
  type: z.literal("image"),
  src: z.string().min(1),
  alt: z.string().optional(),
  widthPct: z.number().min(10).max(100).optional(),
});

export const CellSchema = z.object({
  text: z.string(),
  colSpan: z.number().int().min(1).optional(),
  rowSpan: z.number().int().min(1).optional(),
});

export const TableBlockSchema = z.object({
  type: z.literal("table"),
  rows: z.array(z.array(CellSchema)).min(1),
  headerRows: z.number().int().min(0).optional(),
});

export const BlockSchema = z.discriminatedUnion("type", [
  TextBlockSchema,
  ImageBlockSchema,
  TableBlockSchema,
  VariationBlockSchema,
]);

/** Ô có thấy được gì không: chữ khác khoảng trắng/ký tự ẩn, ảnh, hoặc bảng. */
export function hasVisibleContent(blocks: readonly z.infer<typeof BlockSchema>[]): boolean {
  return blocks.some((b) => b.type !== "text" || /[^\s\p{Cf}]/u.test(b.text));
}

export type TextBlock = z.infer<typeof TextBlockSchema>;
export type ImageBlock = z.infer<typeof ImageBlockSchema>;
export type TableBlock = z.infer<typeof TableBlockSchema>;
export type Cell = z.infer<typeof CellSchema>;
export type Block = z.infer<typeof BlockSchema>;
