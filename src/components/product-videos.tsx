"use client";
import Image from "next/image";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Film, Play } from "lucide-react";
import { removeProductVideoAction } from "@/lib/catalog/photo-actions";
import type { ProductVideo } from "@/lib/catalog/photos";
import { ActionForm } from "./action-form";
import { CONNECTION_ERROR } from "./safe-action";

type Note = { text: string; tone: "ok" | "error" };
const LONGEST_SECONDS = 60;
const TYPES = ["video/mp4", "video/webm", "video/quicktime"];

const once = (video: HTMLVideoElement, event: string) =>
  new Promise<void>((resolve, reject) => {
    video.addEventListener(event, () => resolve(), { once: true });
    video.addEventListener("error", () => reject(Error("unplayable")), { once: true });
  });

/**
 * A still from the video, as a JPEG, for its preview picture, and how long it is. Loading it here also
 * proves this browser can play it: a file it can't play fails before anything is uploaded.
 */
async function stillFrom(file: File) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = once(video, "loadeddata");
    video.src = url;
    await loaded;
    if (!Number.isFinite(video.duration)) {
      // a WebM recorded in a browser carries no length until it has been read to the end
      const end = once(video, "seeked");
      video.currentTime = 1e9;
      await end;
    }
    const seconds = video.duration;
    if (!video.videoWidth) throw Error("no picture");
    const seeked = once(video, "seeked");
    video.currentTime = Math.min(1, seconds / 3);
    await seeked;
    const scale = Math.min(1, 1600 / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!poster) throw Error("no picture");
    return { poster, seconds };
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** Sends the video with progress: a phone on mobile data can take a minute over tens of megabytes. */
function send(form: FormData, onProgress: (share: number) => void) {
  return new Promise<{ status: number; body: { error?: string } | null }>((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/uploads/video");
    request.responseType = "json";
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () => resolve({ status: request.status, body: request.response });
    request.onerror = () => resolve({ status: 0, body: null });
    request.send(form);
  });
}

/**
 * A product's videos on Edit product (src/lib/catalog/videos.ts): add one, or remove one. They show in the
 * shop after the photos and are never the cover, so a product needs a photo before it can have a video.
 */
export function ProductVideos({
  productId,
  videos,
  hasPhoto,
  name,
  max,
  maxMb,
}: {
  productId: string;
  videos: ProductVideo[];
  hasPhoto: boolean;
  name: string;
  max: number;
  maxMb: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const full = videos.length >= max;
  const closed = !hasPhoto || full || Boolean(busy);

  async function add(file: File) {
    setNote(null);
    const fail = (text: string) => setNote({ text, tone: "error" });
    try {
      if (file.type && !TYPES.includes(file.type)) return fail("Use an MP4, WebM or MOV video.");
      if (file.size > maxMb * 1024 * 1024) return fail(`This video is ${Math.ceil(file.size / 1024 / 1024)} MB. Videos must be smaller than ${maxMb} MB: trim it on the phone first.`);
      setBusy("Checking the video…");
      const still = await stillFrom(file).catch(() => null);
      if (!still) return fail("This video can’t be played in a web browser. Please choose an MP4 video.");
      if (still.seconds > LONGEST_SECONDS + 0.5) return fail(`Videos can be up to a minute long; this one is ${Math.round(still.seconds)} seconds. Trim it on the phone first.`);
      const form = new FormData();
      form.set("productId", productId);
      // a file picked on some phones comes without a type: the server goes by it, so name one
      form.set("file", file.type ? file : new File([file], file.name, { type: "video/mp4" }));
      form.set("poster", new File([still.poster], "poster.jpg", { type: "image/jpeg" }));
      setBusy("Uploading the video… 0%");
      const result = await send(form, (share) => setBusy(`Uploading the video… ${Math.round(share * 100)}%`));
      if (result.status === 201) {
        setNote({ text: "Video added. It shows after the photos.", tone: "ok" });
        router.refresh();
      } else fail(result.body?.error ?? (result.status === 0 ? CONNECTION_ERROR : "Unable to upload this video. Please try again."));
    } finally {
      setBusy(null);
      if (picker.current) picker.current.value = "";
    }
  }

  return (
    <div className="product-videos">
      {videos.length > 0 && (
        <ol className="product-photos-list" aria-label={`Videos of ${name}`}>
          {videos.map((video, index) => (
            <li key={video.src} aria-label={`Video ${index + 1} of ${videos.length}`}>
              <span className="product-photos-thumb">
                <Image src={video.poster} alt="" fill sizes="(max-width: 760px) 30vw, 140px" />
                <span className="thumb-play" aria-hidden="true">
                  <Play size={16} fill="currentColor" />
                </span>
              </span>
              <ActionForm
                action={removeProductVideoAction}
                submit={`Remove video ${index + 1}`}
                confirmMessage="Its file is deleted from the shop’s server, so adding it back means uploading it again."
                className="product-videos-remove"
                buttonClassName="secondary-button compact-button"
              >
                <input type="hidden" name="productId" value={productId} />
                <input type="hidden" name="src" value={video.src} />
              </ActionForm>
            </li>
          ))}
        </ol>
      )}
      <div className="product-photos-add">
        <label className={`secondary-button product-photos-pick${closed ? " is-disabled" : ""}`}>
          <Film size={18} aria-hidden="true" />
          {videos.length ? "Add another video" : "Add a video"}
          <input
            ref={picker}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="sr-only"
            disabled={closed}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void add(file);
            }}
          />
        </label>
        <small className="muted">
          {!hasPhoto
            ? "Add a photo first: a product opens on a photo, and its videos come after."
            : full
              ? `That’s the most: ${max} videos. Remove one to add another.`
              : `Up to ${max} videos, a minute each, MP4, WebM or MOV under ${maxMb} MB. They show after the photos.`}
        </small>
      </div>
      <p role="status" className={note || busy ? `product-photos-note is-${busy ? "info" : note?.tone}` : "sr-only"}>
        {busy ?? note?.text ?? ""}
      </p>
    </div>
  );
}
