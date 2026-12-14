import { readFile } from "node:fs/promises";
import { PUBLIC_NAME, pickWidth, variantFile } from "@/lib/evidence/disk";

export const runtime = "nodejs";

/**
 * Product and team photos kept on the shop's own server (src/lib/evidence/disk.ts), at the stored width
 * nearest above `?w=` (the image loader asks for one of the four). Each name is used once, so browsers
 * keep a photo for a year. Private photos have no widths stored, so they are never found here.
 */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!PUBLIC_NAME.test(name)) return new Response("Not found", { status: 404 });
  const width = pickWidth(Number(new URL(request.url).searchParams.get("w")) || 1600);
  const bytes = await readFile(variantFile(name, width)).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
