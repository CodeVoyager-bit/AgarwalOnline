"use client";
import { useSyncExternalStore } from "react";
import { MessageCircle, Printer } from "lucide-react";
import { WhatsAppButton } from "../whatsapp-button";

const KEY = "wa-paper";
const CHANGED = "wa-paper";
const PAPERS = [
  ["", "Paper as in Settings"],
  ["a4", "A4"],
  ["a5", "A5"],
  ["receipt", "Receipt, 80 mm"],
];
const subscribe = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  return () => window.removeEventListener(CHANGED, tell);
};
/** Print a bill or a return, and send it on WhatsApp. The paper picked is remembered on this device, where the printer is. */
export function PrintBill({ id, text, phone, primary = true }: { id: string; /** The WhatsApp message with the bill's link. */ text?: string; phone?: string; primary?: boolean }) {
  const paper = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY) ?? "",
    () => "",
  );
  return (
    <div className="wa-print">
      <a className={primary ? "primary-button" : "secondary-button"} href={`/api/wholesale/bills/${id}?print=1${paper ? `&paper=${paper}` : ""}`} target="_blank" rel="noopener">
        <Printer size={18} aria-hidden="true" /> Print
      </a>
      {text && (
        <WhatsAppButton className="secondary-button" text={text} to={phone}>
          <MessageCircle size={18} aria-hidden="true" /> Send on WhatsApp
        </WhatsAppButton>
      )}
      <select
        aria-label="Paper to print on"
        value={paper}
        onChange={(event) => {
          localStorage.setItem(KEY, event.target.value);
          window.dispatchEvent(new Event(CHANGED));
        }}
      >
        {PAPERS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
