import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { CLASS_GRADES, GRADE_LABELS, type ClassGrade, type ClassSummary } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { formatAvg10, teacherError } from "../../lib/teacher-errors";

export const CLASSES_KEY = ["classes"] as const;

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-col">
      <b className="text-lg">{value}</b>
      <span className="text-xs">{label}</span>
    </span>
  );
}

function ClassCard({ c }: { c: ClassSummary }) {
  const archived = !!c.archivedAt;
  return (
    <Link
      to={`/teacher/classes/${c.id}`}
      className={`bg-white rounded-[14px] p-[18px] flex flex-col gap-3 shadow-[0_1px_2px_rgba(7,59,82,0.08)] ${archived ? "text-muted hover:text-muted" : "text-ink hover:text-ink"}`}
    >
      <div className="flex justify-between items-start gap-2">
        <span className={`text-[17px] font-bold ${archived ? "" : "text-navy"}`}>{c.name}</span>
        {archived ? (
          <span className="text-xs font-bold bg-chip rounded-md px-2 py-[3px] whitespace-nowrap">Lưu trữ</span>
        ) : (
          c.pendingCount > 0 && (
            <span className="text-xs font-bold text-warn-ink bg-warn-bg rounded-md px-2 py-[3px] whitespace-nowrap">{c.pendingCount} chờ duyệt</span>
          )
        )}
      </div>
      <span className="text-[13px] text-muted">
        Mã lớp: <b className={`tracking-[0.05em] ${archived ? "" : "text-ink"}`}>{c.code}</b>
        {archived && " · đã khoá đăng ký"}
        {c.grade && ` · ${GRADE_LABELS[c.grade]}`}
      </span>
      <div className="grid grid-cols-3 gap-2 border-t border-line-soft pt-3 text-ink">
        <Stat value={String(c.studentCount)} label="học sinh" />
        <Stat value={String(c.openAssignments)} label="bài đang mở" />
        <Stat value={formatAvg10(c.avg10)} label="điểm TB" />
      </div>
    </Link>
  );
}

/** Lớp & học sinh (GvLopHoc.dc.html). */
export default function Classes() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [selfRegister, setSelfRegister] = useState(true);
  const [grade, setGrade] = useState<ClassGrade | "">("");
  const list = useQuery({ queryKey: CLASSES_KEY, queryFn: () => api<ClassSummary[]>("/classes") });

  const create = useMutation({
    mutationFn: (b: { name: string; code: string; selfRegister: boolean; grade: ClassGrade | null }) => api<ClassSummary>("/classes", { method: "POST", json: b }),
    onSuccess: () => {
      setName("");
      setCode("");
      setSelfRegister(true);
      setGrade("");
      qc.invalidateQueries({ queryKey: CLASSES_KEY });
      qc.invalidateQueries({ queryKey: ["teacher-overview"] });
    },
  });

  const items = list.data ?? [];
  const live = items.filter((c) => !c.archivedAt);
  const students = live.reduce((s, c) => s + c.studentCount, 0);
  const canCreate = name.trim() !== "" && code.trim() !== "" && !create.isPending;

  return (
    <>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] text-navy">Lớp & học sinh</h1>
          <span className="text-sm text-muted">{`${live.length} lớp đang mở · ${students} học sinh đang học`}</span>
        </div>
        <a
          href="#tao-lop"
          className="min-h-11 px-[18px] rounded-[10px] bg-blue text-white text-sm font-semibold inline-flex items-center hover:text-white"
        >
          + Tạo lớp
        </a>
      </div>

      {list.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {list.isError && <ErrorBox>Không tải được danh sách lớp. {teacherError(list.error)}</ErrorBox>}
      {list.data && items.length === 0 && <span className="text-sm text-muted">Chưa có lớp nào. Hãy tạo lớp đầu tiên ở bên dưới.</span>}
      <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        {items.map((c) => (
          <ClassCard key={c.id} c={c} />
        ))}
      </div>

      <section id="tao-lop" className="bg-white rounded-[14px] p-5 flex flex-col gap-3.5 max-w-[560px] border-2 border-dashed border-[#8FB3C7]">
        <h2 className="m-0 text-base text-navy">Tạo lớp mới</h2>
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canCreate) create.mutate({ name: name.trim(), code: code.trim().toUpperCase(), selfRegister, grade: grade || null });
          }}
        >
          <div className="flex gap-3 flex-wrap">
            <label className="flex-[2_1_220px] flex flex-col gap-1.5 text-[13px] font-semibold">
              Tên lớp
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-[42px] border border-border rounded-lg px-3 text-sm font-normal"
              />
            </label>
            <label className="flex-[1_1_140px] flex flex-col gap-1.5 text-[13px] font-semibold">
              Mã lớp
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="h-[42px] border border-border rounded-lg px-3 text-sm font-semibold tracking-[0.05em]"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold min-w-0">
            Khối
            <select value={grade} onChange={(e) => setGrade(e.target.value as ClassGrade | "")} className="h-[42px] border border-border rounded-lg px-2 text-sm font-normal max-w-full min-w-0">
              <option value="">Chưa chọn</option>
              {CLASS_GRADES.map((g) => (
                <option key={g} value={g}>{GRADE_LABELS[g]}</option>
              ))}
            </select>
          </label>
          <label className="flex gap-2.5 items-center text-sm">
            <input type="checkbox" checked={selfRegister} onChange={(e) => setSelfRegister(e.target.checked)} className="w-[18px] h-[18px]" />
            Cho học sinh tự đăng ký bằng mã lớp (thầy duyệt)
          </label>
          {create.isError && <ErrorBox>{teacherError(create.error)}</ErrorBox>}
          <button
            type="submit"
            disabled={!canCreate}
            className="self-start min-h-[42px] px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
          >
            Tạo lớp
          </button>
        </form>
      </section>
    </>
  );
}
