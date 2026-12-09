// The shape of a HomeField backup ZIP, and the checks applied to what is read
// back out of one. No server imports, so it can be tested on its own.
//
//   manifest.json                    workspaces + one entry per image
//   images/<id>.<ext>                the image (for a layer split: the cover picture)
//   images/<id>.svg                  its SVG export, when it has one      (manifest: hasSvg)
//   layers/<id>/layer-<n>.<ext>      the n-th layer of a layer split      (manifest: layers[n])
//
// Layer thumbnails are not stored: they are made again on import. The fields
// `layers` and `hasSvg` are additive, so older backups (which lack them) still
// import, as plain images.

/** A manifest comes from an uploaded file: nothing in it is trusted. */
export const MAX_LAYERS = 64;
export const MAX_LAYER_BYTES = 100 * 1024 * 1024;
export const MAX_SVG_BYTES = 20 * 1024 * 1024;
const MAX_LABEL = 80;

export interface ManifestLayer {
  label: string;
  /** ".png" or ".jpg": the extension of the stored layer file. */
  ext: string;
}

const LAYER_EXT_RE = /^\.(png|jpe?g)$/i;

/** The ZIP entry holding an image's SVG export. */
export const svgEntryName = (imageId: string) => `images/${imageId}.svg`;

/** The ZIP entry holding one layer of a layer split. */
export const layerEntryName = (imageId: string, index: number, ext: string) => `layers/${imageId}/layer-${index}${ext}`;

/** What `saveImageFile` should be told about a layer file of this extension. */
export const mimeForLayerExt = (ext: string): "image/png" | "image/jpeg" => (/^\.jpe?g$/i.test(ext) ? "image/jpeg" : "image/png");

/** A layer's name as shown in the list: one tidy line of sane length, never empty. */
export function cleanLabel(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const tidy = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
  return tidy || fallback;
}

/**
 * The layers a manifest entry claims, or none if the claim does not hold up.
 * A split that cannot be trusted whole is not restored as a split at all.
 */
export function parseManifestLayers(raw: unknown): ManifestLayer[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LAYERS) return [];
  const layers: ManifestLayer[] = [];
  for (const [i, item] of raw.entries()) {
    if (!item || typeof item !== "object") return [];
    const { label, ext } = item as { label?: unknown; ext?: unknown };
    if (typeof ext !== "string" || !LAYER_EXT_RE.test(ext)) return [];
    layers.push({ label: cleanLabel(label, i === 0 ? "Background" : `Layer ${i + 1}`), ext: ext.toLowerCase() === ".jpeg" ? ".jpg" : ext.toLowerCase() });
  }
  return layers;
}

/** True when the bytes look like an SVG document, and are not too big. */
export function looksLikeSvg(bytes: Uint8Array): boolean {
  if (bytes.length === 0 || bytes.length > MAX_SVG_BYTES) return false;
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 4096));
  return /<svg[\s>]/i.test(head);
}
