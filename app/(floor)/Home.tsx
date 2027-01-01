"use client";

import Link from "next/link";
import { useOpenPhoto } from "@/components/MapSession";
import { useCaughtPhotos } from "@/components/useCaughtPhotos";
import { SAMPLES } from "@/lib/samples";
import { NOTICES } from "@/lib/words";

// Only what works already. The real landing page comes in phase 4.
export function Home() {
  const openPhoto = useOpenPhoto();
  const isOver = useCaughtPhotos(openPhoto);
  return (
    <main className="grid max-w-96 gap-4 p-6">
      <h1 className="text-3xl font-semibold">Exit B</h1>
      <input type="file" accept="image/*" aria-label="Take a photo" onChange={({ target }) => target.files?.[0] && openPhoto(target.files[0])} />
      <p>{NOTICES.photo}</p>
      <p>{NOTICES.practice}</p>
      {SAMPLES.map(({ id, name }) => <Link key={id} href={`/map?sample=${id}`} className="min-h-11 border px-4 py-2">{name}</Link>)}
      <Link href="/map" className="min-h-11 border px-4 py-2">Open the app</Link>
      {isOver && <p className="pointer-events-none fixed inset-0 grid place-items-center bg-white/90 text-4xl">Drop it anywhere</p>}
    </main>
  );
}
