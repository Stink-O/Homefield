import type { ImageLayer, ImageOrigin } from "@/lib/types";

export interface ImageEvent {
  id: string;
  jobId: string;
  userId: string;
  workspaceId: string | null;
  prompt: string;
  model: string;
  aspectRatio: string;
  selectedAspectRatio: string;
  quality: string | null;
  width: number;
  height: number;
  thumbnailUrl: string;
  mimeType: string;
  timestamp: number;
  searchGrounding: boolean;
  referenceImageDataUrls?: string[];
  /** Set for a layer split, so the stack opens without a refresh. */
  layers?: ImageLayer[];
  /** Set when the image has an SVG export, so it is labelled and downloadable without a refresh. */
  hasSvg?: boolean;
  // Provenance, carried live so an agent generation is badged the moment it
  // arrives rather than only after a refresh. Optional: a user generation may
  // omit them entirely and is treated as origin "user".
  origin?: ImageOrigin;
  agentKeyId?: string | null;
  agentLabel?: string | null;
}

export interface PendingStartEvent {
  _eventKind: "pending_start";
  jobId: string;
  clientId?: string; // client-generated ID echoed back so the originating tab can skip it
  userId: string;
  workspaceId: string | null;
  prompt: string;
  model: string;
  aspectRatio: string;
  selectedAspectRatio: string;
  quality: string | null;
  startedAt: number;
  // Provenance travels with the shimmer, not only the finished image, so an
  // agent's in-flight work is identifiable while it is still running. Absent
  // for browser generations, which are the user's own by definition.
  agentLabel?: string | null;
}

export interface PendingEndEvent {
  _eventKind: "pending_end";
  jobId: string;
  userId: string;
}

export interface PendingProcessingEvent {
  _eventKind: "pending_processing";
  jobId: string;
  userId: string;
}

export interface ImageDeleteEvent {
  _eventKind: "image_deleted";
  imageId: string;
  userId: string;
}

export type StreamEvent = ImageEvent | PendingStartEvent | PendingEndEvent | PendingProcessingEvent | ImageDeleteEvent;

declare global {
   
  var __hf_image_subscribers: Map<string, Set<(event: StreamEvent) => void>> | undefined;
}

if (!globalThis.__hf_image_subscribers) {
  globalThis.__hf_image_subscribers = new Map();
}

export function subscribeToImages(userId: string, fn: (e: StreamEvent) => void): () => void {
  const subs = globalThis.__hf_image_subscribers!;
  if (!subs.has(userId)) subs.set(userId, new Set());
  subs.get(userId)!.add(fn);
  return () => {
    subs.get(userId)?.delete(fn);
    if (subs.get(userId)?.size === 0) subs.delete(userId);
  };
}

function broadcast(userId: string, event: StreamEvent): void {
  const subs = globalThis.__hf_image_subscribers?.get(userId);
  if (!subs) return;
  for (const fn of subs) {
    try {
      fn(event);
    } catch {
      // Subscriber is dead (e.g. abrupt disconnect); remove it to prevent a leak.
      subs.delete(fn);
      if (subs.size === 0) globalThis.__hf_image_subscribers!.delete(userId);
    }
  }
}

export function broadcastImage(userId: string, event: ImageEvent): void {
  broadcast(userId, event);
}

export function broadcastPendingStart(userId: string, event: PendingStartEvent): void {
  broadcast(userId, event);
}

export function broadcastPendingEnd(userId: string, jobId: string): void {
  broadcast(userId, { _eventKind: "pending_end", jobId, userId });
}

export function broadcastPendingProcessing(userId: string, jobId: string): void {
  broadcast(userId, { _eventKind: "pending_processing", jobId, userId });
}

export function broadcastImageDelete(userId: string, imageId: string): void {
  broadcast(userId, { _eventKind: "image_deleted", imageId, userId });
}
