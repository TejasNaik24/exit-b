import type { Metadata } from "next";
import { Suspense } from "react";
import { App } from "./App";

export const metadata: Metadata = { title: "Your map | Exit B" };

export default function MapPage() {
  // Which sample the address names is only known in the browser. Until then there's nothing, so the start screen never flashes up before a sample.
  return (
    <Suspense>
      <App />
    </Suspense>
  );
}
