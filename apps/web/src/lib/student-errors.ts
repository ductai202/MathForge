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
  too_many_images: "Mỗi câu tối đa 4 ảnh.",
  storage_full: "Bộ nhớ của lớp đã đầy, em báo thầy.",
  image_too_large: "Ảnh quá lớn, em chụp lại gần hơn.",
  image_unreadable: "Không đọc được ảnh này.",
  not_jpeg: "Không đọc được ảnh này.",
  unsupported_type: "Không đọc được ảnh này.",
  attempt_images_too_large: "Tổng dung lượng ảnh của bài đã quá lớn. Em xoá bớt ảnh rồi tải lại.",
  daily_upload_limit: "Em đã tải quá nhiều ảnh hôm nay. Em thử lại sau hoặc báo thầy.",
  unauthorized: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
};

/** Thông báo tiếng Việt cho lỗi API của học sinh; không bao giờ lộ mã lỗi thô. */
export function studentError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = tooManyMessage(e) ?? MESSAGES[e.code];
    if (m) return m;
    if (e.status === 403) return "Phiên đăng nhập đã thay đổi sang tài khoản khác hoặc không còn quyền xem trang này. Hãy tải lại trang hoặc đăng nhập lại.";
    return e.status >= 500 ? "Máy chủ đang gặp sự cố. Thử lại sau ít phút." : "Có lỗi xảy ra. Thử lại sau.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  // Lỗi thu nhỏ ảnh trong trình duyệt ("image_too_large", "image_unreadable").
  if (e instanceof Error && Object.hasOwn(MESSAGES, e.message) && e.message.startsWith("image_")) return MESSAGES[e.message]!;
  return "Có lỗi xảy ra. Thử lại sau.";
}
