"use client";

import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, Download, Eye, EyeOff } from "lucide-react";
import { FULL_CROP, type Crop } from "@/lib/layers";
import LayerThumb from "./LayerThumb";
import type { StudioLayer } from "./layerCanvas";

const icon = "flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary disabled:opacity-25 disabled:hover:bg-transparent";
const phoneIcon = "flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary disabled:opacity-25 disabled:hover:bg-transparent";

/**
 * The layer list, top layer first. A vertical list with inline actions on a
 * wide screen; on a phone a swipeable strip of thumbnails, with the chosen
 * layer's actions in a bar beneath it.
 */
export default function LayerList({
  layers,
  trims,
  empty,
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
  /** Layers with nothing on them. */
  empty: ReadonlySet<number>;
  selected: number | null;
  busy: string | null;
  onSelect: (id: number) => void;
  onToggle: (id: number) => void;
  onMove: (id: number, by: -1 | 1) => void;
  onDownload: (layer: StudioLayer, position: number) => void;
}) {
  const chosen = layers.find((l) => l.id === selected);
  const chosenPosition = chosen ? layers.indexOf(chosen) : -1;
  const listRef = useRef<HTMLUListElement>(null);

  // Picking an object on the canvas brings its row (or its thumbnail, on a phone) into view.
  useEffect(() => {
    if (selected === null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-layer="${selected}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  return (
    <div className="flex flex-col wide:flex-1">
      <ul ref={listRef} aria-label="Layers, top first" className="flex shrink-0 gap-2 overflow-x-auto px-3 py-3 wide:flex-col wide:gap-1.5 wide:overflow-x-hidden">
        {[...layers].reverse().map((l) => {
          const position = layers.indexOf(l);
          const on = selected === l.id;
          return (
            <li
              key={l.id}
              data-layer={l.id}
              className={`group flex w-[84px] shrink-0 flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors wide:w-auto wide:flex-row wide:gap-1 ${
                on ? "border-accent/50 bg-accent/10 shadow-[0_0_0_1px_rgba(163,230,53,0.15)]" : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]"
              } ${l.visible && !empty.has(l.id) ? "" : "opacity-50"}`}
            >
              {/* The row's main target: the whole card on a phone, the name and thumbnail on a wide screen. */}
              <button
                type="button"
                onClick={() => onSelect(l.id)}
                aria-pressed={on}
                aria-label={`${l.label}${l.visible ? "" : " (hidden)"}`}
                className="-m-2 flex min-w-0 flex-col items-center gap-1.5 self-stretch overflow-hidden rounded-xl p-2 text-center wide:m-0 wide:flex-1 wide:flex-row wide:gap-3 wide:self-auto wide:p-0 wide:text-left"
              >
                <LayerThumb layer={l} crop={trims[l.id] ?? FULL_CROP} className="h-14 w-14 rounded-lg wide:h-11 wide:w-11" />
                <span className="w-full min-w-0 wide:flex-1">
                  <span className="block w-full truncate text-xs font-medium text-text-primary wide:text-sm">{l.label}</span>
                  <span className="hidden text-[11px] text-text-secondary/75 wide:block">{l.width} × {l.height}</span>
                </span>
              </button>
              <span className="hidden items-center wide:flex">
                <button aria-label={l.visible ? `Hide ${l.label}` : `Show ${l.label}`} title={l.visible ? "Hide" : "Show"} className={icon} onClick={() => onToggle(l.id)}>
                  {l.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button aria-label={`Bring ${l.label} forward`} title="Bring forward" disabled={position === layers.length - 1} className={icon} onClick={() => onMove(l.id, 1)}><ArrowUp size={15} /></button>
                <button aria-label={`Send ${l.label} back`} title="Send back" disabled={position === 0} className={icon} onClick={() => onMove(l.id, -1)}><ArrowDown size={15} /></button>
                <button aria-label={`Download ${l.label}`} title="Download this layer" disabled={busy !== null} className={icon} onClick={() => onDownload(l, position)}><Download size={15} /></button>
              </span>
            </li>
          );
        })}
      </ul>

      {/* Phone: actions for the chosen layer. */}
      <div className="flex min-h-[3.25rem] shrink-0 items-center justify-between gap-1 border-t border-white/[0.07] px-3 wide:hidden">
        {chosen ? (
          <>
            <span className="min-w-0 truncate text-xs font-medium text-text-primary">{chosen.label}</span>
            <span className="flex shrink-0 items-center">
              <button aria-label={chosen.visible ? "Hide" : "Show"} className={phoneIcon} onClick={() => onToggle(chosen.id)}>{chosen.visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
              <button aria-label="Bring forward" disabled={chosenPosition === layers.length - 1} className={phoneIcon} onClick={() => onMove(chosen.id, 1)}><ArrowUp size={16} /></button>
              <button aria-label="Send back" disabled={chosenPosition === 0} className={phoneIcon} onClick={() => onMove(chosen.id, -1)}><ArrowDown size={16} /></button>
              <button aria-label="Download this layer" disabled={busy !== null} className={phoneIcon} onClick={() => onDownload(chosen, chosenPosition)}><Download size={16} /></button>
            </span>
          </>
        ) : (
          <span className="text-xs text-text-secondary/75">Tap a layer to hide, reorder or download it</span>
        )}
      </div>
    </div>
  );
}
