"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Save, Sparkles, Trash2 } from "lucide-react";

const secondary = "flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-white/[0.09] disabled:opacity-40";

/**
 * What can be done with the arrangement: download the layers, the flattened
 * picture, save it to the gallery, blend it with AI, or delete the split. Pinned
 * to the bottom of the side panel so it never scrolls out of reach.
 */
export default function LayerActions({
  busy,
  notice,
  onZip,
  onPicture,
  onSave,
  onBlend,
  onDelete,
}: {
  /** Which job is running, if any; the buttons wait for it. */
  busy: string | null;
  notice: string;
  onZip: () => void;
  onPicture: () => void;
  onSave: () => void;
  onBlend?: () => void;
  onDelete?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const armedAt = useRef(0);

  // An armed delete disarms itself, so a stray second tap much later cannot destroy the split.
  useEffect(() => {
    if (!confirming) return;
    const id = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(id);
  }, [confirming]);

  return (
    <div className="sticky bottom-0 shrink-0 space-y-2 border-t border-white/[0.07] bg-[#0c0d10] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] short:static">
      {notice && <p role="status" className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-center text-xs text-text-secondary">{notice}</p>}
      <button
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
        disabled={busy !== null}
        onClick={onZip}
      >
        <Download size={15} /> {busy === "zip" ? "Preparing…" : "Download all layers"}
      </button>
      <div className="grid grid-cols-3 gap-2 wide:grid-cols-2">
        <button className={secondary} disabled={busy !== null} onClick={onPicture}>
          <Download size={13} className="shrink-0" /> {busy === "composite" ? "Preparing…" : "Picture"}
        </button>
        <button className={secondary} disabled={busy !== null} onClick={onSave}>
          <Save size={13} className="shrink-0" />
          {busy === "save" ? "Saving…" : (<><span className="wide:hidden">Save</span><span className="hidden wide:inline">Save to gallery</span></>)}
        </button>
        {onBlend && (
          <button
            className={`${secondary} border-accent/25 bg-accent/10 text-accent hover:bg-accent/15 wide:col-span-2`}
            disabled={busy !== null}
            onClick={onBlend}
            title="Sends your arrangement to Nano Banana 3 to match lighting and add shadows"
          >
            <Sparkles size={14} className="shrink-0" />
            <span className="wide:hidden">Blend</span><span className="hidden wide:inline">Blend with AI</span>
          </button>
        )}
      </div>
      {onDelete && (
        <button
          className="flex min-h-9 w-full items-center justify-center gap-2 text-xs text-red-400/80 transition-colors hover:text-red-400 disabled:opacity-50"
          disabled={busy === "delete"}
          onClick={() => {
            if (!confirming) { armedAt.current = Date.now(); setConfirming(true); return; }
            // A fast double-click is one deliberate tap, not a confirmation.
            if (Date.now() - armedAt.current < 600) return;
            setConfirming(false);
            onDelete();
          }}
        >
          <Trash2 size={13} /> {busy === "delete" ? "Deleting…" : confirming ? "Tap again to delete all layers" : "Delete"}
        </button>
      )}
    </div>
  );
}
