// A layer split is stored as ONE image row: a copy of the source picture, whose
// `layers` column lists the layer files. The gallery shows that single row, and
// opening it shows the layers. No server or Next.js imports, so the client can
// use the pure helpers and the tests can reach them.

import type { ImageLayer } from "@/lib/types";

/** One layer as stored in the database. */
export interface StoredLayer {
  filePath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  label: string;
}

export function parseStoredLayers(json: string | null | undefined): StoredLayer[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (l): l is StoredLayer =>
        !!l && typeof l.filePath === "string" && typeof l.thumbnailPath === "string" &&
        typeof l.width === "number" && typeof l.height === "number" && typeof l.label === "string",
    );
  } catch {
    return [];
  }
}

/** What the browser is given: URLs instead of storage paths. Undefined for an ordinary image. */
export function layersToClient(json: string | null | undefined): ImageLayer[] | undefined {
  const stored = parseStoredLayers(json);
  if (stored.length === 0) return undefined;
  return stored.map((l) => ({
    url: `/api/files/${l.filePath}`,
    thumbnailUrl: `/api/files/${l.thumbnailPath}`,
    width: l.width,
    height: l.height,
    label: l.label,
  }));
}

/**
 * Layer names, background first. The names the user typed are used only when
 * there is exactly one per foreground layer; if the model returned a different
 * number they could not be matched up reliably, so the layers are numbered.
 */
export function layerLabels(subjects: string, count: number): string[] {
  const names = subjects
    .split(/,|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
  const matched = names.length === count - 1;
  return Array.from({ length: count }, (_, i) => (i === 0 ? "Background" : matched ? names[i - 1] : `Layer ${i + 1}`));
}

/** Where a layer sits on the canvas, as fractions of it: left, top and width. */
export interface Placement {
  x: number;
  y: number;
  w: number;
}

interface Size {
  width: number;
  height: number;
}

/**
 * Starting position of a layer. A layer the size of the background layer is
 * taken to be full-frame and lies exactly over the canvas. Anything smaller is
 * a cut-out: it keeps its size relative to the background and starts centred,
 * since nothing says where on the canvas it came from. The user can drag it.
 */
export function initialPlacement(layer: Size, canvas: Size, background: Size): Placement {
  const within = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
  if (within(layer.width, background.width) && within(layer.height, background.height)) return { x: 0, y: 0, w: 1 };
  const scale = canvas.width / background.width;
  const w = (layer.width * scale) / canvas.width;
  const h = (layer.height * scale) / canvas.height;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w };
}
