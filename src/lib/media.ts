import type { MediaType } from "./supabase/database.types";

/** Must match storage.buckets.allowed_mime_types / file_size_limit for mib_media. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const ALLOWED_MIME: Record<string, MediaType> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "image/heic": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
};

export const ACCEPT_ATTR = Object.keys(ALLOWED_MIME).join(",");
/** Upload Zone also takes any video; it is converted to MP4 on the device when needed. */
export const UPLOAD_ACCEPT_ATTR = `${ACCEPT_ATTR},video/*`;

export const mediaTypeFor = (mime: string): MediaType | null => ALLOWED_MIME[mime] ?? null;

/** Largest video accepted before on-device compression brings it under MAX_UPLOAD_BYTES. */
export const MAX_SOURCE_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|3gp|3g2|mkv|avi)$/i;

/** Phones often label reels as video/3gpp, video/x-matroska or leave the type empty. */
export const isVideoFile = (file: File) => file.type.startsWith("video/") || (!file.type && VIDEO_EXT.test(file.name));

/** Videos that must go through prepareVideo (too big or not a type the bucket accepts). */
export const videoNeedsPrep = (file: File) => file.size > MAX_UPLOAD_BYTES || mediaTypeFor(file.type) !== "video";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

export const extensionFor = (mime: string) => EXT[mime] ?? "bin";

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
