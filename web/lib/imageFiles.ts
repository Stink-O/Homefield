// What a downloaded picture is called. One place, so every download button
// (card, viewer, the SVG route) names files the same way.

export type DownloadFormat = "png" | "jpg" | "svg";

/** The raster format an image is stored in. */
export const rasterFormatOf = (mimeType: string): "png" | "jpg" => (mimeType === "image/jpeg" ? "jpg" : "png");

/** `homefield_<start of the prompt>.<ext>`, safe to put in a header or a file system. */
export function downloadFileName(prompt: string | undefined, format: DownloadFormat): string {
  const slug = (prompt ?? "").slice(0, 40).replace(/[^a-zA-Z0-9]/g, "_");
  return `homefield_${slug || "image"}.${format}`;
}
