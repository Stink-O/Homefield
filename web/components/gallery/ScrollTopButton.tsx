"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronUp } from "lucide-react";

export default function ScrollTopButton({ show }: { show: boolean }) {
  const scrollToTop = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="scroll-top"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="fixed top-[70px] left-1/2 -translate-x-1/2 z-[150]"
        >
          {/* A still accent outline. The spinning gradient this used to have
              kept repainting for as long as the button was on screen. */}
          <button
            onClick={scrollToTop}
            className="bg-surface-elevated flex items-center justify-center rounded-lg w-10 h-10 max-sm:w-11 max-sm:h-11 border border-accent/60 text-[var(--accent)] hover:border-accent hover:text-[var(--accent-hover)] transition-colors"
            aria-label="Scroll to top"
          >
            <ChevronUp size={17} strokeWidth={2.5} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
