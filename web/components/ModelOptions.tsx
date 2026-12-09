"use client";

import { Brain, SquareDashed } from "lucide-react";
import Tooltip from "./Tooltip";
import { useApp } from "@/contexts/AppContext";
import { THINKING_LEVELS, THINKING_MODELS, TRANSPARENCY_MODELS } from "@/lib/types";

const pill = "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors";
const idle = "text-text-secondary/60 hover:text-text-primary hover:bg-[var(--border)]";

/** Prompt-bar settings that only some models have. Renders nothing otherwise. */
export default function ModelOptions() {
  const { state, dispatch } = useApp();
  const thinks = THINKING_MODELS.has(state.selectedModel);
  const transparency = TRANSPARENCY_MODELS.has(state.selectedModel);
  if (!thinks && !transparency) return null;

  const index = THINKING_LEVELS.findIndex((l) => l.id === state.thinkingLevel);
  const next = THINKING_LEVELS[(index + 1) % THINKING_LEVELS.length];

  return (
    <>
      {thinks && (
        <Tooltip content="How long the model thinks before drawing. Deep helps with complex layouts and text, and is slower.">
          <button
            type="button"
            onClick={() => dispatch({ type: "SET_THINKING_LEVEL", payload: next.id })}
            className={`${pill} ${idle}`}
            aria-label={`Thinking: ${THINKING_LEVELS[index]?.label}. Change to ${next.label}`}
          >
            <Brain size={13} />
            {THINKING_LEVELS[index]?.label}
          </button>
        </Tooltip>
      )}
      {transparency && (
        <Tooltip content="Make the background see-through, for logos, stickers and cut-outs.">
          <button
            type="button"
            onClick={() => dispatch({ type: "TOGGLE_TRANSPARENT_BACKGROUND" })}
            className={`${pill} ${state.transparentBackground ? "bg-accent/15 text-accent" : idle}`}
            aria-pressed={state.transparentBackground}
          >
            <SquareDashed size={13} />
            Transparent
          </button>
        </Tooltip>
      )}
    </>
  );
}
