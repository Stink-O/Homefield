"use client";

import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Trash2 } from "lucide-react";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";

interface DeleteConfirmModalProps {
  open: boolean;
  count?: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DeleteConfirmModal({ open, count = 1, onConfirm, onCancel }: DeleteConfirmModalProps) {
  const dialogRef = useModalBehavior({ active: open, onClose: onCancel });

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm"
            onClick={onCancel}
          />
          <motion.div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-label={`Delete ${count === 1 ? "image" : `${count} images`}`}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            className="fixed inset-0 z-[501] flex items-center justify-center pointer-events-none p-4 outline-none"
          >
            <div className="pointer-events-auto rounded-2xl border border-[var(--border)] bg-surface-elevated p-6 max-w-sm w-full shadow-2xl">
              <div className="flex items-center gap-3 mb-1">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/15">
                  <Trash2 size={16} className="text-red-400" />
                </div>
                <h2 className="text-base font-semibold text-text-primary">
                  Delete {count === 1 ? "image" : `${count} images`}?
                </h2>
              </div>
              <p className="mt-1 mb-5 text-sm text-text-secondary/80 pl-12">
                This cannot be undone.
              </p>
              <div className="flex gap-2 justify-end">
                <button
                  onClick={onCancel}
                  className="rounded-xl px-4 py-2 text-sm font-medium text-text-secondary bg-[var(--border)] hover:text-text-primary transition-colors max-sm:min-h-11"
                >
                  Cancel
                </button>
                <button
                  onClick={onConfirm}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-white bg-red-500 hover:bg-red-600 transition-colors max-sm:min-h-11"
                >
                  Delete
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}
