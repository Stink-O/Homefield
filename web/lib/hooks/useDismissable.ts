"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Closes a popover when the user clicks outside it or presses Escape, and on
 * Escape hands focus back to the trigger (the first button inside `ref`).
 */
export function useDismissable(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onCloseRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      onCloseRef.current();
      ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open]);
}
