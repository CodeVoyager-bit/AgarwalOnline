import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentUser } from "@/lib/auth/session";
import { addProductVideo } from "@/lib/catalog/videos";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
// a phone on slow data can take a while to send tens of megabytes
export const maxDuration = 300;

/**
 * A product video from the staff Videos panel (components/product-videos.tsx), with the preview picture the
 * browser took from it. A route, not a Server Action: those refuse bodies over a few megabytes.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please sign in again to continue." }, { status: 401 });
  try {
    const form = await request.formData();
    const productId = String(form.get("productId") ?? "");
    const video = await addProductVideo(user.id, { productId, file: form.get("file"), poster: form.get("poster") });
    revalidatePath(`/admin/products/${productId}`);
    revalidatePath("/", "layout");
    return NextResponse.json(video, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "UNAUTHENTICATED") return NextResponse.json({ error: "Please sign in again to continue." }, { status: 401 });
    if (message === "FORBIDDEN") return NextResponse.json({ error: "Your account can’t change product videos." }, { status: 403 });
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Something in the upload was missing. Please try again." }, { status: 400 });
    if (/^(Choose|Use an|Videos|The video|This product|Product not found)/.test(message)) return NextResponse.json({ error: message }, { status: 400 });
    log("error", "catalog.video-error", { error });
    return NextResponse.json({ error: "Unable to upload this video. Please try again." }, { status: 500 });
  }
}
