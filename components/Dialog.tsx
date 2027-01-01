"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * Lies over everything. Escape and a click next to it close it. So its content needs to fill it: no padding on the dialog.
 * `onClose` comes when someone closes it, `onGone` when it's closed for any reason. That can be a moment later, on another page.
 */
export function Dialog({ isOpen, onClose, onGone, label, className, children }: { isOpen: boolean; onClose(): void; onGone(): void; label: string; className?: string; children: ReactNode }) {
  const frame = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = frame.current!;
    if (!isOpen) return;
    dialog.showModal();
    // Also when someone leaves the page. It stays around, only hidden, and an open dialog in there would lock the next page.
    return () => dialog.close();
  }, [isOpen]);
  return (
    <dialog
      ref={frame} aria-label={label} className={className}
      onCancel={({ target, currentTarget }) => { if (target === currentTarget) onClose(); }}
      onClose={({ currentTarget }) => { if (!currentTarget.open) onGone(); }}
      onClick={({ target, currentTarget }) => { if (target === currentTarget) onClose(); }}
    >
      {isOpen && children}
    </dialog>
  );
}
