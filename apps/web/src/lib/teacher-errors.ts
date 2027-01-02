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
  node_title_exists: "Đã có mục cùng tên ở đây.",
  node_not_empty: "Mục còn mục con hoặc nội dung, hãy gỡ trước.",
  too_deep: "Cây mục đã đến cấp sâu nhất.",
  invalid_parent: "Không chuyển được mục vào vị trí này.",
  grade_mismatch: "Khối của lớp không được xem mục này.",
  already_placed: "Đề đã có trong mục này.",
  exam_in_library: "Đề đang nằm trong thư viện. Gỡ khỏi các mục trước khi xoá.",
  storage_full: "Kho lưu trữ sắp đầy (giới hạn 9 GB)",
  not_pdf: "File không phải PDF",
  invalid_pdf: "File không phải PDF",
  unsupported_type: "Chỉ nhận file PDF",
  too_large: "File lớn hơn 50 MB",
  length_mismatch: "Tải lên bị gián đoạn. Hãy chọn lại file và thử lại.",
  length_required: "Không xác định được dung lượng file. Hãy chọn lại file.",
  invalid_query: "Thông tin gửi lên chưa hợp lệ. Kiểm tra lại các ô đã nhập hoặc bộ lọc.",
  exam_has_essay: "Đề có câu tự luận nên không dùng được cho link khách.",
  rubric_locked: "Đã có bài nộp cho câu này nên không sửa được thang chấm.",
  attempt_open: "Bài này học sinh chưa nộp nên chưa chấm được.",
  ai_not_configured: "Máy chủ chưa bật tính năng AI chấm bài.",
  ai_disabled: "AI chấm bài đang tắt. Bật ở Cài đặt AI.",
  no_key: "Thầy cần lưu key của nhà cung cấp này trước.",
  model_required: "Chưa nhập tên model cho nhà cung cấp AI này.",
  ai_running: "AI đang chấm bài này. Đợi một lúc rồi thử lại.",
  already_confirmed: "Câu này đã được xác nhận điểm.",
  not_pdf_document: "Tài liệu này không phải file PDF.",
  regrade_choice_required: "Đề đã có bài làm: hãy chọn có chấm lại bài cũ hay không.",
  exam_has_attempts: "Đề đã có học sinh làm nên không nhập đè được. Hãy sửa từng câu hoặc dùng mã đề khác.",
};

/** Thông báo tiếng Việt cho lỗi API phía giáo viên; không bao giờ lộ mã lỗi thô. */
export function teacherError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = tooManyMessage(e) ?? MESSAGES[e.code];
    if (m) return m;
    if (e.status === 403) return "Phiên đăng nhập đã thay đổi sang tài khoản khác hoặc không còn quyền xem trang này. Hãy tải lại trang hoặc đăng nhập lại.";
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
