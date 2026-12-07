// Image downscaling helper (pure part) — big phone photos are shrunk in the
// browser before upload so Vercel's ~4.5 MB body limit is never hit, even
// after base64 grows the payload by a third.

export const MAX_SIDE = 2000;

// Longest side at most `max`, aspect preserved, never upscaled.
export function fitWithin(
  width: number,
  height: number,
  max: number = MAX_SIDE,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  const longest = Math.max(width, height);
  if (longest <= max) return { width: Math.round(width), height: Math.round(height) };
  const scale = max / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const UNCHANGED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // target size after shrinking

export type UploadMode = "send" | "convert";

// Pure rule for what to do with a picked image:
// - JPEG / PNG / WebP under 3 MB are sent unchanged;
// - every other image type (HEIC, unknown/empty type, oversized JPEG…)
//   is converted to JPEG via the canvas, whatever its size.
export function imageUploadMode(file: { type: string; name: string; size: number }): UploadMode {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  // PDFs are never put through the canvas — send them as-is.
  if (file.type === "application/pdf" || ext === "pdf") return "send";
  const sizeOk = file.size <= MAX_IMAGE_BYTES;
  // A correct MIME type is enough (the file name may have no extension).
  if (UNCHANGED_TYPES.includes(file.type) && sizeOk) return "send";
  // Empty/unknown type: trust a well-known extension instead.
  const extOk = ext === "jpg" || ext === "jpeg" || ext === "png" || ext === "webp";
  return extOk && sizeOk ? "send" : "convert";
}
