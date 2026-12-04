"use client";
import { useCallback, useEffect, useState } from "react";

export type ToastType = "success" | "error" | "info";

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  durationMs?: number;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onRemove: (id: string) => void;
}

const ICONS: Record<ToastType, string> = {
  success: "✓",
  error: "✕",
  info: "ℹ",
};

const MIN_DURATION_BY_TYPE: Record<ToastType, number> = {
  success: 4000,
  info: 5500,
  error: 6500,
};

export function computeToastDurationMs(message: string, type: ToastType, explicitMs?: number): number {
  if (typeof explicitMs === "number" && explicitMs > 0) return explicitMs;
  const minMs = MIN_DURATION_BY_TYPE[type] ?? 4500;
  const readingMs = 2500 + Math.ceil((message || "").length * 60);
  return Math.min(12000, Math.max(minMs, readingMs));
}

function Toast({ toast, onRemove }: { toast: ToastItem; onRemove: () => void }) {
  const [visible, setVisible] = useState(true);
  const displayMs = computeToastDurationMs(toast.message, toast.type, toast.durationMs);

  useEffect(() => {
    let removeTimer: ReturnType<typeof setTimeout> | undefined;
    const hideTimer = setTimeout(() => {
      setVisible(false);
      removeTimer = setTimeout(onRemove, 300);
    }, displayMs);
    return () => {
      clearTimeout(hideTimer);
      if (removeTimer) clearTimeout(removeTimer);
    };
  }, [displayMs, onRemove]);

  return (
    <div
      className={`toast toast-${toast.type}`}
      role={toast.type === "error" ? "alert" : "status"}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(-8px)",
        transition: "opacity 0.3s ease, transform 0.3s ease",
      }}
    >
      <span className="toast-icon">{ICONS[toast.type]}</span>
      <span className="toast-message">{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={() => {
          setVisible(false);
          setTimeout(onRemove, 180);
        }}
      >
        ✕
      </button>
    </div>
  );
}

export function ToastContainer({ toasts, onRemove }: ToastContainerProps) {
  return (
    <div className="toast-container">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onRemove={() => onRemove(t.id)} />
      ))}
    </div>
  );
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const show = useCallback((message: string, type: ToastType = "info", durationMs?: number) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message, type, durationMs }]);
  }, []);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { toasts, show, remove };
}
