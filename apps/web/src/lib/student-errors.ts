import { ApiError, tooManyMessage } from "./api";

const MESSAGES: Record<string, string> = {
  past_due: "Đã hết hạn nộp",
  max_attempts_reached: "Bạn đã dùng hết lượt làm",
  not_opened: "Đề chưa mở",
  not_found: "Không tìm thấy đề này",
  already_member: "Bạn đã ở trong lớp này",
  class_not_found: "Không tìm thấy lớp với mã này",
  registration_closed: "Lớp này đã đóng đăng ký. Hãy hỏi thầy.",
  invalid_body: "Thông tin chưa hợp lệ",
  unauthorized: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
};

/** Thông báo tiếng Việt cho lỗi API của học sinh; không bao giờ lộ mã lỗi thô. */
export function studentError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = tooManyMessage(e) ?? MESSAGES[e.code];
    if (m) return m;
    return e.status >= 500 ? "Máy chủ đang gặp sự cố. Thử lại sau ít phút." : "Có lỗi xảy ra. Thử lại sau.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  return "Có lỗi xảy ra. Thử lại sau.";
}
