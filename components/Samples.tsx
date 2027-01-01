"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type SampleId, SAMPLES } from "@/lib/samples";
import { useSession } from "./MapSession";

/** The sample maps, as links that open them in the app. */
export function Samples({ className }: { className?: string }) {
  const session = useSession();
  const isInApp = usePathname() === "/map";
  /** The address of the one that's open doesn't change. So without this, nothing would happen. From another page, a live reading stays as it is. */
  const startOver = (id: SampleId) => {
    const { map } = session.state();
    if (map?.sample?.id === id && (isInApp || map.by !== "live")) session.openSample(id);
  };
  return SAMPLES.map(({ id, name }) => (
    <Link key={id} href={`/map?sample=${id}`} className={className} onNavigate={() => startOver(id)}>{name}</Link>
  ));
}
