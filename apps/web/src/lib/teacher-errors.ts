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
};

/** Thông báo tiếng Việt cho lỗi API phía giáo viên; không bao giờ lộ mã lỗi thô. */
export function teacherError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = tooManyMessage(e) ?? MESSAGES[e.code];
    if (m) return m;
    return e.status >= 500 ? "Máy chủ đang gặp sự cố. Thử lại sau ít phút." : "Có lỗi xảy ra. Thử lại sau.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  return "Có lỗi xảy ra. Thử lại sau.";
}

/** 7,1 (làm tròn 1 chữ số, dấu phẩy); null thì "—". */
export function formatAvg10(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** 0912345678 -> "0912 345 678"; chuỗi lạ giữ nguyên. */
export function formatPhone(p: string): string {
  return /^0\d{9}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p;
}

/** 0903123118 -> "0903 xxx 118" (4 số đầu, 3 số cuối); chuỗi lạ giữ nguyên. */
export function maskPhone(p: string): string {
  return /^0\d{9}$/.test(p) ? `${p.slice(0, 4)} xxx ${p.slice(7)}` : p;
}
