"use client";

import { useEffect, useRef, type RefObject } from "react";

// Every open dialog registers here so that only the one on top answers Escape.
// Without this, Escape in the agent setup flow would also close the settings
// modal underneath it.
const openDialogs: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Options {
  /** Whether the dialog is currently open. Defaults to true for components that mount only while open. */
  active?: boolean;
  /** Called when Escape is pressed and this is the topmost dialog. Omit when the dialog handles Escape itself. */
  onClose?: () => void;
}

/**
 * Shared keyboard behaviour for modal dialogs and sheets:
 *  - moves focus into the dialog when it opens and back to the trigger when it closes,
 *  - keeps Tab inside the dialog,
 *  - closes on Escape, topmost dialog only.
 *
 * Attach the returned ref to the dialog's root element and give that element
 * `role="dialog"`, `aria-modal="true"`, a label, and `tabIndex={-1}`.
 */
export function useModalBehavior<T extends HTMLElement = HTMLDivElement>({ active = true, onClose }: Options = {}): RefObject<T | null> {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    const id = Symbol("dialog");
    openDialogs.push(id);
    const previouslyFocused = document.activeElement as HTMLElement | null;

    // Leave focus alone when something inside (an autoFocus field) already has it.
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (openDialogs[openDialogs.length - 1] !== id) return;
      if (!onCloseRef.current) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);

    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !el) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      if (items.length === 0) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el?.addEventListener("keydown", onTab);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      el?.removeEventListener("keydown", onTab);
      const at = openDialogs.indexOf(id);
      if (at !== -1) openDialogs.splice(at, 1);
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus({ preventScroll: true });
    };
  }, [active]);

  return ref;
}
