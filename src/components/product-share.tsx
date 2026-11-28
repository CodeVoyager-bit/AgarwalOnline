"use client";

import { useId, useRef, useState } from "react";
import Image from "next/image";
import { Link2, MessageCircle, Share2, X } from "lucide-react";
import { WhatsAppButton } from "./whatsapp-button";

/**
 * Share a product. On a phone (and in the Android app) the phone's own share list opens at once, with
 * WhatsApp in it; WhatsApp shows the product's photo from the page's preview image. On a computer, or a
 * browser without a share list, a small sheet offers WhatsApp, Copy link and (where the browser has
 * one) its own share list. The link is the plain product address, with nothing about the shopper in it.
 */
export function ProductShare({
  name,
  priceText,
  url,
  image,
}: {
  name: string;
  /** "₹120", as the page shows it. */
  priceText: string;
  /** The product's full address, e.g. https://agarwalonline.in/products/permanent-marker-set. */
  url: string;
  image?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const linkBox = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);
  // known only in the browser, once Share is tapped: never during the server's render
  const [canShare, setCanShare] = useState(false);
  const message = `${name}, ${priceText} at Agarwal Online`;
  const data = { title: name, text: message, url };

  async function open() {
    const native = typeof navigator.share === "function";
    if (native && window.matchMedia("(pointer: coarse)").matches) {
      // a share the shopper backs out of is nothing to report
      await navigator.share(data).catch(() => {});
      return;
    }
    setCanShare(native);
    setCopied(false);
    setByHand(false);
    dialog.current?.showModal();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // no clipboard here (a plain-http page, or permission refused): show the link, selected, to copy by hand
      setByHand(true);
      requestAnimationFrame(() => linkBox.current?.select());
    }
  }

  return (
    <>
      <button type="button" className="product-share-button" onClick={open} aria-haspopup="dialog">
        <Share2 size={17} aria-hidden="true" />
        <span>Share</span>
      </button>
      <dialog
        ref={dialog}
        className="share-sheet product-share-sheet"
        aria-labelledby={titleId}
        // a tap on the backdrop lands on the dialog itself; taps on the content never do
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className="share-sheet-body">
          <div className="share-sheet-head">
            <h2 id={titleId}>Share this product</h2>
            <button type="button" className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div className="product-share-preview">
            {image ? <Image src={image} alt="" width={56} height={56} /> : null}
            <span>
              <strong>{name}</strong>
              <small>{priceText} · Agarwal Online</small>
            </span>
          </div>
          <div className="product-share-options">
            <WhatsAppButton text={`${message} ${url}`} className="product-share-option is-whatsapp">
              <MessageCircle size={20} aria-hidden="true" />
              Share on WhatsApp
            </WhatsAppButton>
            <button type="button" className="product-share-option" onClick={copy}>
              <Link2 size={20} aria-hidden="true" />
              <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
            </button>
            {canShare && (
              <button type="button" className="product-share-option" onClick={() => navigator.share(data).catch(() => {})}>
                <Share2 size={20} aria-hidden="true" />
                More apps
              </button>
            )}
          </div>
          {byHand && (
            <label className="product-share-link">
              Copy this link
              <input ref={linkBox} value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
            </label>
          )}
        </div>
      </dialog>
    </>
  );
}
