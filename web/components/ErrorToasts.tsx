"use client";

import { useState, useCallback } from "react";
import { X } from "lucide-react";
import { randomUUID } from "@/lib/uuid";

export interface ErrorToast {
  id: string;
  message: string;
}

// Transient error toasts that auto-dismiss after 6 seconds.
export function useErrorToasts() {
  const [errorToasts, setErrorToasts] = useState<ErrorToast[]>([]);

  const pushErrorToast = useCallback((message: string) => {
    const id = randomUUID();
    setErrorToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => setErrorToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
  }, []);

  const dismissErrorToast = useCallback((id: string) => {
    setErrorToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { errorToasts, pushErrorToast, dismissErrorToast };
}

interface ErrorToastsProps {
  toasts: ErrorToast[];
  onDismiss: (id: string) => void;
  /** "info" drops the red border for neutral notices such as a completed move. */
  tone?: "error" | "info";
}

// Sits below the header (never over its buttons) and spans the screen on a
// phone so long messages are not squeezed into a narrow column.
export default function ErrorToasts({ toasts, onDismiss, tone = "error" }: ErrorToastsProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className="fixed top-[4.25rem] sm:top-20 left-4 right-4 sm:left-auto z-[300] flex flex-col items-stretch sm:items-end gap-2 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center gap-2 rounded-xl border bg-surface-elevated pl-4 pr-1.5 py-1.5 shadow-lg sm:max-w-sm ${
            tone === "error" ? "border-red-500/40" : "border-[var(--chrome-border-strong)]"
          }`}
        >
          <span className="flex-1 py-1 text-xs text-text-primary leading-snug">{toast.message}</span>
          <button
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss"
            className="tap-target flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary/80 transition-colors hover:bg-[var(--border)] hover:text-text-primary"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
