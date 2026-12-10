"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Download, Layers, Maximize, PenTool, Wand2, X } from "lucide-react";
import EditPanel from "./EditPanel";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";
import type { GeneratedImageMeta, ImageTool } from "@/lib/types";

type View = "menu" | "upscale" | "edit-area" | "layers" | "svg";

const TOOLS = [
  { view: "edit-area", title: "Edit", Icon: Wand2 },
  { view: "upscale", title: "Upscale", Icon: Maximize },
  { view: "layers", title: "Split into layers", Icon: Layers },
  { view: "svg", title: "Export as SVG", Icon: PenTool },
] as const;

const primary = "w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition-opacity disabled:opacity-40 max-sm:min-h-11";
const secondary = "rounded-lg border border-[var(--chrome-border)] px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary disabled:opacity-40 max-sm:min-h-10";
const iconButton = "tap-target flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-[var(--chrome-surface-hover)] hover:text-text-primary transition-colors";
const field = "w-full rounded-lg border border-[var(--chrome-border)] bg-[var(--chrome-surface)] px-3 py-2 text-base text-text-primary outline-none placeholder-text-secondary/75 sm:text-sm";

/** Nano Banana 3 operations on one image from the library. */
export default function ImageToolsModal({
  image,
  onClose,
  onRun,
}: {
  image: GeneratedImageMeta;
  onClose: () => void;
  onRun: (tool: ImageTool, prompt: string) => void;
}) {
  const [view, setView] = useState<View>("menu");
  const [parts, setParts] = useState("");
  const [hasSvg, setHasSvg] = useState(false);
  const dialogRef = useModalBehavior({ onClose });

  useEffect(() => {
    fetch(`/api/images/${image.id}/svg`, { method: "HEAD" })
      .then((res) => setHasSvg(res.ok))
      .catch(() => {});
  }, [image.id]);

  const longSide = Math.max(image.width, image.height);

  return (
    <div className="fixed inset-0 z-[500] flex items-end justify-center bg-black/80 sm:items-center sm:p-6" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Nano Banana 3 tools"
        tabIndex={-1}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-[var(--chrome-border)] outline-none sm:max-w-xl sm:rounded-2xl"
        style={{ background: "var(--surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--chrome-border)] px-4 py-3">
          {view !== "menu" && (
            <button onClick={() => setView("menu")} aria-label="Back to tools" className={`${iconButton} -ml-1.5`}>
              <ArrowLeft size={16} />
            </button>
          )}
          <h2 className="text-sm font-semibold text-text-primary">
            {TOOLS.find((t) => t.view === view)?.title ?? "Nano Banana 3 tools"}
          </h2>
          <button onClick={onClose} aria-label="Close tools" className={`${iconButton} -mr-1.5 ml-auto`}>
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {view === "menu" && (
            <div className="grid gap-2">
              {TOOLS.map(({ view: target, title, Icon }) => (
                <button
                  key={target}
                  onClick={() => setView(target)}
                  className="flex items-center gap-3 rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)] p-3 text-left transition-colors hover:border-[var(--chrome-border-strong)] hover:bg-[var(--chrome-surface-hover)] max-sm:min-h-12"
                >
                  <Icon size={18} className="shrink-0 text-accent" />
                  <span className="text-sm font-medium text-text-primary">{title}</span>
                </button>
              ))}
            </div>
          )}

          {view === "edit-area" && <EditPanel image={image} onRun={onRun} />}

          {view === "upscale" && (
            <div className="space-y-3">
              <p className="text-xs text-text-secondary">This image is {image.width} × {image.height}.</p>
              {([["2K", 2048], ["4K", 4096]] as const).map(([size, target]) => (
                <button key={size} className={primary} disabled={longSide >= target} onClick={() => onRun({ kind: "upscale", size }, image.prompt)}>
                  Upscale to {size}
                </button>
              ))}
              {longSide >= 4096 && <p className="text-xs text-text-secondary/80">It is already at 4K.</p>}
            </div>
          )}

          {view === "layers" && (
            <div className="space-y-3">
              <input
                value={parts}
                onChange={(e) => setParts(e.target.value)}
                maxLength={500}
                placeholder="Back to front, e.g. table, teacup, lemons, notebook"
                className={field}
              />
              <button className={primary} disabled={!parts.trim()} onClick={() => onRun({ kind: "layers" }, parts.trim())}>
                Split into layers
              </button>
              <p className="text-xs text-text-secondary/80">
                Name the objects to cut out, back to front. The background always comes first. The result is saved as one image that opens as a stack of layers, and Google bills each layer as an image.
              </p>
            </div>
          )}

          {view === "svg" && (
            <div className="space-y-3">
              {hasSvg && (
                <a href={`/api/images/${image.id}/svg`} download className={`${primary} flex items-center justify-center gap-2`}>
                  <Download size={14} /> Download SVG
                </a>
              )}
              <button className={hasSvg ? `${secondary} w-full` : primary} onClick={() => onRun({ kind: "svg" }, image.prompt)}>
                {hasSvg ? "Make a new SVG" : "Make SVG"}
              </button>
              <p className="text-xs text-text-secondary/80">Saves a new image marked SVG. Download the vector from its card or from the viewer.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
