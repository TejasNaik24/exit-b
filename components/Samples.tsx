"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";
import { type SampleId, SAMPLES } from "@/lib/samples";
import { useSession } from "./MapSession";

/** The sample maps, as links that open them in the app. Each one is a small print of its photo. */
export function Samples() {
  const session = useSession();
  const isInApp = usePathname() === "/map";
  /** The address of the one that's open doesn't change. So without this, nothing would happen. From another page, a live reading stays as it is. */
  const startOver = (id: SampleId) => {
    const { map } = session.state();
    if (map?.sample?.id === id && (isInApp || map.by !== "live")) session.openSample(id);
  };
  return SAMPLES.map(({ id, name, photo: { src, width, height }, cut }) => (
    <Link key={id} href={`/map?sample=${id}`} className="sample" onNavigate={() => startOver(id)}>
      <span className="print" style={{ "--ratio": width / height, "--cut": cut } as CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element -- The same file that opens with a click, so it's there already. */}
        <img src={src} alt="" width={width} height={height} />
      </span>
      <span className="words">{name}</span>
    </Link>
  ));
}
