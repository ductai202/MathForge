import { useRef, useState, type DragEvent } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { collectImageSrcs, uploadBundle, UploadError, type Issue } from "@ttc/core";
import { readBundleZip, type ZipBundle, type ZipError } from "../../lib/zip-bundle";

type Row =
  | { state: "ready" }
  | { state: "uploading"; done: number; total: number }
  | { state: "done"; examId: string; questionCount: number }
  | { state: "error"; message: string; issues?: Issue[]; examId?: string };

function imageCount(b: ZipBundle): number {
  return new Set(collectImageSrcs(b.bundle).filter((s) => !s.startsWith("asset:"))).size;
}

function describeError(e: unknown): Extract<Row, { state: "error" }> {
  if (e instanceof UploadError) {
    const body = (e.body && typeof e.body === "object" ? e.body : {}) as { error?: string; examId?: string; issues?: Issue[] };
    if (e.status === 409 && body.error === "code_exists")
      return {
        state: "error",
        message: "Mã đề đã có. Bật “Ghi đè bản nháp cùng mã” để thay bản nháp (đề đã xuất bản thì không ghi đè được).",
        examId: body.examId,
      };
    if (e.status === 400 && body.error === "invalid_bundle")
      return { state: "error", message: "Máy chủ không nhận đề này:", issues: body.issues ?? [] };
    if (e.status === 401) return { state: "error", message: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." };
    if (e.status === 413) return { state: "error", message: "Có ảnh vượt quá 15 MB." };
    if (e.status === 415) return { state: "error", message: "Có file ảnh không đúng định dạng cho phép." };
    return { state: "error", message: `Tải lên thất bại (lỗi ${e.status}).` };
  }
  return { state: "error", message: e instanceof Error ? e.message : "Tải lên thất bại." };
}

function Dot({ tone, children }: { tone: "ok" | "info" | "bad" | "idle"; children: React.ReactNode }) {
  const cls = {
    ok: "bg-ok-bg text-ok",
    info: "bg-info-bg text-blue",
    bad: "bg-bad-bg text-bad",
    idle: "bg-chip text-muted",
  }[tone];
  return (
    <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-none text-[11px] font-bold ${cls}`} aria-hidden="true">
      {children}
    </span>
  );
}

const Check = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <path d="M5 12l5 5L20 7" />
  </svg>
);

export default function Import() {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [bundles, setBundles] = useState<ZipBundle[]>([]);
  const [errors, setErrors] = useState<ZipError[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [replace, setReplace] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const choose = async (file: File | undefined | null) => {
    if (!file) return;
    setFileName(file.name);
    setReading(true);
    setRows({});
    try {
      const r = await readBundleZip(file);
      setBundles(r.bundles);
      setErrors(r.errors);
    } finally {
      setReading(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void choose(e.dataTransfer.files[0]);
  };

  const setRow = (name: string, row: Row) => setRows((cur) => ({ ...cur, [name]: row }));

  const upload = async () => {
    setUploading(true);
    for (const b of bundles) {
      if (rows[b.name]?.state === "done") continue;
      const total = imageCount(b);
      setRow(b.name, { state: "uploading", done: 0, total });
      try {
        const r = await uploadBundle(b.bundle, b.files, {
          apiUrl: "",
          auth: { cookie: "include" },
          replace,
          source: "web",
          onProgress: (done, t) => setRow(b.name, { state: "uploading", done, total: t }),
        });
        setRow(b.name, { state: "done", examId: r.examId, questionCount: r.questionCount });
      } catch (e) {
        setRow(b.name, describeError(e));
      }
    }
    setUploading(false);
    void qc.invalidateQueries({ queryKey: ["exams"] });
  };

  const pending = bundles.filter((b) => rows[b.name]?.state !== "done");
  const total = bundles.length + errors.length;

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Nhập đề</h1>
        <span className="text-sm text-muted">
          Đề nhập vào luôn là <b>bản nháp</b>. Thầy xem trước, sửa nếu cần rồi mới xuất bản.
        </span>
        <Link to="/teacher/huong-dan" className="text-[13px] font-semibold min-h-8 flex items-center self-start">
          Xem hướng dẫn nhập đề ›
        </Link>
      </div>

      <div className="flex gap-5 flex-wrap items-start">
        <div className="flex-[999_1_520px] min-w-0 flex flex-col gap-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center gap-2.5 border-2 border-dashed rounded-[14px] bg-white px-5 py-8 text-center cursor-pointer focus-within:outline-2 focus-within:outline-blue ${
              dragging ? "border-blue" : "border-side-label"
            }`}
          >
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1F6FB2" strokeWidth="1.6" aria-hidden="true">
              <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
            </svg>
            <span className="text-base font-semibold">
              Kéo thả file <b>.zip</b> vào đây hoặc <span className="text-blue">chọn file</span>
            </span>
            <span className="text-[13px] text-muted">
              Zip chứa một hoặc nhiều thư mục đề, mỗi thư mục có <code>exam.json</code> và <code>images/</code>
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip"
              aria-label="Chọn file zip đề thi"
              className="sr-only"
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>

          {reading && <span className="text-sm text-muted">Đang đọc file zip…</span>}

          {fileName && !reading && (
            <section className="bg-white rounded-xl shadow-[0_1px_2px_rgba(7,59,82,0.08)] flex flex-col">
              <div className="flex justify-between items-center px-[18px] py-3.5 border-b border-line-soft gap-3 flex-wrap">
                <span className="text-sm font-bold text-navy">{`${fileName} · ${total} đề`}</span>
                <label className="flex items-center gap-2 text-[13px] min-h-11">
                  <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="w-[18px] h-[18px]" />
                  Ghi đè bản nháp cùng mã
                </label>
              </div>

              <ul className="list-none m-0 p-0">
                {bundles.map((b) => {
                  const row = rows[b.name] ?? { state: "ready" as const };
                  const imgs = imageCount(b);
                  const info = `${b.bundle.exam.code} · ${b.bundle.questions.length} câu · ${imgs} ảnh`;
                  return (
                    <li key={b.name} data-state={row.state} className="flex items-start gap-3.5 px-[18px] py-3.5 border-b border-line-soft last:border-b-0">
                      {row.state === "done" ? (
                        <Dot tone="ok"><Check /></Dot>
                      ) : row.state === "uploading" ? (
                        <Dot tone="info">{row.total ? `${Math.round((row.done / row.total) * 100)}%` : "…"}</Dot>
                      ) : row.state === "error" ? (
                        <Dot tone="bad">!</Dot>
                      ) : (
                        <Dot tone="idle">•</Dot>
                      )}
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <span className="text-sm font-semibold">{b.bundle.exam.title}</span>
                        {row.state === "uploading" ? (
                          <>
                            <div
                              role="progressbar"
                              aria-label={`Tiến trình tải ${b.bundle.exam.title}`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={row.total ? Math.round((row.done / row.total) * 100) : 0}
                              className="h-1.5 bg-chip rounded-[3px] overflow-hidden"
                            >
                              <div className="h-full bg-blue" style={{ width: `${row.total ? (row.done / row.total) * 100 : 0}%` }} />
                            </div>
                            <span className="text-xs text-muted">
                              {row.total === 0
                                ? "Đang tạo đề…"
                                : row.done < row.total
                                  ? `Đang tải ảnh ${row.done}/${row.total}…`
                                  : "Đang tạo đề…"}
                            </span>
                          </>
                        ) : row.state === "done" ? (
                          <span className="text-xs text-muted">{`${info} · Đã tải lên`}</span>
                        ) : row.state === "error" ? (
                          <>
                            <span className="text-xs text-muted">{info}</span>
                            <span role="alert" className="text-[13px] text-bad">{row.message}</span>
                            {row.issues && row.issues.length > 0 && (
                              <ul className="m-0 pl-[18px] text-[13px] text-ink-2 leading-relaxed">
                                {row.issues.map((i, k) => (
                                  <li key={k}>
                                    <code className="text-bad">{i.path}</code>: {i.message}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {row.examId && (
                              <Link to={`/teacher/exams/${row.examId}`} className="text-[13px] font-semibold">
                                Xem đề đang có ›
                              </Link>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted">{`${info} · Sẵn sàng tải lên`}</span>
                        )}
                      </div>
                      {row.state === "done" && (
                        <Link to={`/teacher/exams/${row.examId}`} className="text-[13px] font-semibold min-h-11 flex items-center">
                          Xem trước ›
                        </Link>
                      )}
                    </li>
                  );
                })}
                {errors.map((er) => (
                  <li key={er.name} data-state="invalid" className="flex items-start gap-3.5 px-[18px] py-3.5 border-b border-line-soft last:border-b-0">
                    <Dot tone="bad">!</Dot>
                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      <span className="text-sm font-semibold">{`${er.name} · không nhập được`}</span>
                      <ul className="m-0 pl-[18px] text-[13px] text-ink-2 leading-relaxed">
                        {er.issues.map((i, k) => (
                          <li key={k}>
                            {i.path && <code className="text-bad">{i.path}</code>}
                            {i.path ? ": " : ""}
                            {i.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ul>

              {bundles.length > 0 && (
                <div className="px-[18px] py-3.5 border-t border-line-soft flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    disabled={uploading || pending.length === 0}
                    onClick={() => void upload()}
                    className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
                  >
                    {uploading ? "Đang tải lên…" : `Tải lên ${pending.length} đề`}
                  </button>
                  {errors.length > 0 && <span className="text-xs text-muted">Các đề bị lỗi sẽ được bỏ qua.</span>}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="flex-[1_1_280px] max-w-[340px] flex flex-col gap-3.5">
          <section className="bg-white rounded-xl p-4 flex flex-col gap-2.5">
            <h2 className="m-0 text-sm text-navy">Từ LaTeX trên máy thầy</h2>
            <span className="text-[13px] text-muted leading-normal">
              Chuyển thư mục <code>dethi</code> thành bundle rồi đẩy thẳng lên, không cần nén zip:
            </span>
            <pre className="m-0 bg-code-bg text-code-ink rounded-lg p-3 text-xs leading-relaxed whitespace-pre-wrap">
              {`node ttc.mjs convert ./21-de-hsa -o out --prefix hsa21\nnode ttc.mjs push out --api ${typeof window !== "undefined" ? window.location.origin : ""}`}
            </pre>
          </section>
          <section className="bg-white rounded-xl p-4 flex flex-col gap-2.5">
            <h2 className="m-0 text-sm text-navy">Cho AI tự đăng đề</h2>
            <span className="text-[13px] text-muted leading-normal">
              AI đọc định dạng đề chuẩn rồi gọi API bằng khoá riêng. Đề của AI cũng chỉ vào nháp.
            </span>
            <a href="/api/v1/format/schema" target="_blank" rel="noreferrer" className="text-[13px] font-semibold min-h-8 flex items-center">
              Định dạng ttc-exam/v1 (JSON Schema) ›
            </a>
            <Link to="/teacher/api-keys" className="text-[13px] font-semibold min-h-8 flex items-center">
              Tạo khoá API ›
            </Link>
          </section>
        </aside>
      </div>
    </>
  );
}
