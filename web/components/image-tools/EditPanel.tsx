"use client";

import { useEffect, useState } from "react";
import { BoxSelect, Brush, Eraser, Gem, Loader2, Move, Palette, ScanSearch, Type, TextCursorInput, Undo2, X } from "lucide-react";
import { COLOURS, FONTS, MATERIALS, actionLabel, editPrompt, isReady, tidy, type EditAction } from "@/lib/editPrompts";
import type { DetectedObject, GeneratedImageMeta, ImageTool } from "@/lib/types";
import SelectionCanvas, { renderMask, type SelectMode, type Shape } from "./SelectionCanvas";

type Picker = "colour" | "material" | "font" | "text" | "move" | null;

const field = "w-full rounded-lg border border-[var(--chrome-border)] bg-[var(--chrome-surface)] px-3 py-2 text-base text-text-primary outline-none placeholder-text-secondary/75 sm:text-sm";
const chip = (on: boolean) =>
  `flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors max-sm:min-h-10 ${on ? "border-accent/50 bg-accent/15 text-accent" : "border-white/10 bg-white/[0.04] text-text-primary hover:bg-white/[0.09]"}`;
const mini = "rounded-lg border border-[var(--chrome-border)] px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary disabled:opacity-40 max-sm:min-h-10";

const MODES: { id: SelectMode; label: string; Icon: typeof Brush }[] = [
  { id: "objects", label: "Objects", Icon: ScanSearch },
  { id: "brush", label: "Brush", Icon: Brush },
  { id: "box", label: "Box", Icon: BoxSelect },
];

/**
 * Edit part of a picture: pick an object (found for you), paint a spot or drag
 * a box, then choose what should change with one tap.
 */
export default function EditPanel({
  image,
  onRun,
}: {
  image: GeneratedImageMeta;
  onRun: (tool: ImageTool, prompt: string) => void;
}) {
  const [mode, setMode] = useState<SelectMode>("objects");
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [brush, setBrush] = useState(0.08);
  const [natural, setNatural] = useState({ width: image.width, height: image.height });
  const [objects, setObjects] = useState<DetectedObject[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [action, setAction] = useState<EditAction | null>(null);
  const [instruction, setInstruction] = useState("");

  const find = async () => {
    setFinding(true);
    setFindError("");
    try {
      const res = await fetch(`/api/images/${image.id}/objects`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not look for objects");
      setObjects(data.objects ?? []);
      if ((data.objects ?? []).length === 0) setFindError("No separate objects found. Try Brush or Box.");
    } catch (err) {
      setObjects([]);
      setFindError(err instanceof Error ? err.message : "Could not look for objects");
    } finally {
      setFinding(false);
    }
  };

  const chooseMode = (next: SelectMode) => {
    setMode(next);
    if (next === "objects" && objects === null && !finding) void find();
  };

  // Objects is the default view, so look for them as soon as the panel opens.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { void find(); }, []);

  const pick = (index: number) => {
    const o = objects?.[index];
    if (!o) return;
    setPicked(index);
    setShapes([{ kind: "rect", ...o.box }]);
  };

  const clear = () => { setShapes([]); setPicked(null); };
  const hasSelection = shapes.length > 0;
  const name = picked !== null ? objects?.[picked]?.label ?? "" : "";

  const choose = (next: Exclude<Picker, null>) => {
    if (picker === next) { setPicker(null); return; }
    setPicker(next);
    if (next === "move" && !action) setAction({ kind: "move", value: name });
  };

  const apply = () => {
    if (action?.kind === "move") { onRun({ kind: "layers" }, tidy(action.value)); return; }
    const prompt = action ? editPrompt(action, instruction) : tidy(instruction);
    onRun({ kind: "edit-area", mask: renderMask(shapes, natural.width, natural.height) }, prompt);
  };

  const ready = hasSelection && isReady(action, instruction);

  return (
    <div className="space-y-3">
      <div className="flex rounded-lg bg-white/[0.06] p-1 ring-1 ring-white/[0.06]">
        {MODES.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => chooseMode(id)} aria-pressed={mode === id} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors max-sm:min-h-10 ${mode === id ? "bg-white/15 text-white" : "text-text-secondary hover:text-text-primary"}`}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      <div className="relative text-center">
        <SelectionCanvas
          src={`/api/images/${image.id}/download`}
          mode={mode}
          brush={brush}
          shapes={shapes}
          setShapes={setShapes}
          objects={objects ?? []}
          picked={picked}
          onPick={pick}
          onImageSize={setNatural}
        />
        {mode === "objects" && finding && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 rounded-lg bg-black/55 text-sm text-white"><Loader2 size={16} className="animate-spin" /> Finding objects…</div>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs text-text-secondary">
        {mode === "brush" && (
          <label className="flex flex-1 items-center gap-2">
            Brush <input type="range" min={0.02} max={0.2} step={0.01} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="flex-1 accent-accent" />
          </label>
        )}
        {mode === "box" && <span className="flex-1">Drag a box around what to change.</span>}
        {mode === "objects" && <span className="flex-1">{findError || (finding ? "" : "Tap an object to select it.")}</span>}
        {mode === "objects" && findError && !finding && <button className={mini} onClick={() => void find()}>Try again</button>}
        {mode !== "objects" && <button className={mini} disabled={!hasSelection} onClick={() => setShapes((s) => s.slice(0, -1))}><Undo2 size={13} className="inline" /> Undo</button>}
        <button className={mini} disabled={!hasSelection} onClick={clear}>Clear</button>
      </div>

      {hasSelection && (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <button className={chip(picker === "colour")} onClick={() => choose("colour")}><Palette size={13} /> Colour</button>
            <button className={chip(picker === "material")} onClick={() => choose("material")}><Gem size={13} /> Material</button>
            <button className={chip(picker === "font")} onClick={() => choose("font")}><Type size={13} /> Font</button>
            <button className={chip(picker === "text")} onClick={() => choose("text")}><TextCursorInput size={13} /> Text</button>
            <button className={chip(action?.kind === "remove")} onClick={() => { setPicker(null); setAction({ kind: "remove" }); }}><Eraser size={13} /> Remove</button>
            <button className={chip(picker === "move")} onClick={() => choose("move")}><Move size={13} /> Move</button>
          </div>

          {picker === "colour" && (
            <div className="flex flex-wrap items-center gap-2">
              {COLOURS.map((c) => (
                <button key={c.hex} title={c.name} aria-label={c.name} onClick={() => setAction({ kind: "colour", value: c.hex })} aria-pressed={action?.kind === "colour" && action.value === c.hex} className={`h-7 w-7 max-sm:h-9 max-sm:w-9 rounded-md ring-2 ring-offset-2 ring-offset-[var(--surface)] ${action?.kind === "colour" && action.value === c.hex ? "ring-accent" : "ring-white/15"}`} style={{ background: c.hex }} />
              ))}
              <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                Other <input type="color" aria-label="Other colour" onChange={(e) => setAction({ kind: "colour", value: e.target.value })} className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0" />
              </label>
            </div>
          )}
          {picker === "material" && (
            <div className="flex flex-wrap gap-1.5">
              {MATERIALS.map((m) => <button key={m} className={chip(action?.kind === "material" && action.value === m)} onClick={() => setAction({ kind: "material", value: m })}>{m}</button>)}
            </div>
          )}
          {picker === "font" && (
            <div className="flex flex-wrap gap-1.5">
              {FONTS.map((f) => <button key={f} className={chip(action?.kind === "font" && action.value === f)} onClick={() => setAction({ kind: "font", value: f })}>{f}</button>)}
            </div>
          )}
          {picker === "text" && (
            <input className={field} maxLength={200} placeholder="The new wording" value={action?.kind === "text" ? action.value : ""} onChange={(e) => setAction({ kind: "text", value: e.target.value })} />
          )}
          {picker === "move" && (
            <div className="space-y-1.5">
              <input className={field} maxLength={80} placeholder="What is it? e.g. the frog" value={action?.kind === "move" ? action.value : ""} onChange={(e) => setAction({ kind: "move", value: e.target.value })} />
              <p className="text-xs text-text-secondary/80">Separates it into its own layer, so you can drag it around in the layers screen.</p>
            </div>
          )}

          {action && (
            <div className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-accent">
              <span className="min-w-0 flex-1 truncate">{actionLabel(action)}</span>
              <button aria-label="Clear the chosen change" className="tap-target -my-1.5 -mr-1.5 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent/15" onClick={() => { setAction(null); setPicker(null); }}><X size={14} /></button>
            </div>
          )}
        </>
      )}

      {action?.kind !== "move" && (
        <textarea
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder={action ? "Add a note (optional)" : hasSelection ? "Or describe the change" : "Select something first"}
          className={`${field} resize-none`}
        />
      )}
      <button
        className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition-opacity disabled:opacity-40 max-sm:min-h-11"
        disabled={!ready}
        onClick={apply}
      >
        {action?.kind === "move" ? "Separate into a layer" : "Apply edit"}
      </button>
      <p className="text-xs text-text-secondary/80">
        {action?.kind === "move" ? "Saved as a layer stack in your gallery." : "Saved as a new image, at up to 2K. The original is kept."}
      </p>
    </div>
  );
}
