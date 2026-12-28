import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Package } from "lucide-react";

/** The way back up from a wholesale detail page. */
export function Crumbs({ trail, here }: { trail: [string, string][]; here: string }) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      {trail.map(([label, href]) => (
        <span key={href} className="wa-crumb">
          <Link href={href}>{label}</Link>
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      ))}
      <span aria-current="page">{here}</span>
    </nav>
  );
}
/** An item's photo, or a box where one will go. */
export function ItemPhoto({ src, size = 44 }: { src?: string; size?: number }) {
  return (
    <span className="wa-photo" style={{ width: size, height: size }}>
      {src ? <Image src={src} alt="" width={size} height={size} sizes={`${size}px`} /> : <Package size={size / 2.4} aria-hidden="true" />}
    </span>
  );
}
/** On anything made while practising. */
export const TestMark = ({ test }: { test: boolean }) => (test ? <span className="wa-test">TEST</span> : null);
