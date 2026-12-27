import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker } from "react-router";
import type { TeacherSettings, TeacherSettingsInput } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api, ApiError } from "../../lib/api";
import { ME_KEY } from "../../lib/auth";
import { teacherError } from "../../lib/teacher-errors";

export const SETTINGS_KEY = ["teacher-settings"] as const;

export function useTeacherSettings() {
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api<TeacherSettings>("/teacher/settings"),
    staleTime: 5 * 60_000,
  });
}

const MAX_LOGO = 1024 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const BAD_LOGO = "Logo phải là ảnh PNG, JPG hoặc WebP";
const INPUT = "h-[42px] border border-border rounded-lg px-3 text-sm font-normal bg-white";
const LABEL = "flex flex-col gap-1.5 text-[13px] font-semibold";
const CARD = "bg-white rounded-[14px] p-5 flex flex-col gap-3.5";

type Form = {
  displayName: string;
  title: string;
  body: string;
  zaloUrl: string;
  facebookUrl: string;
  shuffle: boolean;
  shuffleChoices: boolean;
  revealAfterDue: boolean;
  autoApprove: boolean;
};

const fromSettings = (s: TeacherSettings): Form => ({
  displayName: s.displayName,
  title: s.cta.title,
  body: s.cta.body,
  zaloUrl: s.cta.zaloUrl ?? "",
  facebookUrl: s.cta.facebookUrl ?? "",
  shuffle: s.defaults.shuffle,
  shuffleChoices: s.defaults.shuffleChoices,
  revealAfterDue: s.defaults.revealAfterDue,
  autoApprove: s.defaults.autoApprove,
});

const sameForm = (a: Form, b: Form) => (Object.keys(a) as (keyof Form)[]).every((k) => a[k] === b[k]);

function logoUploadError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 413 || e.code === "too_large") return "Logo tối đa 1 MB";
    if (e.status === 415 || e.code === "unsupported_type" || e.code === "invalid_logo") return BAD_LOGO;
  }
  return "Không tải được logo lên. Thử lại sau.";
}

function saveError(e: unknown): string {
  if (e instanceof ApiError && e.code === "invalid_url") return "Link không hợp lệ. Nhập địa chỉ bắt đầu bằng http:// hoặc https://.";
  if (e instanceof ApiError && e.code === "invalid_logo") return BAD_LOGO;
  return teacherError(e);
}

/** Cài đặt (GvCaiDat.dc.html). */
export default function Settings() {
  const qc = useQueryClient();
  const settings = useTeacherSettings();
  const data = settings.data;
  const [form, setForm] = useState<Form | null>(null);
  const [logo, setLogo] = useState<{ id: string; url: string } | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Dữ liệu máy chủ đổi (refetch nền): chỉ nạp lại form khi người dùng chưa sửa gì, kẻo mất chữ đang gõ.
  const baseRef = useRef<Form | null>(null);
  useEffect(() => {
    if (!data) return;
    const next = fromSettings(data);
    const prev = baseRef.current;
    setForm((cur) => (cur === null || prev === null || sameForm(cur, prev) ? next : cur));
    baseRef.current = next;
  }, [data]);

  const upload = useMutation({
    mutationFn: (f: File) => api<{ id: string; url: string }>("/assets", { method: "PUT", body: f, headers: { "Content-Type": f.type } }),
    onSuccess: (r) => {
      setLogo({ id: r.id, url: r.url });
      setSaved(false);
    },
    onError: (e) => setLogoError(logoUploadError(e)),
  });

  const save = useMutation({
    mutationFn: () => {
      const f = form!;
      const body: TeacherSettingsInput = {
        displayName: f.displayName.trim(),
        ...(logo ? { logoAssetId: logo.id } : {}),
        cta: { title: f.title, body: f.body, zaloUrl: f.zaloUrl.trim() || null, facebookUrl: f.facebookUrl.trim() || null },
        defaults: { shuffle: f.shuffle, shuffleChoices: f.shuffleChoices, revealAfterDue: f.revealAfterDue, autoApprove: f.autoApprove },
      };
      return api<TeacherSettings>("/teacher/settings", { method: "PUT", json: body });
    },
    onSuccess: (r) => {
      qc.setQueryData(SETTINGS_KEY, r);
      setForm(fromSettings(r));
      setLogo(null);
      setSaved(true);
      qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      qc.invalidateQueries({ queryKey: ME_KEY });
    },
  });

  const base = data ? fromSettings(data) : null;
  const dirty = !!form && !!base && (logo !== null || (Object.keys(base) as (keyof Form)[]).some((k) => form[k] !== base[k]));

  // Cảnh báo khi rời trang có thay đổi chưa lưu: đóng tab và điều hướng trong ứng dụng.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
  const blocker = useBlocker(dirty && !save.isPending);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  if (settings.isPending) return <p className="text-muted text-sm">Đang tải…</p>;
  if (settings.error || !data || !form) {
    return (
      <>
        <h1 className="m-0 text-[26px] text-navy">Cài đặt</h1>
        <ErrorBox>{`Không tải được cài đặt. ${teacherError(settings.error)}`}</ErrorBox>
        <div>
          <button type="button" onClick={() => settings.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
            Thử lại
          </button>
        </div>
      </>
    );
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm({ ...form, [k]: v });
    setSaved(false);
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setLogoError(null);
    if (fileRef.current) fileRef.current.value = "";
    if (f.size > MAX_LOGO) return setLogoError("Logo tối đa 1 MB");
    if (!LOGO_TYPES.includes(f.type)) return setLogoError(BAD_LOGO);
    upload.mutate(f);
  };

  const cancel = () => {
    setForm(fromSettings(data));
    setLogo(null);
    setLogoError(null);
    setSaved(false);
    save.reset();
  };

  const canSave = dirty && !save.isPending && !upload.isPending && form.displayName.trim().length > 0;
  const check = (k: "shuffle" | "shuffleChoices" | "revealAfterDue" | "autoApprove", label: string) => (
    <label className="flex gap-2.5 items-center min-h-6">
      <input type="checkbox" checked={form[k]} onChange={(e) => set(k, e.target.checked)} className="w-[18px] h-[18px]" />
      {label}
    </label>
  );

  return (
    <div className="flex flex-col gap-[18px] max-w-[860px]">
      <h1 className="m-0 text-[26px] text-navy">Cài đặt</h1>
      <form
        className="flex flex-col gap-[18px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save.mutate();
        }}
      >
        <section className={CARD} aria-label="Hồ sơ giáo viên">
          <h2 className="m-0 text-base text-navy">Hồ sơ giáo viên</h2>
          <div className="flex gap-[18px] items-center flex-wrap">
            <img
              src={logo?.url ?? data.logoUrl ?? "/logo-ttc.png"}
              alt="Logo hiện tại"
              className="w-16 h-16 object-contain border border-border rounded-xl p-1.5 box-border"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={upload.isPending}
              className="min-h-11 px-3.5 rounded-lg border border-[#C3D2DA] bg-white text-navy text-[13px] font-semibold disabled:opacity-60"
            >
              {upload.isPending ? "Đang tải lên…" : "Đổi logo"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="Chọn ảnh logo"
              className="hidden"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            {logoError && (
              <span role="alert" className="text-[13px] text-bad">
                {logoError}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className={LABEL}>
              Tên hiển thị
              <input value={form.displayName} maxLength={60} onChange={(e) => set("displayName", e.target.value)} className={INPUT} />
            </label>
            <label className={LABEL}>
              Tên đăng nhập
              <input value={data.username} readOnly className={`${INPUT} bg-bg text-muted`} />
            </label>
          </div>
          <Link to="/change-password" className="text-sm font-semibold text-blue no-underline min-h-6">
            Đổi mật khẩu ›
          </Link>
        </section>

        <section className={CARD} aria-label="Kêu gọi tư vấn cho khách">
          <div className="flex flex-col gap-1">
            <h2 className="m-0 text-base text-navy">Kêu gọi tư vấn cho khách</h2>
            <span className="text-[13px] text-muted">Hiện ở màn kết quả của khách và khi link đã dùng</span>
          </div>
          <label className={LABEL}>
            Tiêu đề
            <input value={form.title} maxLength={120} onChange={(e) => set("title", e.target.value)} className={INPUT} />
          </label>
          <label className={LABEL}>
            Nội dung
            <textarea
              rows={2}
              value={form.body}
              maxLength={500}
              onChange={(e) => set("body", e.target.value)}
              className="border border-border rounded-lg px-3 py-2.5 text-sm font-normal bg-white resize-y"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={LABEL}>
              Link Zalo
              <input value={form.zaloUrl} inputMode="url" onChange={(e) => set("zaloUrl", e.target.value)} className={INPUT} />
            </label>
            <label className={LABEL}>
              Link Facebook
              <input value={form.facebookUrl} inputMode="url" onChange={(e) => set("facebookUrl", e.target.value)} className={INPUT} />
            </label>
          </div>
        </section>

        <Link
          to="/teacher/settings/ai"
          className={`${CARD} !gap-1 no-underline text-ink hover:text-ink min-h-11 justify-center`}
          aria-label="AI chấm bài"
        >
          <span className="text-base font-bold text-navy">AI chấm bài ›</span>
          <span className="text-[13px] text-muted">Chọn nhà cung cấp, thêm API key. AI chỉ chạy khi thầy bấm.</span>
        </Link>

        <section className={`${CARD} !gap-3 text-sm`} aria-label="Mặc định khi giao đề">
          <h2 className="m-0 text-base text-navy">Mặc định khi giao đề</h2>
          {check("shuffle", "Trộn thứ tự câu (đề có phần I, II, III chỉ trộn trong từng phần)")}
          {check("shuffleChoices", "Trộn phương án A–D")}
          <p className="m-0 text-[13px] text-muted">Bỏ chọn cả hai để giữ đúng thứ tự của đề gốc (PDF). Áp dụng cho cả đề thi thử trong thư viện, từ lượt làm sau.</p>
          {check("revealAfterDue", "Chỉ hiện lời giải sau hạn nộp")}
          {check("autoApprove", "Cho học sinh tự đăng ký không cần duyệt")}
        </section>

        {save.isError && <ErrorBox>{saveError(save.error)}</ErrorBox>}
        <div className="flex justify-end items-center gap-2.5">
          {saved && !dirty && (
            <span role="status" className="text-sm text-ok font-semibold mr-auto">
              Đã lưu
            </span>
          )}
          <button
            type="button"
            onClick={cancel}
            disabled={!dirty}
            className="min-h-11 px-[18px] rounded-[10px] border border-[#C3D2DA] bg-white text-ink-2 text-sm font-semibold disabled:opacity-60"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="min-h-11 px-[22px] rounded-[10px] border-none bg-blue text-white text-sm font-bold disabled:opacity-60"
          >
            {save.isPending ? "Đang lưu…" : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </div>
  );
}
