import { useCallback, useEffect, useRef, useState } from "react";
import { usePublicConfig } from "../lib/auth";

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null; // lần sau tải lại
      s.remove();
      reject(new Error("turnstile_load_failed"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export const CAPTCHA_WAIT = "Hãy chờ ô xác minh “không phải robot” chạy xong rồi bấm lại.";

/**
 * Trạng thái ô xác minh của một form. `required` false (chưa cấu hình) thì form chạy như thường.
 * Token chỉ dùng được một lần: gọi `reset()` sau mỗi lần gửi thất bại.
 */
export function useTurnstile() {
  const siteKey = usePublicConfig()?.turnstileSiteKey ?? null;
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const reset = useCallback(() => {
    setToken(null);
    setRound((n) => n + 1);
  }, []);
  return { siteKey, required: siteKey !== null, token, setToken, round, reset };
}

export function TurnstileBox({ siteKey, round, setToken }: Pick<ReturnType<typeof useTurnstile>, "siteKey" | "round" | "setToken">) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    loadScript().then(
      () => {
        if (gone || !box.current || !window.turnstile) return;
        widget.current = window.turnstile.render(box.current, {
          sitekey: siteKey,
          size: "flexible",
          callback: (t: string) => setToken(t),
          "expired-callback": () => setToken(null),
          "error-callback": () => setToken(null),
        });
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, setToken]);

  useEffect(() => {
    if (round > 0 && widget.current) window.turnstile?.reset(widget.current);
  }, [round]);

  if (!siteKey) return null;
  return (
    <div>
      <div ref={box} />
      {failed && <span className="text-xs text-bad font-semibold">Không tải được ô xác minh. Kiểm tra mạng rồi tải lại trang.</span>}
    </div>
  );
}
