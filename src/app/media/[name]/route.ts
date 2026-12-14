import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { PUBLIC_NAME, VIDEO_NAME, byteRange, pickWidth, variantFile, videoMime, videoPath } from "@/lib/evidence/disk";

export const runtime = "nodejs";

/**
 * Product and team photos kept on the shop's own server (src/lib/evidence/disk.ts), at the stored width
 * nearest above `?w=` (the image loader asks for one of the four), and product videos as uploaded, whole
 * or in the byte ranges players ask for. Each name is used once, so browsers keep a file for a year.
 * Private photos have no widths stored, so they are never found here.
 */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (VIDEO_NAME.test(name)) return video(request, name);
  if (!PUBLIC_NAME.test(name)) return new Response("Not found", { status: 404 });
  const width = pickWidth(Number(new URL(request.url).searchParams.get("w")) || 1600);
  const bytes = await readFile(variantFile(name, width)).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}

async function video(request: Request, name: string) {
  const file = videoPath(name);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return new Response("Not found", { status: 404 });
  const headers: Record<string, string> = {
    "Content-Type": videoMime(name),
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
  };
  const range = byteRange(request.headers.get("range"), info.size);
  if (range === "unsatisfiable")
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${info.size}` } });
  const { start, end } = range ?? { start: 0, end: info.size - 1 };
  // streamed from the disk, never read whole into memory
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...headers,
      "Content-Length": String(end - start + 1),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}),
    },
  });
}
