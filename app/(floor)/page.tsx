import { SAMPLE_ANSWERS } from "@/lib/samples.server";
import { Home } from "./Home";

export default function HomePage() {
  const { hotel, office } = SAMPLE_ANSWERS;
  return <Home answers={{ hotel, office }} />;
}
