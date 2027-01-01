import { qrCode } from "@/lib/qr";

const QUIET = 4; // Empty units around it. Phones need them.

/** Made right here, so no other service learns the address. It needs a light background and a dark `currentColor`. */
export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { size, path } = qrCode(text);
  return <svg role="img" aria-label={label} viewBox={`${-QUIET} ${-QUIET} ${size + 2 * QUIET} ${size + 2 * QUIET}`} className={className}><path d={path} fill="currentColor" /></svg>;
}
