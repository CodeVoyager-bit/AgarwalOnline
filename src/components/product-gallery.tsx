"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { AisleIcon } from "./aisle-icon";
import imageLoader from "@/lib/image-loader";

const WORDS = {
  en: {
    note: "Representative product photography",
    open: "Enlarge photo",
    of: "of",
    photos: "Product images",
    show: "Show product image",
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

/**
 * The product page's photos, as on the big shops: a tap opens them full screen to browse and zoom,
 * a finger swipes between them, and a mouse over the photo magnifies the spot under it.
 */
export function ProductGallery({
  images,
  name,
  category,
  mr = false,
}: {
  images: string[];
  name: string;
  category: string;
  mr?: boolean;
}) {
  const t = mr ? WORDS.mr : WORDS.en;
  const [selected, setSelected] = useState(0);
  const [viewing, setViewing] = useState(false);
  // the magnifier's big photo is fetched only once a mouse has been over the photo, never on a phone
  const [armed, setArmed] = useState(false);
  const thumbs = useRef<HTMLDivElement>(null);
  const active = images[selected];
  const many = images.length > 1;
  const go = (to: number) => setSelected(Math.min(images.length - 1, Math.max(0, to)));
  const swipe = useSwipe((by) => go(selected + by), many);

  // a swipe can pass the thumbnail strip's edge: bring the shown one into view
  useEffect(() => {
    const strip = thumbs.current;
    const thumb = strip?.children[selected] as HTMLElement | undefined;
    if (strip && thumb) strip.scrollTo({ left: thumb.offsetLeft - (strip.clientWidth - thumb.clientWidth) / 2 });
  }, [selected]);

  return (
    <div className="product-gallery">
      <div
        className={`product-art large${active ? "" : " quiet"}`}
        onPointerDown={swipe.onPointerDown}
        onPointerUp={swipe.onPointerUp}
        onPointerCancel={swipe.onPointerCancel}
        onPointerEnter={(event) => event.pointerType === "mouse" && setArmed(true)}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const box = event.currentTarget;
          const rect = box.getBoundingClientRect();
          box.style.setProperty("--zx", `${((event.clientX - rect.left) / rect.width) * 100}%`);
          box.style.setProperty("--zy", `${((event.clientY - rect.top) / rect.height) * 100}%`);
        }}
      >
        {active ? (
          <>
            {/* the largest thing on a product page: fetched ahead of everything that can wait (modern-web-guidance: optimize-image-priority) */}
            <Image src={active} alt={`${name} product view ${selected + 1}`} fill sizes="(max-width:700px) 100vw, 50vw" fetchPriority="high" className="product-photo" />
            {armed && <div className="gallery-lens" aria-hidden="true" style={{ backgroundImage: `url(${JSON.stringify(imageLoader({ src: active, width: 1600 }))})` }} />}
            <button
              type="button"
              className="gallery-open"
              aria-label={`${t.open} (${selected + 1} ${t.of} ${images.length})`}
              // the finger that swiped is not a tap on the photo
              onClick={() => swipe.wasSwipe() || setViewing(true)}
            />
            {many && (
              <span className="gallery-badge count" aria-hidden="true">
                {selected + 1} / {images.length}
              </span>
            )}
            <span className="gallery-badge zoom" aria-hidden="true">
              <ZoomIn size={15} />
            </span>
          </>
        ) : (
          <AisleIcon slug={category} />
        )}
      </div>
      {/* under the photo, not on it: on a phone the photo fills the box and the note covered the pack */}
      {active && <small className="photo-note">{t.note}</small>}
      {many && (
        <div className="gallery-thumbs" aria-label={t.photos} ref={thumbs}>
          {images.map((image, index) => (
            <button key={`${image}-${index}`} type="button" aria-label={`${t.show} ${index + 1}`} aria-pressed={selected === index} onClick={() => setSelected(index)}>
              <Image src={image} alt="" fill sizes="72px" />
            </button>
          ))}
        </div>
      )}
      {viewing && <PhotoViewer images={images} name={name} selected={selected} go={go} t={t} onClose={() => setViewing(false)} />}
    </div>
  );
}

/** The photos full screen: swipe, arrows or thumbnails to browse, a tap or the button to zoom and drag around. */
function PhotoViewer({
  images,
  name,
  selected,
  go,
  t,
  onClose,
}: {
  images: string[];
  name: string;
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
  const count = images.length;
  const show = (to: number) => {
    setZoomed(false);
    go(to);
  };
  const swipe = useSwipe((by) => show(selected + by), count > 1 && !zoomed);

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
        // zoomed in, the arrow keys move around the photo
        if (zoomed) return;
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
        <button type="button" className="viewer-button" aria-label={zoomed ? t.zoomOut : t.zoomIn} aria-pressed={zoomed} onClick={() => flip()}>
          {zoomed ? <ZoomOut size={22} aria-hidden="true" /> : <ZoomIn size={22} aria-hidden="true" />}
        </button>
      </div>
      <div className={`viewer-stage${zoomed ? " zoomed" : ""}`} ref={stage} onPointerDown={swipe.onPointerDown} onPointerUp={swipe.onPointerUp} onPointerCancel={swipe.onPointerCancel}>
        <div
          className={`viewer-canvas${zoomed ? " zoomed" : ""}`}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            if (!swipe.wasSwipe()) flip({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
          }}
        >
          {/* a bigger file once zoomed in: the shown size is the screen's, magnified */}
          <Image key={images[selected]} src={images[selected]} alt={`${name} product view ${selected + 1}`} fill sizes={zoomed ? "150vw" : "100vw"} className="viewer-photo" draggable={false} />
        </div>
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
          {images.map((image, index) => (
            <button key={`${image}-${index}`} type="button" aria-label={`${t.show} ${index + 1}`} aria-pressed={selected === index} onClick={() => show(index)}>
              <Image src={image} alt="" fill sizes="56px" />
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}
