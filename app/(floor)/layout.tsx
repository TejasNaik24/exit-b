import { Drop } from "@/components/Drop";
import { DropNote } from "@/components/DropNote";
import { FloorTheater } from "@/components/FloorTheater";
import { MapSession } from "@/components/MapSession";

export default function FloorLayout({ children }: LayoutProps<"/">) {
  return (
    <MapSession>
      <Drop>
        <FloorTheater>{children}</FloorTheater>
        <DropNote />
      </Drop>
    </MapSession>
  );
}
