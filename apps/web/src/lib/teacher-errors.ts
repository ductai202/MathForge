import { ApiError, tooManyMessage } from "./api";

const MESSAGES: Record<string, string> = {
  class_code_exists: "Mã lớp đã tồn tại",
  phone_exists: "Số điện thoại đã được dùng cho tài khoản khác",
  invalid_body: "Thông tin chưa hợp lệ. Kiểm tra lại các ô đã nhập.",
  invalid_state: "Học sinh này đã ở trong lớp, không thể từ chối.",
  not_found: "Không tìm thấy dữ liệu này. Có thể đã bị xoá.",
  unauthorized: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
  invalid_target: "Lớp hoặc học sinh được chọn không hợp lệ. Chọn lại người nhận.",
  exam_assigned: "Đề đã được giao cho học sinh nên không gỡ xuất bản hay xoá được.",
  exam_not_published: "Đề này chưa xuất bản nên chưa giao được.",
  exam_answers_exposed: "Đề này đang có kênh khác cho xem đáp án. Hãy xác nhận trước khi tiếp tục.",
  storage_full: "Kho lưu trữ sắp đầy (giới hạn 9 GB)",
  not_pdf: "File không phải PDF",
  invalid_pdf: "File không phải PDF",
  unsupported_type: "Chỉ nhận file PDF",
  too_large: "File lớn hơn 50 MB",
  length_mismatch: "Tải lên bị gián đoạn. Hãy chọn lại file và thử lại.",
  length_required: "Không xác định được dung lượng file. Hãy chọn lại file.",
  invalid_query: "Thông tin gửi lên chưa hợp lệ. Kiểm tra lại các ô đã nhập hoặc bộ lọc.",
  not_pdf_document: "Tài liệu này không phải file PDF.",
};

/** Thông báo tiếng Việt cho lỗi API phía giáo viên; không bao giờ lộ mã lỗi thô. */
export function teacherError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = tooManyMessage(e) ?? MESSAGES[e.code];
    if (m) return m;
    if (e.status === 413) return "File lớn hơn 50 MB";
    if (e.status === 415) return "File không phải PDF";
    return e.status >= 500 ? "Máy chủ đang gặp sự cố. Thử lại sau ít phút." : "Có lỗi xảy ra. Thử lại sau.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  return "Có lỗi xảy ra. Thử lại sau.";
}

/** 7,1 (làm tròn 1 chữ số, dấu phẩy); null thì "—". */
export function formatAvg10(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export { formatPhone, maskPhone } from "@ttc/core";
