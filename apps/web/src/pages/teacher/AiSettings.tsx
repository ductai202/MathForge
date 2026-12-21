import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { AI_PROVIDERS, AI_PROVIDER_LABELS, DEFAULT_AI_MODELS, type AiProvider, type AiSettingsView } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api, ApiError } from "../../lib/api";
import { AI_SETTINGS_KEY } from "../../lib/essays";
import { teacherError } from "../../lib/teacher-errors";

type TestResult = { ok: true } | { ok: false; error: { code: string; message: string } };
type Provider = AiSettingsView["providers"][number];

const FIELD = "min-h-11 min-w-0 border border-border rounded-[10px] px-3 text-sm bg-white disabled:opacity-60 disabled:bg-bg";
const BTN = "min-h-11 px-4 rounded-[10px] text-sm font-semibold disabled:opacity-60";

/**
 * Một thẻ nhà cung cấp. Ô key chỉ nằm trong state của thẻ này: gõ xong, lưu xong là xoá,
 * không bao giờ đưa vào query cache, localStorage hay log.
 */
function ProviderCard({ p, s, locked, onSettings }: { p: AiProvider; s: AiSettingsView; locked: boolean; onSettings: (v: AiSettingsView) => void }) {
  const info: Provider = s.providers.find((x) => x.provider === p) ?? { provider: p, hasKey: false, last4: null, model: null };
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(info.model ?? DEFAULT_AI_MODELS[p] ?? "");
  const [test, setTest] = useState<TestResult | null>(null);
  const selected = s.provider === p;

  const select = useMutation({
    mutationFn: () => api<AiSettingsView>("/teacher/ai", { method: "PUT", json: { enabled: s.enabled, provider: p } }),
    onSuccess: onSettings,
  });
  const save = useMutation({
    mutationFn: (body: { apiKey?: string; model: string | null }) => api<AiSettingsView>(`/teacher/ai/providers/${p}`, { method: "PUT", json: body }),
    onSuccess: (v) => {
      setApiKey("");
      setTest(null);
      onSettings(v);
    },
  });
  const remove = useMutation({
    mutationFn: () => api<AiSettingsView>(`/teacher/ai/providers/${p}/key`, { method: "DELETE" }),
    onSuccess: (v) => {
      setApiKey("");
      setTest(null);
      onSettings(v);
    },
  });
  const ping = useMutation({
    mutationFn: () => api<TestResult>(`/teacher/ai/providers/${p}/test`, { method: "POST" }),
    onSuccess: setTest,
  });

  const typed = apiKey.trim();
  const modelChanged = model.trim() !== (info.model ?? DEFAULT_AI_MODELS[p] ?? "");
  const canSave = !locked && !save.isPending && (typed !== "" || modelChanged);
  const err = select.error ?? save.error ?? remove.error ?? ping.error;
  const name = AI_PROVIDER_LABELS[p];

  return (
    <section aria-label={name} className={`bg-white border-2 rounded-xl p-4 flex flex-col gap-2.5 min-w-0 ${selected ? "border-blue" : "border-line"}`}>
      <label className="flex items-center gap-2.5 min-h-11 text-base font-bold text-navy">
        <input
          type="radio"
          name="ai"
          checked={selected}
          disabled={locked || select.isPending}
          onChange={() => select.mutate()}
          className="w-[18px] h-[18px] accent-blue"
        />
        {name}
      </label>
      <label className="text-[13px] text-muted flex flex-col gap-1">
        API key
        <input
          type="password"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={apiKey}
          disabled={locked}
          placeholder={info.hasKey ? `Đã lưu · •••• ${info.last4 ?? ""}` : "Chưa có key"}
          onChange={(e) => setApiKey(e.target.value)}
          className={FIELD}
        />
      </label>
      <label className="text-[13px] text-muted flex flex-col gap-1">
        Model
        <input value={model} disabled={locked} maxLength={100} spellCheck={false} onChange={(e) => setModel(e.target.value)} className={FIELD} />
      </label>
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          disabled={!canSave}
          onClick={() => save.mutate({ ...(typed !== "" ? { apiKey: typed } : {}), model: model.trim() === "" ? null : model.trim() })}
          className={`${BTN} border-none bg-navy text-white`}
        >
          {save.isPending ? "Đang lưu…" : "Lưu key"}
        </button>
        <button type="button" disabled={locked || !info.hasKey || ping.isPending} onClick={() => ping.mutate()} className={`${BTN} border border-border bg-white text-navy`}>
          {ping.isPending ? "Đang thử…" : "Thử kết nối"}
        </button>
        {info.hasKey && (
          <button type="button" disabled={locked || remove.isPending} onClick={() => remove.mutate()} className={`${BTN} border border-border bg-white text-bad`}>
            Xoá key
          </button>
        )}
      </div>
      {test?.ok === true && (
        <p role="status" className="m-0 text-[13px] text-ok font-semibold">
          Kết nối được.
        </p>
      )}
      {test?.ok === false && (
        <p role="alert" className="m-0 text-[13px] text-bad break-words">
          {test.error.message}
        </p>
      )}
      {err != null && <ErrorBox>{teacherError(err)}</ErrorBox>}
    </section>
  );
}

/** AI chấm bài: bật/tắt, chọn nhà cung cấp, nhập key (GvCaiDatAI). */
export default function AiSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: AI_SETTINGS_KEY, queryFn: () => api<AiSettingsView>("/teacher/ai"), gcTime: 0 });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => {
      // Bật mà chưa chọn nhà cung cấp: dùng nhà cung cấp đầu tiên đã có key.
      const provider = q.data?.provider ?? q.data?.providers.find((x) => x.hasKey)?.provider ?? null;
      if (enabled && !provider) return Promise.reject(new ApiError(409, "no_key"));
      return api<AiSettingsView>("/teacher/ai", { method: "PUT", json: { enabled, provider } });
    },
    onSuccess: (v) => qc.setQueryData(AI_SETTINGS_KEY, v),
  });
  const s = q.data;
  const locked = s ? !s.configured : true;

  return (
    <div className="flex flex-col gap-[18px] max-w-[1100px] min-w-0">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">AI chấm bài</h1>
        <span className="text-sm text-muted">Chọn nhà cung cấp và thêm API key</span>
        <Link to="/teacher/settings" className="text-[13px] font-semibold min-h-11 inline-flex items-center">‹ Cài đặt</Link>
      </div>
      {q.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {q.isError && (
        <>
          <ErrorBox>{`Không tải được cài đặt AI. ${teacherError(q.error)}`}</ErrorBox>
          <div>
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
              Thử lại
            </button>
          </div>
        </>
      )}
      {s && (
        <>
          {!s.configured && (
            <div role="alert" className="bg-warn-bg text-warn-ink rounded-xl px-4 py-3 text-[13px] leading-relaxed">
              Máy chủ chưa cài AI_KEYS_SECRET nên chưa lưu được key. Thầy vẫn chấm tay được.
            </div>
          )}
          <div className="bg-white rounded-xl p-4 shadow-[0_1px_2px_rgba(7,59,82,0.08)]">
            <label className="flex items-center justify-between gap-4 min-h-11">
              <span className="flex flex-col gap-0.5 min-w-0">
                <span className="text-base font-bold text-navy">Cho phép AI hỗ trợ chấm</span>
                <span className="text-[13px] text-muted">Tắt thì thầy chấm tay. AI không tự chạy, chỉ chạy khi thầy bấm.</span>
              </span>
              <input
                type="checkbox"
                checked={s.enabled}
                disabled={locked || toggle.isPending}
                onChange={(e) => toggle.mutate(e.target.checked)}
                className="w-[22px] h-[22px] accent-blue flex-none"
              />
            </label>
            {toggle.isError && <div className="pt-2"><ErrorBox>{teacherError(toggle.error)}</ErrorBox></div>}
          </div>
          <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))]">
            {AI_PROVIDERS.map((p) => (
              <ProviderCard key={p} p={p} s={s} locked={locked} onSettings={(v) => qc.setQueryData(AI_SETTINGS_KEY, v)} />
            ))}
          </div>
          <div className="bg-warn-bg text-warn-ink rounded-xl px-4 py-3 text-[13px] leading-relaxed">
            Key được mã hoá khi lưu và không hiện lại. Tiền gọi AI tính vào tài khoản của thầy ở nhà cung cấp. Chỉ gửi bài làm, đề và thang chấm.
          </div>
        </>
      )}
    </div>
  );
}
