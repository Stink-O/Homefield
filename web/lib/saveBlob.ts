// Hands a file to the user: the share sheet on a phone (where a plain download
// often goes nowhere useful), a normal download elsewhere.

export async function saveBlob(blob: Blob, fileName: string): Promise<void> {
  const isMobile = navigator.maxTouchPoints > 0 && window.innerWidth < 768;
  if (isMobile && typeof navigator.canShare === "function") {
    try {
      const file = new File([blob], fileName, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      // fall through to a plain download
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** A file-name-safe version of a label. */
export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "layer";
}
