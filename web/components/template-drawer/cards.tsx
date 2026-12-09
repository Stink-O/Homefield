"use client";

import { memo, useRef, useState } from "react";
import { Heart, ImageOff, Trash2 } from "lucide-react";
import { type UserTemplate } from "@/lib/storage";
import type { TemplatePrompt } from "./constants";

export function ShimmerCard() {
  return (
    <div className="rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)] overflow-hidden animate-pulse">
      <div className="aspect-[3/2] bg-[var(--chrome-surface-hover)]" />
      <div className="p-3 space-y-2">
        <div className="h-4 bg-[var(--chrome-surface-hover)] rounded w-3/4" />
        <div className="h-3 bg-[var(--chrome-surface)] rounded w-full" />
        <div className="h-3 bg-[var(--chrome-surface)] rounded w-5/6" />
        <div className="h-7 bg-[var(--chrome-surface-hover)] rounded-lg mt-3" />
      </div>
    </div>
  );
}

export const PromptCard = memo(function PromptCard({
  prompt,
  isFavorited,
  onSelect,
  onToggleFavorite,
}: {
  prompt: TemplatePrompt;
  isFavorited: boolean;
  onSelect: (rect: DOMRect) => void;
  onToggleFavorite: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  // Thumbnails are hotlinked and many have died. The prompt is still good, so
  // the card stays put with a placeholder rather than vanishing mid-browse.
  const [imageFailed, setImageFailed] = useState(false);
  const fire = () => { if (btnRef.current) onSelect(btnRef.current.getBoundingClientRect()); };

  return (
    <div
      className="group rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)] overflow-hidden cursor-pointer hover:border-[var(--chrome-border-strong)] hover:bg-[var(--chrome-surface-hover)] transition-colors duration-150"
      style={{ contentVisibility: "auto", containIntrinsicSize: "0 220px" }}
      onClick={fire}
    >
      <div className="relative">
        <div className="aspect-[3/2] bg-black/20 overflow-hidden">
          {prompt.thumbnail && !imageFailed ? (
            <img
              src={prompt.thumbnail}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setImageFailed(true)}
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 text-text-secondary/75">
              <ImageOff size={22} />
              <span className="text-xs">Preview unavailable</span>
            </div>
          )}
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFavorite(); }}
          className={`absolute top-2 right-2 flex items-center justify-center w-7 h-7 max-sm:w-10 max-sm:h-10 rounded-lg transition-colors duration-150 ${
            isFavorited
              ? "bg-red-500/90 text-white"
              : "bg-black/50 text-white/85 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100 hover:text-white hover:bg-black/70"
          }`}
          aria-pressed={isFavorited}
          aria-label={isFavorited ? "Remove from favourites" : "Add to favourites"}
        >
          <Heart size={13} fill={isFavorited ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="p-3 flex flex-col gap-1.5">
        <h3
          className="text-sm font-semibold text-text-primary leading-snug"
          style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
        >
          {prompt.title}
        </h3>
        <p
          className="text-xs text-text-secondary leading-relaxed"
          style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}
        >
          {prompt.description}
        </p>
        <p className="text-[11px] text-text-secondary/80">by {prompt.author}</p>
        <button
          ref={btnRef}
          onClick={(e) => { e.stopPropagation(); fire(); }}
          className="mt-1 w-full rounded-lg border border-accent/30 bg-accent/10 text-accent font-semibold px-3 py-1.5 text-sm hover:bg-accent hover:text-black group-hover:border-accent/50 transition-colors duration-150 max-sm:min-h-10"
        >
          Use Prompt
        </button>
      </div>
    </div>
  );
});

export const MineCard = memo(function MineCard({
  template,
  onSelect,
  onDelete,
  confirmingDelete,
  onConfirmDelete,
  onCancelDelete,
}: {
  template: UserTemplate;
  onSelect: (rect: DOMRect) => void;
  onDelete: () => void;
  confirmingDelete: boolean;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const fire = () => { if (btnRef.current) onSelect(btnRef.current.getBoundingClientRect()); };

  return (
    <div
      className="group rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)] overflow-hidden cursor-pointer hover:border-[var(--chrome-border-strong)] hover:bg-[var(--chrome-surface-hover)] transition-colors duration-150"
      onClick={fire}
    >
      <div className="relative">
        <div
          className="aspect-[3/2] bg-black/20"
          style={{ backgroundImage: `url(${template.thumbnail})`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }}
        />
        {confirmingDelete ? (
          <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-2">
            <p className="text-xs text-white/80 font-medium">Delete this template?</p>
            <div className="flex items-center gap-2">
              <button
                onClick={(e) => { e.stopPropagation(); onConfirmDelete(); }}
                className="rounded-lg bg-red-500 hover:bg-red-400 px-3 py-1.5 text-xs font-semibold text-white transition-colors max-sm:min-h-10"
              >
                Delete
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); onCancelDelete(); }}
                className="rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-semibold text-white transition-colors max-sm:min-h-10"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            className="absolute top-2 right-2 flex items-center justify-center w-7 h-7 max-sm:w-10 max-sm:h-10 rounded-lg bg-black/50 text-white/85 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100 hover:text-red-400 hover:bg-black/70 transition-colors duration-150"
            aria-label="Delete template"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      <div className="p-3 flex flex-col gap-1.5">
        <h3
          className="text-sm font-semibold text-text-primary leading-snug"
          style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
        >
          {template.title}
        </h3>
        {template.description && (
          <p
            className="text-xs text-text-secondary leading-relaxed"
            style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
          >
            {template.description}
          </p>
        )}
        <p className="text-[11px] text-text-secondary/80">{new Date(template.createdAt).toLocaleDateString()}</p>
        <button
          ref={btnRef}
          onClick={(e) => { e.stopPropagation(); fire(); }}
          className="mt-1 w-full rounded-lg border border-accent/30 bg-accent/10 text-accent font-semibold px-3 py-1.5 text-sm hover:bg-accent hover:text-black group-hover:border-accent/50 transition-colors duration-150 max-sm:min-h-10"
        >
          Use Prompt
        </button>
      </div>
    </div>
  );
});
