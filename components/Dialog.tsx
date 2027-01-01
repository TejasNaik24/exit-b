"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Lies over everything. Escape and a click next to it close it. So its content needs to fill it: no padding on the dialog. */
export function Dialog({ isOpen, onClose, label, className, children }: { isOpen: boolean; onClose(): void; label: string; className?: string; children: ReactNode }) {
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
      onClose={({ currentTarget }) => { if (!currentTarget.open) onClose(); }}
      onClick={({ target, currentTarget }) => { if (target === currentTarget) onClose(); }}
    >
      {isOpen && children}
    </dialog>
  );
}
