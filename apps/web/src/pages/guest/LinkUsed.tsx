import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import type { GuestLinkState } from "@ttc/core";
import { CtaBox } from "../../components/guest/CtaBox";
import { MobileFrame, PRIMARY } from "../../components/student/Frame";
import { formatHmDayMonth } from "../../lib/format";
import { guestApi, guestError } from "../../lib/guest";

type Props = {
  link: GuestLinkState["link"];
} & (
  | {
      variant: "used";
      maskedPhone: string;
      /** Không có khi đến từ 409 (máy chủ không tiết lộ giờ nộp của SĐT lạ). */
      submittedAt?: string;
      /** Có thì hiện nút "Xem lại kết quả của tôi" (chỉ khi cookie còn: `mine.state = "submitted"`). */
      resultPath?: string;
      /** SĐT khách vừa nhập (đến từ 409); không có thì máy chủ nhận diện bằng cookie. */
      phone?: string;
    }
  | { variant: "expired" }
);

/** Design `KhachLinkDaDung` (bỏ hai nút chuyển trạng thái của bản design). */
export default function LinkUsed(props: Props) {
  const { link } = props;
  const callback = useMutation({
    mutationFn: () => guestApi.callback(link.code, props.variant === "used" ? props.phone : undefined),
  });
  return (
    <MobileFrame className="p-6 gap-[22px]">
      <img
        src={link.logoUrl ?? "/logo-ttc.png"}
        alt="Toán Thực Chiến"
        className="w-[88px] h-[88px] object-contain self-center mt-6"
      />
      {props.variant === "used" ? (
        <>
          <div className="flex flex-col gap-3 text-center">
            <h1 className="m-0 text-[22px] font-extrabold text-navy">Bạn đã làm đề này rồi</h1>
            <p className="m-0 text-[15px] text-ink-2 leading-[1.55]">
              Số <b>{props.maskedPhone}</b> đã nộp bài{props.submittedAt ? ` lúc ${formatHmDayMonth(props.submittedAt)}` : ""}. Mỗi số điện thoại chỉ làm
              được 1 lần.
            </p>
          </div>
          {props.resultPath && (
            <Link to={props.resultPath} className={`${PRIMARY} hover:text-white`}>
              Xem lại kết quả của tôi
            </Link>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-3 text-center">
          <h1 className="m-0 text-[22px] font-extrabold text-navy">Link này không còn hiệu lực</h1>
          <p className="m-0 text-[15px] text-ink-2 leading-[1.55]">
            Link mời đã được dùng hoặc đã quá hạn. Nếu bạn chưa làm bài, hãy nhắn thầy để nhận link mới.
          </p>
        </div>
      )}
      <div className="flex-1" />
      <CtaBox
        heading="Muốn học cùng Toán Thực Chiến?"
        primaryLabel="Nhận tư vấn lộ trình"
        onPrimary={props.variant === "used" ? () => callback.mutate() : undefined}
        primaryDone={callback.isSuccess}
        primaryPending={callback.isPending}
        error={callback.error ? guestError(callback.error) : null}
        zaloUrl={link.cta.zaloUrl}
        teacherName={link.teacherName}
      />
    </MobileFrame>
  );
}
