import sharp from "sharp";
import type { Route } from "../../lib/sign/route";
import type { Point, Sign } from "../../lib/sign/schema";
import { escapeHtml } from "./escape";

export const COLORS = {
  corners: "#ffd400",
  hallway: "#8a8f98",
  door: "#9c27b0",
  youAreHere: "#e53935",
  printed: "#1e66f5",
  computed: "#12a150",
  backup: "#ff7a00",
};

/** Saves a copy of the photo with everything that was read, and the routes we found, drawn on it. */
export async function drawOverlay(
  photo: string,
  size: { width: number; height: number },
  sign: Sign,
  { green, backup }: { green: Route | null; backup: Route | null },
  destination: string,
): Promise<void> {
  const { width, height } = size;
  const unit = Math.hypot(width, height) / 1000;
  const at = ([y, x]: Point) => ({ x: (x / 1000) * width, y: (y / 1000) * height });
  const nodes = new Map(sign.nodes.map((node) => [node.id, at(node.point)]));

  const line = (points: { x: number; y: number }[], color: string, thickness: number, tag = "polyline") =>
    `<${tag} points="${points.map(({ x, y }) => `${x},${y}`).join(" ")}" fill="none" stroke="${color}" ` +
    `stroke-width="${thickness * unit}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const dot = ({ x, y }: { x: number; y: number }, color: string, radius: number) =>
    `<circle cx="${x}" cy="${y}" r="${radius * unit}" fill="${color}" stroke="white" stroke-width="${unit}"/>`;

  const walkOf = ({ offHallway, points }: Route) => (offHallway ? [offHallway, ...points] : points);

  const { mapCorners: corners } = sign;
  const layers = [
    corners
      ? line(
          [corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft].map(at),
          COLORS.corners, 3, "polygon",
        )
      : "",
    ...sign.edges.map(({ from, to }) => line([nodes.get(from)!, nodes.get(to)!], COLORS.hallway, 3)),
    // Each one is narrower than the one below it, so they all show where they overlap.
    ...sign.printedRoutes.map(({ nodeIds }) => line(nodeIds.map((id) => nodes.get(id)!), COLORS.printed, 11)),
    backup ? line(walkOf(backup), COLORS.backup, 7.5) : "",
    green ? line(walkOf(green), COLORS.computed, 4) : "",
    ...sign.doors.map((door) => dot(at(door.point), COLORS.door, 4)),
    ...sign.nodes.map((node) => {
      const { x, y } = nodes.get(node.id)!;
      const name = escapeHtml(node.kind === "exit" ? `${node.id} EXIT` : node.id);
      return (
        dot({ x, y }, "black", 3) +
        `<text x="${x + 6 * unit}" y="${y - 6 * unit}" font-family="Helvetica, Arial, sans-serif" ` +
        `font-weight="bold" font-size="${13 * unit}" fill="black" stroke="white" ` +
        `stroke-width="${3 * unit}" paint-order="stroke">${name}</text>`
      );
    }),
    sign.youAreHere ? dot(at(sign.youAreHere), COLORS.youAreHere, 8) : "",
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${layers.join("")}</svg>`;
  await sharp(photo).composite([{ input: Buffer.from(svg) }]).toFile(destination);
}
