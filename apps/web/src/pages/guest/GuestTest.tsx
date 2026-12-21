import { useMemo } from "react";
import { Link, Navigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { MobileFrame } from "../../components/student/Frame";
import { ApiError } from "../../lib/api";
import { guestApi, guestError, guestKey } from "../../lib/guest";
import { Centered, LeaveClosed, TestSession, type AttemptEndpoints } from "../student/TakeTest";

/** `/k/:code/test`: khách làm bài bằng đúng `TestSession` của học sinh, chỉ khác bộ endpoint. */
export default function GuestTest() {
  const { code = "" } = useParams();
  const entry = `/k/${encodeURIComponent(code)}`;
  const resultPath = `${entry}/result`;
  const endpoints = useMemo<AttemptEndpoints>(
    () => ({
      save: (list) => guestApi.save(code, list),
      submit: () => guestApi.submit(code),
      resultPath,
      invalidate: [guestKey(code)],
      errorMessage: guestError,
    }),
    [code, resultPath],
  );
  const q = useQuery({
    queryKey: [...guestKey(code), "attempt"],
    queryFn: () => guestApi.attempt(code),
    // Như học sinh: mỗi lần vào trang lấy serverNow mới, đang làm thì không tải lại.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  let content: React.ReactNode;
  if (q.isPending) content = <Centered>Đang tải bài làm…</Centered>;
  else if (q.error instanceof ApiError && q.error.status === 401) return <Navigate to={entry} replace />;
  else if (q.error || !q.data) {
    content = (
      <Centered>
        <span role="alert" className="text-bad">
          {guestError(q.error)}
        </span>
        <button
          type="button"
          onClick={() => q.refetch()}
          className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none"
        >
          Thử lại
        </button>
        <Link to={entry} className="min-h-11 flex items-center text-blue">
          Mở lại trang đầu
        </Link>
      </Centered>
    );
  } else if (q.data.attempt.status === "submitted") {
    return <LeaveClosed attemptId={q.data.attempt.id} to={resultPath} />;
  } else {
    content = <TestSession layout="phone" key={q.data.attempt.id} view={q.data} endpoints={endpoints} />;
  }
  return (
    <MobileFrame>
      <main className="flex-1 flex flex-col min-h-0">{content}</main>
    </MobileFrame>
  );
}
