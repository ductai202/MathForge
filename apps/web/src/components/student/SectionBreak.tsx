/** Tên phần chiếm trọn một hàng của lưới số câu, đặt trước ô đầu tiên của mỗi phần. */
export function SectionBreak({ cells, index }: { cells: readonly { section?: string }[]; index: number }) {
  const label = cells[index]?.section;
  if (!label || label === cells[index - 1]?.section) return null;
  return <span className="col-span-full text-left text-xs font-semibold text-navy">{label}</span>;
}
