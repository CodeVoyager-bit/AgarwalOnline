import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { assertPermission, type Role } from "../auth/permissions";
import { objectId } from "../commerce/service";
import { connectDB } from "../db/connect";
import { AuditLog, Product, User } from "../db/models";
import { UploadedEvidence } from "../evidence/models";
import { VIDEO_TYPES, baseName, removeFromDisk, saveToDisk, saveVideoToDisk } from "../evidence/disk";
import { videoType } from "../evidence/image-type";
import { notDeleted } from "./deleted";
import { MAX_VIDEOS } from "./photos";

/*
 * Product videos (the owner, 2026-12-14): up to MAX_VIDEOS short clips after a product's photos. They are kept
 * on the shop's own server only, never on Cloudinary, whose free plan a few hundred plays would use up; so while
 * Cloudinary keys are set (the Vercel site) there is no video panel and an upload is refused. Each video is kept
 * as uploaded and streamed in ranges from /media/<name>; its preview picture is a frame the staff member's
 * browser takes from it, stored like a product photo. Files count towards the nightly backup's free 10 GB.
 */
export const videosOnServer = () =>
  !(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
export const MAX_VIDEO_MB = 60;
const MAX_POSTER_BYTES = 3 * 1024 * 1024;
const FULL = `This product already has ${MAX_VIDEOS} videos. Remove one before adding another.`;

async function authorize(actorId: string) {
  await connectDB();
  const actor = await User.findOne({ _id: objectId.parse(actorId), active: true });
  if (!actor) throw Error("UNAUTHENTICATED");
  assertPermission(actor.roles as Role[], "catalog:write");
}
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** One video and its preview picture onto the product, at the end of its videos. */
export async function addProductVideo(actorId: string, input: { productId: unknown; file: unknown; poster: unknown }) {
  if (!videosOnServer()) throw Error("Videos can be added once the shop runs on its own server.");
  await authorize(actorId);
  const productId = objectId.parse(input.productId);
  const { file, poster } = input;
  if (!(file instanceof File) || file.size < 1) throw Error("Choose a video.");
  if (!VIDEO_TYPES.has(file.type)) throw Error("Use an MP4, WebM or MOV video.");
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw Error(`Videos must be smaller than ${MAX_VIDEO_MB} MB. Please choose a shorter one.`);
  if (!(poster instanceof File) || poster.type !== "image/jpeg" || poster.size < 1 || poster.size > MAX_POSTER_BYTES)
    throw Error("The video's preview picture didn't come through. Please try again.");
  const product = await Product.findOne({ _id: productId, ...notDeleted }).select("videos");
  if (!product) throw Error("Product not found.");
  if ((product.videos?.length ?? 0) >= MAX_VIDEOS) throw Error(FULL);

  const bytes = Buffer.from(await file.arrayBuffer());
  // kept only when its own first bytes say it is a video of the kind sent (src/lib/evidence/image-type.ts)
  const kind = videoType(bytes);
  if (!kind || (kind === "video/webm") !== (file.type === "video/webm")) throw Error("Use an MP4, WebM or MOV video.");
  const name = `${Date.now()}-${randomUUID()}.${VIDEO_TYPES.get(kind)}`;
  const posterKey = `${Date.now()}-${randomUUID()}.jpg`;
  const posterBytes = Buffer.from(await poster.arrayBuffer());
  await saveVideoToDisk(name, bytes);
  try {
    await saveToDisk(posterKey, posterBytes, true);
  } catch (error) {
    await removeFromDisk(name);
    throw error;
  }
  const video = { src: `/media/${name}`, poster: `/media/${baseName(posterKey)}` };
  // the limit is checked again as it joins, in case two uploads crossed
  const joined = await Product.updateOne(
    { _id: productId, ...notDeleted, [`videos.${MAX_VIDEOS - 1}`]: { $exists: false } },
    { $push: { videos: video } },
  );
  if (!joined.modifiedCount) {
    await Promise.all([removeFromDisk(name), removeFromDisk(posterKey)]);
    throw Error(FULL);
  }
  await UploadedEvidence.create([
    { ownerId: actorId, productId, purpose: "product-video", provider: "local", storageKey: name, url: video.src, mime: file.type, size: file.size, sha256: sha256(bytes) },
    { ownerId: actorId, productId, purpose: "product", provider: "local", storageKey: posterKey, url: video.poster, mime: "image/jpeg", size: poster.size, sha256: sha256(posterBytes) },
  ]);
  await AuditLog.create({ actorId, action: "product.video.add", target: String(productId), details: { src: video.src, size: file.size } });
  return video;
}

/** Takes a video off the product, and its files off the disk: a video is tens of megabytes, a photo a few hundred kilobytes. */
export async function removeProductVideo(actorId: string, input: { productId: unknown; src: unknown }) {
  await authorize(actorId);
  const productId = objectId.parse(input.productId);
  const src = z.string().max(200).parse(input.src);
  const product = await Product.findOneAndUpdate(
    { _id: productId, ...notDeleted, "videos.src": src },
    { $pull: { videos: { src } } },
    { projection: { videos: 1 } },
  ).lean<{ videos?: { src: string; poster: string }[] }>();
  const video = product?.videos?.find((entry) => entry.src === src);
  if (!video) throw Error("That video was already removed.");
  const files = await UploadedEvidence.find({ productId, url: { $in: [video.src, video.poster] }, provider: "local" }).select("storageKey");
  await Promise.all(files.map((file) => removeFromDisk(file.storageKey)));
  await UploadedEvidence.deleteMany({ _id: { $in: files.map((file) => file._id) } });
  await AuditLog.create({ actorId, action: "product.video.remove", target: String(productId), details: { src } });
}
