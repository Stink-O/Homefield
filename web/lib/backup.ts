// Backing up and restoring a user's library. The ZIP layout and the checks on
// what comes out of one live in lib/backupFormat.ts; this is the part that
// touches the database and the disk.

import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import JSZip from "jszip";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { workspaces, images } from "@/lib/db/schema";
import { deleteImageFile, resolveInsideRoot, saveImageFile, saveSvgFile, svgPathFor } from "@/lib/fileStorage";
import { parseStoredLayers, type StoredLayer } from "@/lib/layers";
import {
  layerEntryName, looksLikeSvg, MAX_LAYER_BYTES, mimeForLayerExt, parseManifestLayers, svgEntryName,
  type ManifestLayer,
} from "@/lib/backupFormat";

interface ManifestWorkspace {
  id: string;
  name: string;
  createdAt: number;
}

interface ManifestImage {
  id: string;
  workspaceId: string | null;
  prompt: string;
  model: string;
  aspectRatio: string;
  selectedAspectRatio?: string | null;
  quality?: string | null;
  width: number;
  height: number;
  mimeType: string;
  timestamp: number;
  searchGrounding?: boolean | null;
  fileExt: string;
  /** A layer split: its layers, in order (files are layers/<id>/layer-<n>.<ext>). */
  layers?: ManifestLayer[];
  /** The image has an SVG export (images/<id>.svg). */
  hasSvg?: boolean;
}

interface Manifest {
  version: number;
  workspaces: ManifestWorkspace[];
  images: ManifestImage[];
}

/** The ZIP is not a usable HomeField backup. The message is safe to show. */
export class BackupError extends Error {}

export interface RestoreResult {
  imported: number;
  skipped: number;
  /** Layer splits that came back as plain pictures because their layer files were missing or unusable. */
  layersDropped: number;
  workspaces: number;
}

/** A stored file's bytes, or null if it is not there or not somewhere stored files may be. */
async function readStored(relPath: string): Promise<Buffer | null> {
  if (!relPath.startsWith("storage/images/")) return null;
  const abs = resolveInsideRoot(relPath);
  if (!abs) return null;
  try {
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}

/** Every layer of a split read from disk, or null if there are none or any is unreadable. */
async function readLayers(layersJson: string | null): Promise<{ files: Buffer[]; meta: ManifestLayer[] } | null> {
  const stored = parseStoredLayers(layersJson);
  if (stored.length === 0) return null;
  const files: Buffer[] = [];
  const meta: ManifestLayer[] = [];
  for (const layer of stored) {
    const ext = path.extname(layer.filePath).toLowerCase();
    const bytes = await readStored(layer.filePath);
    // A split with a layer missing is worth less than the picture alone: it is backed up as the picture.
    if (!bytes || (ext !== ".png" && ext !== ".jpg")) return null;
    files.push(bytes);
    meta.push({ label: layer.label, ext });
  }
  return { files, meta };
}

/** The user's whole library as a ZIP: workspaces, images, and for each image its layer files and SVG. */
export async function buildBackup(userId: string): Promise<Buffer> {
  const userWorkspaces = await db.select().from(workspaces).where(eq(workspaces.userId, userId));
  const userImages = await db.select().from(images).where(eq(images.userId, userId));

  const zip = new JSZip();
  const imagesMeta: ManifestImage[] = [];

  for (const img of userImages) {
    const cover = await readStored(img.filePath);
    if (!cover) continue; // images with a missing file on disk are skipped
    const ext = path.extname(img.filePath);
    zip.file(`images/${img.id}${ext}`, cover);

    const entry: ManifestImage = {
      id: img.id,
      workspaceId: img.workspaceId ?? null,
      prompt: img.prompt,
      model: img.model,
      aspectRatio: img.aspectRatio,
      selectedAspectRatio: img.selectedAspectRatio ?? null,
      quality: img.quality ?? null,
      width: img.width,
      height: img.height,
      mimeType: img.mimeType,
      timestamp: img.timestamp,
      searchGrounding: img.searchGrounding ?? null,
      fileExt: ext,
    };

    const layers = await readLayers(img.layers);
    if (layers) {
      layers.files.forEach((bytes, i) => zip.file(layerEntryName(img.id, i, layers.meta[i].ext), bytes));
      entry.layers = layers.meta;
    }

    const svg = await readStored(svgPathFor(img.filePath));
    if (svg) {
      zip.file(svgEntryName(img.id), svg);
      entry.hasSvg = true;
    }

    imagesMeta.push(entry);
  }

  zip.file("manifest.json", JSON.stringify({
    // Same version as before: `layers` and `hasSvg` are additive, and older backups lack them.
    version: 1,
    exportedAt: Date.now(),
    workspaces: userWorkspaces.map((w) => ({ id: w.id, name: w.name, createdAt: w.createdAt })),
    images: imagesMeta,
  }));

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const FILE_EXT_RE = /^\.[a-z0-9]{2,5}$/i;

/** Removes whatever was written for an image that could not be finished. */
async function discard(userId: string, newId: string, filePath: string | null, thumbnailPath: string | null): Promise<void> {
  const layerDir = resolveInsideRoot(`storage/images/${userId}/layers/${newId}`);
  if (layerDir) await fs.rm(layerDir, { recursive: true, force: true }).catch(() => {});
  if (filePath) {
    const svg = resolveInsideRoot(svgPathFor(filePath));
    if (svg) await fs.unlink(svg).catch(() => {});
    // No row points at these yet, so the reference check lets them go.
    await deleteImageFile(filePath, thumbnailPath).catch(() => {});
  }
}

async function importImage(
  imgMeta: ManifestImage,
  zip: JSZip,
  userId: string,
  workspaceIdMap: Map<string, string>,
): Promise<{ imported: boolean; layersDropped: boolean }> {
  const skipped = { imported: false, layersDropped: false };
  // The manifest comes from an uploaded file — never trust its media fields.
  if (typeof imgMeta.id !== "string" || !ALLOWED_MIME_TYPES.has(imgMeta.mimeType) || !FILE_EXT_RE.test(imgMeta.fileExt)) {
    return skipped;
  }
  const imgFile = zip.file(`images/${imgMeta.id}${imgMeta.fileExt}`);
  if (!imgFile) return skipped;

  // Everything extra is read and checked before anything is written.
  const claimedLayers = Array.isArray(imgMeta.layers) && imgMeta.layers.length > 0;
  const layerMeta = parseManifestLayers(imgMeta.layers);
  let layerBytes: Buffer[] | null = null;
  if (layerMeta.length > 0) {
    layerBytes = [];
    for (const [i, layer] of layerMeta.entries()) {
      const file = zip.file(layerEntryName(imgMeta.id, i, layer.ext));
      const bytes = file ? await file.async("nodebuffer") : null;
      if (!bytes || bytes.length === 0 || bytes.length > MAX_LAYER_BYTES) { layerBytes = null; break; }
      layerBytes.push(bytes);
    }
  }

  let svgBytes: Uint8Array | null = null;
  if (imgMeta.hasSvg === true) {
    const file = zip.file(svgEntryName(imgMeta.id));
    const bytes = file ? await file.async("uint8array") : null;
    if (bytes && looksLikeSvg(bytes)) svgBytes = bytes;
  }

  const newId = crypto.randomUUID();
  let filePath: string | null = null;
  let thumbnailPath: string | null = null;
  try {
    const saved = await saveImageFile(userId, newId, await imgFile.async("base64"), imgMeta.mimeType);
    filePath = saved.filePath;
    thumbnailPath = saved.thumbnailPath;

    // Layers come back into this user's own directory, never the one the backup was made from.
    let storedLayers: StoredLayer[] | null = null;
    if (layerBytes) {
      try {
        storedLayers = [];
        for (const [i, bytes] of layerBytes.entries()) {
          const layer = await saveImageFile(`${userId}/layers/${newId}`, `layer-${i}`, bytes.toString("base64"), mimeForLayerExt(layerMeta[i].ext));
          storedLayers.push({ filePath: layer.filePath, thumbnailPath: layer.thumbnailPath, width: layer.width, height: layer.height, label: layerMeta[i].label });
        }
      } catch {
        // A layer that is not a picture: the split is dropped, the picture is kept.
        const dir = resolveInsideRoot(`storage/images/${userId}/layers/${newId}`);
        if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
        storedLayers = null;
      }
    }

    if (svgBytes) {
      await saveSvgFile(filePath, Buffer.from(svgBytes).toString("base64")).catch(() => {});
    }

    await db.insert(images).values({
      id: newId,
      userId,
      workspaceId: imgMeta.workspaceId ? (workspaceIdMap.get(imgMeta.workspaceId) ?? null) : null,
      prompt: imgMeta.prompt,
      model: imgMeta.model,
      aspectRatio: imgMeta.aspectRatio,
      selectedAspectRatio: imgMeta.selectedAspectRatio ?? null,
      quality: imgMeta.quality ?? null,
      width: saved.width,
      height: saved.height,
      filePath: saved.filePath,
      thumbnailPath: saved.thumbnailPath,
      mimeType: imgMeta.mimeType,
      timestamp: imgMeta.timestamp,
      searchGrounding: imgMeta.searchGrounding ?? null,
      isShared: false,
      referenceImagePaths: null,
      layers: storedLayers && storedLayers.length > 0 ? JSON.stringify(storedLayers) : null,
    });
    return { imported: true, layersDropped: claimedLayers && !(storedLayers && storedLayers.length > 0) };
  } catch {
    await discard(userId, newId, filePath, thumbnailPath);
    return skipped;
  }
}

/** Reads a backup ZIP into a user's library. Throws BackupError if it is not a usable backup. */
export async function restoreBackup(userId: string, zip: JSZip): Promise<RestoreResult> {
  const manifestFile = zip.file("manifest.json");
  if (!manifestFile) throw new BackupError("Missing manifest.json — this does not appear to be a HomeField export.");

  let manifest: Manifest;
  try {
    manifest = JSON.parse(await manifestFile.async("string")) as Manifest;
  } catch {
    throw new BackupError("manifest.json could not be parsed.");
  }
  if (!manifest.version || !Array.isArray(manifest.workspaces) || !Array.isArray(manifest.images)) {
    throw new BackupError("Unrecognised manifest format.");
  }

  // Create workspaces, mapping old IDs to new ones
  const workspaceIdMap = new Map<string, string>();
  for (const ws of manifest.workspaces) {
    const newId = crypto.randomUUID();
    workspaceIdMap.set(ws.id, newId);
    await db.insert(workspaces).values({ id: newId, userId, name: `${ws.name} (Imported)`, createdAt: Date.now() });
  }

  // Import images in parallel batches of 5 to balance speed vs. memory
  const BATCH = 5;
  let imported = 0;
  let skipped = 0;
  let layersDropped = 0;
  for (let i = 0; i < manifest.images.length; i += BATCH) {
    const results = await Promise.allSettled(manifest.images.slice(i, i + BATCH).map((meta) => importImage(meta, zip, userId, workspaceIdMap)));
    for (const result of results) {
      if (result.status === "fulfilled" && result.value.imported) {
        imported++;
        if (result.value.layersDropped) layersDropped++;
      } else {
        skipped++;
      }
    }
  }

  return { imported, skipped, layersDropped, workspaces: manifest.workspaces.length };
}
