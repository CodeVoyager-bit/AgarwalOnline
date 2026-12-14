"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play, X, ZoomIn, ZoomOut } from "lucide-react";
import { AisleIcon } from "./aisle-icon";
import imageLoader from "@/lib/image-loader";
import { galleryItems, type GalleryItem, type ProductVideo } from "@/lib/catalog/photos";

const WORDS = {
  en: {
    note: "Representative product photography",
    open: "Enlarge photo",
    of: "of",
    photos: "Product images",
    show: "Show product image",
    showVideo: "Show product video",
    video: "product video",
    close: "Close",
    prev: "Previous photo",
    next: "Next photo",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
  },
  mr: {
    note: "उत्पादनाचा प्रातिनिधिक फोटो",
    open: "फोटो मोठा करा",
    of: "पैकी",
    photos: "उत्पादनाचे फोटो",
    show: "उत्पादनाचा फोटो दाखवा",
    showVideo: "उत्पादनाचा व्हिडिओ दाखवा",
    video: "उत्पादनाचा व्हिडिओ",
    close: "बंद करा",
    prev: "मागील फोटो",
    next: "पुढील फोटो",
    zoomIn: "मोठा करा",
    zoomOut: "लहान करा",
  },
};

/**
 * A sideways swipe of a finger or pen calls `step(1)` (next) or `step(-1)`. A mouse is left alone, so
 * dragging with one still selects and clicks as usual. `wasSwipe()` tells the click that follows a swipe
 * (true once per swipe) that it was no tap.
 */
function useSwipe(step: (by: 1 | -1) => void, enabled = true) {
  const from = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    wasSwipe() {
      const was = swiped.current;
      swiped.current = false;
      return was;
    },
    onPointerDown(event: React.PointerEvent) {
      swiped.current = false;
      from.current = event.pointerType === "mouse" ? null : { x: event.clientX, y: event.clientY };
    },
    onPointerUp(event: React.PointerEvent) {
      const start = from.current;
      from.current = null;
      if (!start || !enabled) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        swiped.current = true;
        step(dx < 0 ? 1 : -1);
      }
    },
    onPointerCancel() {
      from.current = null;
    },
  };
}

/** What a thumbnail shows: the photo itself, a video's preview picture with a play mark, or the placeholder. */
function Thumb({ item, category, size }: { item: GalleryItem; category: string; size: string }) {
  if (item.kind === "none") return <AisleIcon slug={category} />;
  return (
    <>
      <Image src={item.kind === "photo" ? item.src : item.poster} alt="" fill sizes={size} />
      {item.kind === "video" && (
        <span className="thumb-play" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      )}
    </>
  );
}
const thumbLabel = (items: GalleryItem[], index: number, t: (typeof WORDS)["en"]) =>
  items[index].kind === "video"
    ? `${t.showVideo} ${items.slice(0, index + 1).filter((item) => item.kind === "video").length}`
    : `${t.show} ${index + 1}`;

/**
 * The product page's photos, as on the big shops: a tap opens them full screen to browse and zoom, and a
 * finger swipes between them. Nothing zooms on its own: a magnifier that followed the mouse was taken out
 * as annoying (the owner, 2026-12-14), so zooming is only ever a click or a tap. Videos come after the
 * photos (galleryItems): one plays in place with its own controls, and is never zoomed or swiped across,
 * so dragging along its timeline doesn't change the picture.
 */
export function ProductGallery({
  images,
  videos = [],
  name,
  category,
  mr = false,
}: {
  images: string[];
  videos?: ProductVideo[];
  name: string;
  category: string;
  mr?: boolean;
}) {
  const t = mr ? WORDS.mr : WORDS.en;
  const items = galleryItems(images, videos);
  const [selected, setSelected] = useState(0);
  const [viewing, setViewing] = useState(false);
  const thumbs = useRef<HTMLDivElement>(null);
  const item: GalleryItem = items[selected] ?? { kind: "none" };
  const many = items.length > 1;
  const go = (to: number) => setSelected(Math.min(items.length - 1, Math.max(0, to)));
  const swipe = useSwipe((by) => go(selected + by), many && item.kind !== "video");

  // a swipe can pass the thumbnail strip's edge: bring the shown one into view
  useEffect(() => {
    const strip = thumbs.current;
    const thumb = strip?.children[selected] as HTMLElement | undefined;
    if (strip && thumb) strip.scrollTo({ left: thumb.offsetLeft - (strip.clientWidth - thumb.clientWidth) / 2 });
  }, [selected]);

  return (
    <div className="product-gallery">
      <div
        className={`product-art large${item.kind === "none" ? " quiet" : ""}${item.kind === "video" ? " is-video" : ""}`}
        onPointerDown={swipe.onPointerDown}
        onPointerUp={swipe.onPointerUp}
        onPointerCancel={swipe.onPointerCancel}
      >
        {item.kind === "photo" && (
          <>
            {/* the largest thing on a product page: fetched ahead of everything that can wait (modern-web-guidance: optimize-image-priority) */}
            <Image src={item.src} alt={`${name} product view ${selected + 1}`} fill sizes="(max-width:700px) 100vw, 50vw" fetchPriority="high" className="product-photo" />
            <button
              type="button"
              className="gallery-open"
              aria-label={`${t.open} (${selected + 1} ${t.of} ${items.length})`}
              // the finger that swiped is not a tap on the photo
              onClick={() => swipe.wasSwipe() || setViewing(true)}
            />
            {many && (
              <span className="gallery-badge count" aria-hidden="true">
                {selected + 1} / {items.length}
              </span>
            )}
            <span className="gallery-badge zoom" aria-hidden="true">
              <ZoomIn size={15} />
            </span>
          </>
        )}
        {item.kind === "video" && (
          // nothing is fetched until it is played, beyond the preview picture
          <video
            key={item.src}
            className="product-video"
            src={item.src}
            poster={imageLoader({ src: item.poster, width: 1280 })}
            controls
            playsInline
            preload="none"
            aria-label={`${name}: ${t.video}`}
          />
        )}
        {item.kind === "none" && <AisleIcon slug={category} />}
      </div>
      {/* under the photo, not on it: on a phone the photo fills the box and the note covered the pack */}
      {item.kind === "photo" && <small className="photo-note">{t.note}</small>}
      {many && (
        <div className="gallery-thumbs" aria-label={t.photos} ref={thumbs}>
          {items.map((entry, index) => (
            <button
              key={`${entry.kind === "none" ? "none" : entry.src}-${index}`}
              type="button"
              className={entry.kind === "none" ? "is-quiet" : undefined}
              aria-label={thumbLabel(items, index, t)}
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
            >
              <Thumb item={entry} category={category} size="72px" />
            </button>
          ))}
        </div>
      )}
      {viewing && <PhotoViewer items={items} name={name} category={category} selected={selected} go={go} t={t} onClose={() => setViewing(false)} />}
    </div>
  );
}

/** The photos (and videos) full screen: swipe, arrows or thumbnails to browse, a tap or the button to zoom a photo and drag around. */
function PhotoViewer({
  items,
  name,
  category,
  selected,
  go,
  t,
  onClose,
}: {
  items: GalleryItem[];
  name: string;
  category: string;
  selected: number;
  go: (to: number) => void;
  t: (typeof WORDS)["en"];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  // where in the photo the tap that zoomed was, as shares of its size: the zoomed view opens centred there
  const focus = useRef({ x: 0.5, y: 0.5 });
  const count = items.length;
  const item = items[selected];
  const show = (to: number) => {
    setZoomed(false);
    go(to);
  };
  const swipe = useSwipe((by) => show(selected + by), count > 1 && !zoomed && item.kind !== "video");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useLayoutEffect(() => {
    const view = stage.current;
    if (!view) return;
    view.scrollLeft = zoomed ? focus.current.x * view.scrollWidth - view.clientWidth / 2 : 0;
    view.scrollTop = zoomed ? focus.current.y * view.scrollHeight - view.clientHeight / 2 : 0;
  }, [zoomed]);

  const flip = (at = { x: 0.5, y: 0.5 }) => {
    focus.current = at;
    setZoomed((now) => !now);
  };

  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      aria-label={`${name}: ${selected + 1} ${t.of} ${count}`}
      onClose={onClose}
      onKeyDown={(event) => {
        // zoomed in, the arrow keys move around the photo; on a video they belong to its own controls
        if (zoomed || (event.target as HTMLElement).tagName === "VIDEO") return;
        if (event.key === "ArrowLeft") show(selected - 1);
        if (event.key === "ArrowRight") show(selected + 1);
      }}
    >
      <div className="viewer-bar">
        <button type="button" className="viewer-button" aria-label={t.close} onClick={() => dialog.current?.close()}>
          <X size={22} aria-hidden="true" />
        </button>
        <span className="viewer-count" aria-hidden="true">
          {selected + 1} / {count}
        </span>
        {item.kind === "photo" ? (
          <button type="button" className="viewer-button" aria-label={zoomed ? t.zoomOut : t.zoomIn} aria-pressed={zoomed} onClick={() => flip()}>
            {zoomed ? <ZoomOut size={22} aria-hidden="true" /> : <ZoomIn size={22} aria-hidden="true" />}
          </button>
        ) : (
          // keeps the count in the middle
          <span className="viewer-button" aria-hidden="true" />
        )}
      </div>
      <div className={`viewer-stage${zoomed ? " zoomed" : ""}`} ref={stage} onPointerDown={swipe.onPointerDown} onPointerUp={swipe.onPointerUp} onPointerCancel={swipe.onPointerCancel}>
        {item.kind === "photo" && (
          <div
            className={`viewer-canvas${zoomed ? " zoomed" : ""}`}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              if (!swipe.wasSwipe()) flip({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
            }}
          >
            {/* a bigger file once zoomed in: the shown size is the screen's, magnified */}
            <Image key={item.src} src={item.src} alt={`${name} product view ${selected + 1}`} fill sizes={zoomed ? "150vw" : "100vw"} className="viewer-photo" draggable={false} />
          </div>
        )}
        {item.kind === "video" && (
          <video
            key={item.src}
            className="viewer-video"
            src={item.src}
            poster={imageLoader({ src: item.poster, width: 1600 })}
            controls
            playsInline
            autoPlay
            aria-label={`${name}: ${t.video}`}
          />
        )}
        {!zoomed && selected > 0 && (
          <button type="button" className="viewer-arrow prev" aria-label={t.prev} onClick={() => show(selected - 1)}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        )}
        {!zoomed && selected < count - 1 && (
          <button type="button" className="viewer-arrow next" aria-label={t.next} onClick={() => show(selected + 1)}>
            <ChevronRight size={24} aria-hidden="true" />
          </button>
        )}
      </div>
      {count > 1 && (
        <div className="viewer-thumbs">
          {items.map((entry, index) => (
            <button
              key={`${entry.kind === "none" ? "none" : entry.src}-${index}`}
              type="button"
              aria-label={thumbLabel(items, index, t)}
              aria-pressed={selected === index}
              onClick={() => show(index)}
            >
              <Thumb item={entry} category={category} size="56px" />
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}
