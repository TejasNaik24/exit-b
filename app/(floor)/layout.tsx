import { FloorTheater } from "@/components/FloorTheater";
import { MapSession } from "@/components/MapSession";

export default function FloorLayout({ children }: LayoutProps<"/">) {
  return (
    <MapSession>
      <FloorTheater>{children}</FloorTheater>
    </MapSession>
  );
}
