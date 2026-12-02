"use client";
import { createPortal } from "react-dom";
import { haptic } from "@/lib/telegram";

interface ConfirmSheetProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmSheet({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  const modalContent = (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
        paddingBottom: "calc(24px + env(safe-area-inset-bottom, 0px))",
        background: "rgba(3, 7, 18, 0.72)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
        animation: "fadeIn 150ms ease",
      }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "380px",
          background: "var(--tg-theme-secondary-bg-color, #0d1527)",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: "20px",
          padding: "22px 20px 20px",
          boxShadow: "0 20px 60px rgba(0, 0, 0, 0.65)",
          animation: "scaleIn 180ms ease",
        }}
      >
        <h3
          id="confirm-modal-title"
          style={{
            fontSize: "18px",
            fontWeight: 700,
            marginBottom: "8px",
            color: danger ? "var(--tg-theme-destructive-text-color, #ff453a)" : "var(--tg-theme-text-color, #ffffff)",
          }}
        >
          {title}
        </h3>
        <p
          style={{
            fontSize: "14px",
            lineHeight: 1.5,
            color: "var(--tg-theme-hint-color, #94a3b8)",
            marginBottom: "22px",
          }}
        >
          {message}
        </p>
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ flex: 1 }}
            onClick={() => {
              haptic("light");
              onCancel();
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            style={{ flex: 1 }}
            onClick={() => {
              haptic(danger ? "error" : "success");
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
