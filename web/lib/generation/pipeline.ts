// Shared generation job body.
//
// Extracted from app/api/generate/route.ts so the browser path and the agent
// path run identical logic: same credential resolution, same concurrency
// semaphore, same retry policy, same disk/DB writes and the same SSE
// broadcasts — which is why an agent generation shows up live in open tabs.
//
// Permission checks are the caller's job. By the time this runs, the workspace
// has been validated, scopes and spend ceilings have been enforced, and the job
// has been registered.

import { ServiceAccount } from "@/lib/vertexAuth";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { images, workspaces } from "@/lib/db/schema";
import { saveImageFile, saveReferenceImages, saveSvgFile, deleteImageFile, deleteReferenceImages, discardLayerFiles } from "@/lib/fileStorage";
import { layerLabels, layersToClient, type StoredLayer } from "@/lib/layers";
import type { SourceRow } from "./imageTools";
import { resolveJob, failJob, unregisterJobAbort } from "@/lib/jobs";
import { broadcastShared, broadcastSharedPendingEnd } from "@/lib/sharedBroadcast";
import { broadcastImage, broadcastPendingEnd, broadcastPendingProcessing } from "@/lib/imageBroadcast";
import { clearSharedPending } from "@/lib/sharedPending";
import { callReplicate, isOnReplicate } from "@/lib/replicate";
import { acquireVertexSlot, drainVertexQueue, callGemini, callImagen, type GeminiResult } from "./vertex";
import type { GeminiImageInput, GeminiTool } from "./geminiRequest";
import type { ThinkingLevel } from "@/lib/types";
import type { AgentProvenance } from "@/lib/agent/contract";

export interface GenerationJobParams {
  jobId: string;
  imageId: string;
  userId: string;
  username: string;
  prompt: string;
  /** Already normalised to a GA model id. */
  model: string;
  /**
   * Null when the caller did not specify one. Two different defaults apply and
   * they are not interchangeable: the model call falls back to "Auto" (which
   * Gemini reads as "you decide" and Imagen as "omit the parameter"), while the
   * stored row and the broadcasts fall back to "1:1", the concrete ratio the
   * gallery lays out against. Collapsing them records "Auto" as if it were a
   * real aspect ratio.
   */
  aspectRatio: string | null;
  selectedAspectRatio: string;
  quality?: string;
  searchGrounding?: boolean;
  thinkingLevel?: ThinkingLevel;
  transparentBackground?: boolean;
  /** An operation on an existing image, which is then referenceImages[0]. */
  tool?: GeminiTool;
  /** For a layer split: the picture it is saved as a copy of. */
  layerSource?: SourceRow;
  /** Already ownership-checked. Null means the user's Main workspace. */
  workspaceId: string | null;
  referenceImages?: { base64: string; mimeType: string }[];
  isShared: boolean;
  /** Resolved for this user; null means generation is unavailable. */
  sa: ServiceAccount | null;
  /** Present only for agent-initiated generations. */
  provenance?: AgentProvenance;
  cancelSignal: AbortSignal;
}

/**
 * Runs one generation to completion, writing the image to disk and the database
 * and resolving the job. Never throws: failures are recorded on the job and
 * broadcast as a pending-end so clients drop their shimmer.
 */
export async function runGenerationJob(params: GenerationJobParams): Promise<void> {
  const {
    jobId, imageId, userId, username, prompt, model: selectedModel,
    aspectRatio: requestedAspectRatio, selectedAspectRatio, quality, searchGrounding,
    thinkingLevel, transparentBackground, tool, layerSource,
    workspaceId, referenceImages: validatedRefImages, isShared, sa,
    provenance, cancelSignal,
  } = params;

  // See the note on GenerationJobParams.aspectRatio.
  const apiAspectRatio = requestedAspectRatio ?? "Auto";
  const aspectRatio = requestedAspectRatio ?? "1:1";

  try {
      const isGemini = selectedModel.startsWith("gemini");

      // Server-side diagnostic: log reference image count and sizes so retry issues are
      // immediately visible in the terminal (images must be re-sent every call).
      console.log(
        `[HomeField] ${jobId.slice(0, 8)} → ${selectedModel} | ` +
        `${validatedRefImages && validatedRefImages.length > 0
          ? `${validatedRefImages.length} ref image(s): ${validatedRefImages.map((img) => `${img.mimeType} ${Math.round(img.base64.length / 1024)}KB`).join(", ")}`
          : "no ref images"}`
      );

      let result: GeminiResult;
      const useReplicate = process.env.GENERATION_PROVIDER === "replicate" && isGemini && !tool && isOnReplicate(selectedModel);
      const geminiInput: GeminiImageInput = {
        prompt, aspectRatio: apiAspectRatio, images: validatedRefImages, quality, searchGrounding,
        thinkingLevel, transparentBackground, tool,
      };

      if (useReplicate) {
        try {
          result = await callReplicate(
            selectedModel,
            prompt as string,
            apiAspectRatio,
            validatedRefImages,
            quality as string | undefined,
            searchGrounding as boolean | undefined,
            cancelSignal,
            () => broadcastPendingProcessing(userId, jobId)
          );
        } catch (replicateErr) {
          if (cancelSignal.aborted) throw replicateErr;
          // Replicate failed — fall back to Vertex AI if credentials are available.
          if (!sa) throw replicateErr;
          console.warn(`[HomeField] ${jobId.slice(0, 8)} Replicate failed, falling back to Vertex AI:`, replicateErr instanceof Error ? replicateErr.message : replicateErr);
          const releaseSlot = await acquireVertexSlot();
          try {
            result = await callGemini(sa, selectedModel, geminiInput, cancelSignal);
          } finally {
            releaseSlot();
          }
        }
      } else {
        if (!sa) throw new Error("Server credentials not configured");
        // Acquire a concurrency slot before hitting Vertex AI.
        // Releases as soon as the network call finishes so the next queued job
        // can start immediately while we write to disk and DB.
        const releaseSlot = await acquireVertexSlot();
        try {
          result = isGemini
            ? await callGemini(sa, selectedModel, geminiInput, cancelSignal)
            // Imagen takes the concrete ratio, not "Auto" — vertex.ts omits the
            // parameter entirely for "Auto", which is right for Gemini and wrong here.
            : await callImagen(sa, selectedModel, prompt as string, aspectRatio, cancelSignal);
        } finally {
          releaseSlot();
        }
      }

      if (tool?.kind === "svg" && !result.svg) {
        throw new Error("The model did not return an SVG. Please try again.");
      }

      const ownerId = isShared ? "shared" : userId;
      const timestamp = Date.now();

      // Ownership was validated before generation started, but a workspace can
      // be deleted while a generation is in flight. The foreign key would then
      // reject the insert, and the rollback below would delete the file — so
      // the API call was paid for and the image thrown away. Re-check instead
      // and fall back to the main library: the picture already cost money, and
      // an agent one still carries its badge, so it stays identifiable.
      let resolvedWorkspaceId: string | null = (!isShared && typeof workspaceId === "string") ? workspaceId : null;
      if (resolvedWorkspaceId) {
        const stillThere = await db.query.workspaces.findFirst({
          columns: { id: true },
          where: eq(workspaces.id, resolvedWorkspaceId),
        });
        if (!stillThere) {
          console.warn(`[HomeField] ${jobId.slice(0, 8)} workspace ${resolvedWorkspaceId} was deleted mid-generation; saving to the main library instead`);
          resolvedWorkspaceId = null;
        }
      }

      // Writes the row and announces it. `undo` removes the files just written
      // if the insert fails, so a failure leaves nothing orphaned on disk.
      const publish = async (
        row: {
          prompt: string; filePath: string; thumbnailPath: string; width: number; height: number;
          mimeType: string; layers?: string; referencePaths: string[];
        },
        undo: () => Promise<void>,
      ) => {
        const thumbnailUrl = `/api/files/${row.thumbnailPath}`;
        const referenceImageDataUrls = row.referencePaths.length > 0 ? row.referencePaths.map((p) => `/api/files/${p}`) : undefined;
        try {
          await db.insert(images).values({
            id: imageId,
            userId,
            workspaceId: isShared ? null : resolvedWorkspaceId,
            prompt: row.prompt,
            model: selectedModel,
            aspectRatio,
            selectedAspectRatio: selectedAspectRatio ?? requestedAspectRatio ?? "Auto",
            quality: quality ?? null,
            width: row.width,
            height: row.height,
            filePath: row.filePath,
            thumbnailPath: row.thumbnailPath,
            mimeType: row.mimeType,
            timestamp,
            isShared: isShared ?? false,
            searchGrounding: result.grounded ?? false,
            referenceImagePaths: row.referencePaths.length > 0 ? JSON.stringify(row.referencePaths) : null,
            layers: row.layers ?? null,
            ...(provenance ?? {}),
          });
        } catch (dbErr) {
          await undo().catch(() => {});
          throw dbErr;
        }

        const layers = layersToClient(row.layers);

        // Broadcast to shared gallery subscribers if this is a shared generation
        if (isShared) {
          broadcastShared({
            id: imageId,
            jobId,
            userId,
            username,
            prompt: row.prompt,
            model: selectedModel,
            aspectRatio,
            quality: quality ?? null,
            width: row.width,
            height: row.height,
            thumbnailUrl,
            timestamp,
            referenceImageDataUrls,
          });
        }

        resolveJob(jobId, {
          imageId, thumbnailUrl, width: row.width, height: row.height, mimeType: row.mimeType,
          grounded: result.grounded, referenceImagePaths: row.referencePaths.length > 0 ? row.referencePaths : undefined, layers,
          hasSvg: result.svg ? true : undefined,
        });

        // Broadcast to all devices logged in as this user so they update in real-time.
        if (!isShared) {
          broadcastImage(userId, {
            id: imageId,
            jobId,
            userId,
            workspaceId: resolvedWorkspaceId,
            prompt: row.prompt,
            model: selectedModel,
            aspectRatio,
            selectedAspectRatio: selectedAspectRatio ?? requestedAspectRatio ?? "Auto",
            quality: quality ?? null,
            width: row.width,
            height: row.height,
            thumbnailUrl,
            mimeType: row.mimeType,
            timestamp,
            searchGrounding: result.grounded ?? false,
            referenceImageDataUrls,
            layers,
            hasSvg: result.svg ? true : undefined,
            origin: provenance ? "agent" : "user",
            agentKeyId: provenance?.agentKeyId ?? null,
            agentLabel: provenance?.agentLabel ?? null,
          });
        }
      };

      if (tool?.kind === "layers" && layerSource) {
        // A layer split is ONE gallery item: a copy of the source picture that
        // lists the layer files. The files are not images of their own.
        const outputs = [{ base64: result.base64, mimeType: result.mimeType }, ...(result.extras ?? [])];
        const labels = layerLabels(prompt, outputs.length);
        const stored: StoredLayer[] = [];
        try {
          for (const [i, output] of outputs.entries()) {
            const saved = await saveImageFile(`${ownerId}/layers/${imageId}`, `layer-${i}`, output.base64, output.mimeType);
            stored.push({ filePath: saved.filePath, thumbnailPath: saved.thumbnailPath, width: saved.width, height: saved.height, label: labels[i] });
          }
        } catch (saveErr) {
          if (stored.length > 0) await discardLayerFiles(JSON.stringify(stored)).catch(() => {});
          throw saveErr;
        }
        const layersJson = JSON.stringify(stored);
        await publish({
          prompt: `Layers: ${prompt}`,
          filePath: layerSource.filePath,
          thumbnailPath: layerSource.thumbnailPath ?? stored[0].thumbnailPath,
          width: layerSource.width,
          height: layerSource.height,
          mimeType: layerSource.mimeType,
          layers: layersJson,
          referencePaths: [],
        }, () => discardLayerFiles(layersJson));
      } else {
        const { filePath, thumbnailPath, width, height } = await saveImageFile(ownerId, imageId, result.base64, result.mimeType);
        // Saved once and listed on the row: deletes are reference counted.
        const refPaths = validatedRefImages && validatedRefImages.length > 0
          ? await saveReferenceImages(ownerId, imageId, validatedRefImages)
          : [];
        const undo = async () => {
          await deleteImageFile(filePath, thumbnailPath);
          if (refPaths.length > 0) await deleteReferenceImages(ownerId, imageId);
        };
        try {
          if (result.svg) await saveSvgFile(filePath, result.svg);
        } catch (svgErr) {
          await undo().catch(() => {});
          throw svgErr;
        }
        await publish({ prompt, filePath, thumbnailPath, width, height, mimeType: result.mimeType, referencePaths: refPaths }, undo);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal error";
      console.error(`[HomeField] ${jobId.slice(0, 8)} FAILED:`, message);
      // Quota exhaustion won't recover — immediately fail all queued jobs
      // rather than making each one wait and retry for nothing.
      if (message.startsWith("Quota exhausted")) {
        drainVertexQueue(new Error(message));
      }
      failJob(jobId, message);
      // Tell all devices to remove the pending shimmer for this job.
      if (!isShared) broadcastPendingEnd(userId, jobId);
      else broadcastSharedPendingEnd(jobId);
    } finally {
      unregisterJobAbort(jobId);
      clearSharedPending(jobId);
    }
}
