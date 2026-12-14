/**
 * What a file's first bytes say it is: a JPEG, PNG or WebP photo, or null. The type the browser sends
 * with an upload is whatever the sender says it is, so an upload is only kept when the two agree.
 */
export type PhotoType = "image/jpeg" | "image/png" | "image/webp";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

export function photoType(bytes: Uint8Array): PhotoType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= PNG.length && PNG.every((byte, i) => bytes[i] === byte)) return "image/png";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  return null;
}

export type VideoType = "video/mp4" | "video/webm" | "video/quicktime";
const OLD_MOV_BOXES = ["moov", "mdat", "wide", "free", "skip"];

/**
 * What a video's first bytes say it is, or null. MP4 and MOV both open with an `ftyp` box (MOV's brand is
 * "qt  "), older MOVs with another box; WebM with the EBML mark. Phones label MP4 and MOV loosely, so the two
 * count as one family when checking an upload against the type the browser sent.
 */
export function videoType(bytes: Uint8Array): VideoType | null {
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") return ascii(bytes, 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  if (bytes.length >= 8 && OLD_MOV_BOXES.includes(ascii(bytes, 4, 8))) return "video/quicktime";
  return null;
}
