"use client";

export default function GalleryEmptyState({ loading }: { loading: boolean }) {
  if (loading) {
    return (
      <div role="status" aria-label="Loading your images" className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="shimmer aspect-[4/3]" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-5 px-4">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--chrome-surface)]">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-text-secondary/75"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      </div>
      <div className="text-center space-y-1.5">
        <p className="text-sm font-medium text-text-secondary/88">No images yet</p>
        <p className="text-xs text-text-secondary/75 max-w-[220px] leading-relaxed">
          Enter a prompt below and hit Generate to create your first image.
        </p>
      </div>
    </div>
  );
}
