"use client";

import Link from "next/link";
import { SAMPLES } from "@/lib/samples";
import { useSession } from "./MapSession";

/** The sample maps, as links that open them in the app. */
export function Samples({ className }: { className?: string }) {
  const session = useSession();
  return SAMPLES.map(({ id, name }) => (
    // The address of the one that's open doesn't change. So without this, nothing would happen.
    <Link key={id} href={`/map?sample=${id}`} className={className} onNavigate={() => { if (session.state().map?.sample?.id === id) session.openSample(id); }}>{name}</Link>
  ));
}
