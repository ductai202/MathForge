import { teacherRef } from "@ttc/core";
import { safeHttpUrl } from "../../lib/format";

type Props = {
  heading: string;
  body?: string;
  primaryLabel: string;
  /** Không có thì ẩn nút chính. */
  onPrimary?: () => void;
  /** Đã gửi yêu cầu: nút chính thành "Đã gửi · thầy sẽ gọi lại sớm" và bị khoá. */
  primaryDone?: boolean;
  primaryPending?: boolean;
  /** Lỗi tiếng Việt hiện dưới nút chính. */
  error?: string | null;
  zaloUrl: string | null;
  teacherName: string;
  /** `soft`: khung xám (KhachLinkDaDung). `accent`: viền đỏ (KhachKetQua). */
  variant?: "soft" | "accent";
};

/** Khung kêu gọi tư vấn của khách: nút đỏ #C0392B và nút "Nhắn Zalo <thầy …>". */
export function CtaBox({
  heading,
  body,
  primaryLabel,
  onPrimary,
  primaryDone,
  primaryPending,
  error,
  zaloUrl,
  teacherName,
  variant = "soft",
}: Props) {
  const accent = variant === "accent";
  const zalo = safeHttpUrl(zaloUrl);
  return (
    <section
      className={
        accent
          ? "bg-white border-2 border-[#C0392B] rounded-[14px] p-4 flex flex-col gap-3"
          : "bg-bg rounded-xl p-4 flex flex-col gap-2.5"
      }
    >
      <h2 className={`m-0 text-ink ${accent ? "text-[17px] font-extrabold" : "text-[15px] font-bold"}`}>{heading}</h2>
      {body && <p className="m-0 text-sm text-ink-2 leading-normal">{body}</p>}
      {onPrimary && (
        <button
          type="button"
          onClick={onPrimary}
          disabled={primaryDone || primaryPending}
          className={`flex items-center justify-center rounded-xl bg-[#C0392B] text-white font-bold border-none box-border disabled:opacity-70 ${
            accent ? "min-h-[50px] text-base" : "min-h-12 text-[15px]"
          }`}
        >
          {primaryDone ? "Đã gửi · thầy sẽ gọi lại sớm" : primaryLabel}
        </button>
      )}
      {error && (
        <span role="alert" className="text-[13px] text-bad text-center">
          {error}
        </span>
      )}
      {zalo && (
        <a
          href={zalo}
          target="_blank"
          rel="noopener noreferrer"
          className={`flex items-center justify-center rounded-xl border border-border bg-white text-navy font-bold box-border ${
            accent ? "min-h-[46px] text-[15px]" : "min-h-11 text-sm"
          }`}
        >
          Nhắn Zalo {teacherRef(teacherName)}
        </a>
      )}
    </section>
  );
}
