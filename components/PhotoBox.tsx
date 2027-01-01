"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { photoBox } from "@/lib/floor/camera";
import { toPixels } from "@/lib/floor/straighten";
import type { Rect, Size, Wall, XY } from "@/lib/floor/types";
import type { Part } from "@/lib/reading/found";
import type { Point } from "@/lib/sign/schema";

/** What's on the photo, in CSS pixels from its top left corner. */
export type OnPhoto = {
  width: number;
  height: number;
  /** A point of the reading. */
  at(point: Point): XY;
  parts: (Part & { points: XY[] })[];
  /** The printed lines that our own code found, longest first. */
  lines: (Wall & { length: number })[];
};

type Props = {
  src: string;
  size: Size;
  alt: string;
  parts: Part[];
  lines: Wall[];
  isShown: boolean;
  /** Gets the picture itself. 3D takes over from exactly this place. */
  hold?(picture: Element | null): void;
  className?: string;
  /** Draws on the photo, inside an <svg>. */
  children(on: OnPhoto): ReactNode;
};

/** The normal, sharp photo, as big as its space allows, with everything that was found drawn on it. */
export function PhotoBox({ src, size, alt, parts, lines, isShown, hold, className, children }: Props) {
  const slot = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Rect | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const space = slot.current!.getBoundingClientRect();
      const { x, y, width, height } = photoBox(size, space);
      setBox({ x: x - space.x, y: y - space.y, width, height });
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(slot.current!);
    return () => watcher.disconnect();
  }, [size]);

  const scale = (box?.width ?? 0) / size.width;
  const small = ({ x, y }: XY) => ({ x: x * scale, y: y * scale });
  const at = (point: Point) => small(toPixels(point, size));
  return (
    <div ref={slot} className={className}>
      {box && (
        <div className="absolute" style={{ left: box.x, top: box.y, width: box.width, height: box.height, visibility: isShown ? "visible" : "hidden" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- It can be a photo that only this browser has. */}
          <img ref={hold} src={src} alt={alt} draggable={false} className="photo block size-full" />
          <svg aria-hidden className="found absolute inset-0 size-full overflow-visible">
            {children({
              width: box.width, height: box.height, at,
              parts: parts.map((part) => ({ ...part, points: part.where.map(at) })),
              lines: lines.map(({ a, b }) => ({ a: small(a), b: small(b), length: Math.hypot(b.x - a.x, b.y - a.y) * scale })),
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
