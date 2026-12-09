"use client";

import { ArrowDown, ArrowUp, Download, Eye, EyeOff } from "lucide-react";
import { FULL_CROP, type Crop } from "@/lib/layers";
import type { StudioLayer } from "./layerCanvas";

/** The layer's visible content, trimmed and fitted to a square, so a small object is still recognisable. */
function Thumb({ layer, crop, className }: { layer: StudioLayer; crop: Crop; className: string }) {
  const cw = crop.x1 - crop.x0;
  const ch = crop.y1 - crop.y0;
  const aspect = (cw * layer.width) / (ch * layer.height);
  const box = aspect >= 1 ? { width: "100%", height: `${100 / aspect}%` } : { width: `${100 * aspect}%`, height: "100%" };
  return (
    <span className={`checkerboard relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${className}`}>
      <span className="relative block overflow-hidden" style={box}>
        <img
          src={layer.thumbnailUrl}
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={{ width: `${100 / cw}%`, left: `${(-crop.x0 / cw) * 100}%`, top: `${(-crop.y0 / ch) * 100}%` }}
        />
      </span>
    </span>
  );
}

const icon = "flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary disabled:opacity-25 disabled:hover:bg-transparent";

/**
 * The layer list, top layer first. A vertical list with inline actions on a
 * wide screen; on a phone a swipeable strip of thumbnails, with the chosen
 * layer's actions in a bar beneath it.
 */
export default function LayerList({
  layers,
  trims,
  selected,
  busy,
  onSelect,
  onToggle,
  onMove,
  onDownload,
}: {
  layers: StudioLayer[];
  /** Where each layer's visible content lies, as fractions of its sheet. */
  trims: Record<number, Crop>;
  selected: number | null;
  busy: string | null;
  onSelect: (id: number) => void;
  onToggle: (id: number) => void;
  onMove: (id: number, by: -1 | 1) => void;
  onDownload: (layer: StudioLayer, position: number) => void;
}) {
  const chosen = layers.find((l) => l.id === selected);
  const chosenPosition = chosen ? layers.indexOf(chosen) : -1;

  return (
    <div className="flex min-h-0 flex-col lg:flex-1">
      <ul className="flex shrink-0 gap-2 overflow-x-auto px-3 py-3 lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-1.5 lg:overflow-y-auto lg:overflow-x-hidden">
        {[...layers].reverse().map((l) => {
          const position = layers.indexOf(l);
          const on = selected === l.id;
          return (
            <li
              key={l.id}
              onClick={() => onSelect(l.id)}
              className={`group flex w-[84px] shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors lg:w-auto lg:flex-row lg:gap-3 ${
                on ? "border-accent/50 bg-accent/10 shadow-[0_0_0_1px_rgba(163,230,53,0.15)]" : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]"
              } ${l.visible ? "" : "opacity-50"}`}
            >
              <Thumb layer={l} crop={trims[l.id] ?? FULL_CROP} className="h-14 w-14 lg:h-11 lg:w-11" />
              <span className="min-w-0 text-center lg:flex-1 lg:text-left">
                <span className="block max-w-full truncate text-xs font-medium text-text-primary lg:text-sm">{l.label}</span>
                <span className="hidden text-[11px] text-text-secondary/60 lg:block">{l.width} × {l.height}</span>
              </span>
              <span className="hidden items-center lg:flex">
                <button aria-label={l.visible ? `Hide ${l.label}` : `Show ${l.label}`} title={l.visible ? "Hide" : "Show"} className={icon} onClick={(e) => { e.stopPropagation(); onToggle(l.id); }}>
                  {l.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button aria-label={`Move ${l.label} up`} title="Bring forward" disabled={position === layers.length - 1} className={icon} onClick={(e) => { e.stopPropagation(); onMove(l.id, 1); }}><ArrowUp size={15} /></button>
                <button aria-label={`Move ${l.label} down`} title="Send back" disabled={position === 0} className={icon} onClick={(e) => { e.stopPropagation(); onMove(l.id, -1); }}><ArrowDown size={15} /></button>
                <button aria-label={`Download ${l.label}`} title="Download this layer" disabled={busy !== null} className={icon} onClick={(e) => { e.stopPropagation(); onDownload(l, position); }}><Download size={15} /></button>
              </span>
            </li>
          );
        })}
      </ul>

      {/* Phone: actions for the chosen layer. */}
      <div className="flex shrink-0 items-center justify-between gap-1 border-t border-white/[0.07] px-3 py-2 lg:hidden">
        {chosen ? (
          <>
            <span className="min-w-0 truncate text-xs font-medium text-text-primary">{chosen.label}</span>
            <span className="flex shrink-0 items-center">
              <button aria-label={chosen.visible ? "Hide" : "Show"} className={icon} onClick={() => onToggle(chosen.id)}>{chosen.visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
              <button aria-label="Bring forward" disabled={chosenPosition === layers.length - 1} className={icon} onClick={() => onMove(chosen.id, 1)}><ArrowUp size={16} /></button>
              <button aria-label="Send back" disabled={chosenPosition === 0} className={icon} onClick={() => onMove(chosen.id, -1)}><ArrowDown size={16} /></button>
              <button aria-label="Download this layer" disabled={busy !== null} className={icon} onClick={() => onDownload(chosen, chosenPosition)}><Download size={16} /></button>
            </span>
          </>
        ) : (
          <span className="text-xs text-text-secondary/60">Tap a layer to hide, reorder or download it</span>
        )}
      </div>
    </div>
  );
}
