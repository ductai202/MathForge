import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

/**
 * Hộp thoại có focus: đặt focus ban đầu, Tab/Shift+Tab xoay vòng trong hộp, Escape đóng,
 * trả focus về phần tử đã mở hộp. Trả ref gắn vào phần tử hộp thoại.
 * `initialFocus` là ref của phần tử nhận focus đầu tiên (mặc định phần tử đầu tiên bấm được).
 */
export function useDialogFocus<T extends HTMLElement>(onClose: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const ref = useRef<T>(null);
  // onClose qua ref: parent render lại (callback mới mỗi lần) không được kéo focus đi chỗ khác.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = () => [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !el.hasAttribute("disabled"));
    (initialFocus?.current ?? items()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onCloseRef.current();
      if (e.key !== "Tab") return;
      const list = items();
      if (list.length === 0) return e.preventDefault();
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement;
      if (!ref.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}
