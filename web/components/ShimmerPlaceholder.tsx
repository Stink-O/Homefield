"use client";

import { useState, useEffect, useRef } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import AgentBadge from "./agent/AgentBadge";

interface ShimmerPlaceholderProps {
  prompt: string;
  startedAt?: number;
  failed?: boolean;
  errorMessage?: string;
  generating?: boolean;
  /**
   * Name of the agent that started this generation, or null/undefined when the
   * user started it themselves. Rendered with the same badge the finished card
   * uses, so provenance is readable while the work is still in flight.
   */
  agentLabel?: string | null;
  onCancel?: () => void;
  onRetry?: () => void;
}

export default function ShimmerPlaceholder({ prompt, startedAt, failed, errorMessage, generating, agentLabel, onCancel, onRetry }: ShimmerPlaceholderProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const showElapsed = typeof window !== "undefined" && localStorage.getItem("showElapsedTime") === "true";
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (failed) return;
    // If the parent provides explicit generating state (e.g. from Replicate queue status), use it directly
    if (generating !== undefined) {
      // Syncing with an external signal (Replicate queue status) — intentional.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsGenerating(generating);
      return;
    }
    const elapsedMs = Date.now() - (startedAt ?? Date.now());
    const remaining = Math.max(0, 2500 - elapsedMs);
    if (remaining === 0) {
       
      setIsGenerating(true);
      return;
    }
    const timeout = setTimeout(() => {
      setIsGenerating(true);
    }, remaining);
    return () => clearTimeout(timeout);
  }, [startedAt, failed, generating]);

  useEffect(() => {
    if (!showElapsed || failed) return;
    // Seed the elapsed counter immediately so the badge doesn't show 0s for a second.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setElapsed(Math.floor((Date.now() - (startedAt ?? Date.now())) / 1000));
    intervalRef.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - (startedAt ?? Date.now())) / 1000));
    }, 1000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [showElapsed, startedAt, failed]);

  if (failed) {
    return (
      <div className="relative w-full h-full overflow-hidden bg-red-500/[0.06]">
        <div className="absolute inset-0 ring-1 ring-inset ring-red-500/20" />
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 gap-2">
          <AlertCircle size={18} className="text-red-400 shrink-0" />
          <p
            className="text-center text-xs text-text-primary/90 line-clamp-3 max-w-[85%]"
            title={errorMessage || undefined}
          >
            {errorMessage || "Generation failed"}
          </p>
          <div className="mt-1 flex items-center gap-2">
            {onRetry && (
              <button
                onClick={onRetry}
                className="tap-target flex items-center justify-center gap-1.5 rounded-lg bg-[var(--chrome-surface-hover)] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-[var(--chrome-border-strong)]"
              >
                <RefreshCw size={12} />
                Retry
              </button>
            )}
            {onCancel && (
              <button
                onClick={onCancel}
                className="tap-target flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-[var(--chrome-surface)] hover:text-text-primary"
              >
                <X size={12} />
                Dismiss
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="@container relative w-full h-full overflow-hidden">
      {/* Shimmer sweep */}
      <div className="shimmer absolute inset-0" />

      {/* Accent border. Static: the shimmer sweep already says work is happening. */}
      <div className="absolute inset-0 ring-1 ring-inset ring-accent/30" />

      {/* Prompt label */}
      <div className="absolute inset-0 flex items-center justify-center p-4">
        <p className="text-center text-xs text-text-secondary/80 line-clamp-2 max-w-[80%]">
          {prompt}
        </p>
      </div>

      {/* State indicator + cancel, led by the agent badge when one applies.
          Bounded by left-3/right-3 rather than centred on the card's midpoint so
          the badge can never push the row past the card edge; with no badge the
          row still centres exactly as before. */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-center gap-1.5">
        {/* Provenance while the work is still in flight. Same component, same
            `onImage`/`compactLabel` treatment and the same leading position in
            the bottom-line cluster that ImageCard gives it, so the badge reads
            as the same object before and after the image lands. */}
        {agentLabel && <AgentBadge label={agentLabel} onImage compactLabel className="min-w-0 shrink" />}
        <span
          className={`text-[10px] font-mono ${
            isGenerating ? "text-green-400/90" : "text-text-secondary/80"
          }`}
        >
          {isGenerating ? "Generating..." : "Preparing..."}
        </span>
        {showElapsed && (
          <span className="hidden [@container(min-width:140px)]:inline text-[10px] font-mono text-text-secondary/75">
            {elapsed}s
          </span>
        )}
        {onCancel && (
          <button
            onClick={onCancel}
            title="Cancel"
            aria-label="Cancel generation"
            className="tap-target -my-2 ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-secondary/75 transition-colors hover:text-text-secondary"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  );
}
