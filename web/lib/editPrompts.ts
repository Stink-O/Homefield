// What each quick-edit chip asks the model to do. The area itself travels as a
// mask, so these only describe the change and what to leave alone.

export const COLOURS = [
  { name: "Red", hex: "#dc2626" },
  { name: "Orange", hex: "#f97316" },
  { name: "Mustard", hex: "#ca8a04" },
  { name: "Green", hex: "#16a34a" },
  { name: "Teal", hex: "#0d9488" },
  { name: "Blue", hex: "#2563eb" },
  { name: "Lilac", hex: "#a78bfa" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Cream", hex: "#f5ecd7" },
  { name: "Black", hex: "#111111" },
  { name: "White", hex: "#fafafa" },
  { name: "Grey", hex: "#6b7280" },
] as const;

export const MATERIALS = [
  "plush", "ceramic", "glass", "brushed metal", "gold", "wood", "marble", "leather", "crystal", "clay", "stone", "neon glass",
] as const;

export const FONTS = [
  "bold sans-serif", "elegant serif", "handwritten script", "condensed", "monospace", "retro display", "brush lettering",
] as const;

export type EditAction =
  | { kind: "colour"; value: string }
  | { kind: "material"; value: string }
  | { kind: "font"; value: string }
  | { kind: "text"; value: string }
  | { kind: "remove" }
  /** Separates the object into its own layer, which can then be dragged. value names it. */
  | { kind: "move"; value: string }
  | { kind: "custom"; value: string };

const KEEP = "Leave everything outside the mask unchanged.";

const MAX_TEXT = 200;

/** Typed text goes into a prompt, so keep it to one tidy line of sane length. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

export function isHex(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/** The instruction sent with the mask. Not used for "move", which is a layer split instead. */
export function editPrompt(action: EditAction, note = ""): string {
  const extra = tidy(note);
  const tail = extra ? ` ${extra}` : "";
  switch (action.kind) {
    case "colour":
      return `Change the colour of the object in the masked area to ${isHex(action.value) ? action.value : tidy(action.value)}. Keep its shape, texture, lighting and shading. ${KEEP}${tail}`;
    case "material":
      return `Make the object in the masked area look like it is made of ${tidy(action.value)}. Keep its shape, pose, position and lighting. ${KEEP}${tail}`;
    case "font":
      return `Change the font of the text in the masked area to ${tidy(action.value)}. Keep the wording, size, colour and position. ${KEEP}${tail}`;
    case "text":
      return `Replace the text in the masked area with "${tidy(action.value).replace(/"/g, "'")}", matching the original font, colour, size and style. ${KEEP}${tail}`;
    case "remove":
      return `Remove the object in the masked area and fill the space naturally to match the surrounding background. ${KEEP}${tail}`;
    case "custom":
      return tidy(action.value);
    case "move":
      return tidy(action.value);
  }
}

/** Short wording for the chosen change, shown beside the Apply button. */
export function actionLabel(action: EditAction): string {
  switch (action.kind) {
    case "colour": return `Change colour to ${action.value}`;
    case "material": return `Change material to ${action.value}`;
    case "font": return `Change font to ${action.value}`;
    case "text": return `Change text to “${tidy(action.value)}”`;
    case "remove": return "Remove it";
    case "move": return `Move ${tidy(action.value)}`;
    case "custom": return "Your change";
  }
}

/** True when the action is complete enough to run. */
export function isReady(action: EditAction | null, instruction: string): boolean {
  if (action) return action.kind === "remove" || tidy(action.value).length > 0;
  return tidy(instruction).length > 0;
}

/** Sent with a flattened layer arrangement, to make moved objects look like they belong. */
export const BLEND_PROMPT =
  "This picture is a composite: some objects were cut out and moved to new positions. Blend it into one natural, photographic image. Match the lighting, colour and perspective, add realistic contact shadows and reflections for the moved objects, and clean up any gaps or hard edges left where objects were moved. Keep every object and the overall layout exactly as arranged.";
