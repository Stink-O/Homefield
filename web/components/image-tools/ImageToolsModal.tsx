"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Download, Layers, Maximize, PenTool, Wand2, X } from "lucide-react";
import EditPanel from "./EditPanel";
import type { GeneratedImageMeta, ImageTool } from "@/lib/types";

type View = "menu" | "upscale" | "edit-area" | "layers" | "svg";

const TOOLS = [
  { view: "edit-area", title: "Edit", note: "Pick an object or paint a spot, then change its colour, material, text and more", Icon: Wand2 },
  { view: "upscale", title: "Upscale", note: "More resolution, same picture", Icon: Maximize },
  { view: "layers", title: "Split into layers", note: "Background and objects as separate layers you can move", Icon: Layers },
  { view: "svg", title: "Export as SVG", note: "A layered vector file for design apps", Icon: PenTool },
] as const;

const primary = "w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition-opacity disabled:opacity-30";
const secondary = "rounded-lg border border-[var(--chrome-border)] px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary disabled:opacity-30";
const field = "w-full rounded-lg border border-[var(--chrome-border)] bg-[var(--chrome-surface)] px-3 py-2 text-base text-text-primary outline-none placeholder-text-secondary/40 sm:text-sm";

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

  useEffect(() => {
    fetch(`/api/images/${image.id}/svg`, { method: "HEAD" })
      .then((res) => setHasSvg(res.ok))
      .catch(() => {});
  }, [image.id]);

  const longSide = Math.max(image.width, image.height);

  return (
    <div className="fixed inset-0 z-[500] flex items-end justify-center bg-black/80 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Nano Banana 3 tools"
        className="flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-[var(--chrome-border)] sm:max-w-xl sm:rounded-2xl"
        style={{ background: "var(--surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--chrome-border)] px-4 py-3">
          {view !== "menu" && (
            <button onClick={() => setView("menu")} aria-label="Back to tools" className="text-text-secondary hover:text-text-primary">
              <ArrowLeft size={16} />
            </button>
          )}
          <h2 className="text-sm font-semibold text-text-primary">
            {TOOLS.find((t) => t.view === view)?.title ?? "Nano Banana 3 tools"}
          </h2>
          <button onClick={onClose} aria-label="Close tools" className="ml-auto text-text-secondary hover:text-text-primary">
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {view === "menu" && (
            <div className="grid gap-2">
              {TOOLS.map(({ view: target, title, note, Icon }) => (
                <button
                  key={target}
                  onClick={() => setView(target)}
                  className="flex items-center gap-3 rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)] p-3 text-left hover:bg-[var(--chrome-surface-hover)]"
                >
                  <Icon size={18} className="shrink-0 text-accent" />
                  <span>
                    <span className="block text-sm font-medium text-text-primary">{title}</span>
                    <span className="block text-xs text-text-secondary/70">{note}</span>
                  </span>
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
              {longSide >= 4096 && <p className="text-xs text-text-secondary/60">It is already at 4K.</p>}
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
              <p className="text-xs text-text-secondary/60">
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
              <p className="text-xs text-text-secondary/60">Saves a new image with an SVG file attached. Open its tools again to download it.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
