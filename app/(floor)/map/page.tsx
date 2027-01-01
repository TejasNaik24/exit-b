import { Suspense } from "react";
import { App } from "./App";

export default function MapPage() {
  // Which sample the address names is only known in the browser. Until then there's nothing, so the start screen never flashes up before a sample.
  return (
    <Suspense>
      <App />
    </Suspense>
  );
}
