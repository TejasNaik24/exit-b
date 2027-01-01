import { z } from "zod";

// What Gemini returns for one photo. The descriptions are sent to Gemini with the schema.

const coordinate = z.number().min(0).max(1000);
const pointSchema = z
  .tuple([coordinate, coordinate])
  .describe("[y, x], each 0-1000 relative to the whole photo. y comes first.");

const nodeSchema = z.object({
  id: z.string().describe("Short unique ID, e.g. J1"),
  point: pointSchema,
  kind: z
    .enum(["junction", "corner", "deadend", "exit", "stairs", "elevator", "refuge"])
    .describe(
      "exit = anything the sign marks as a way out, including an exit stairwell, but not escape equipment. " +
        "stairs = stairs NOT marked as an exit. refuge = area of refuge or rescue assistance.",
    ),
  label: z.string().nullable().describe("Text printed next to it, or null"),
  needsStairs: z
    .boolean()
    .nullable()
    .describe("For exits: true if leaving this way uses stairs, false if it doesn't, null if unclear. Otherwise null."),
});

const edgeSchema = z.object({
  from: z.string().describe("Node ID"),
  to: z.string().describe("Node ID"),
});

const hallwaySchema = z.tuple([z.string(), z.string()]);

const doorSchema = z.object({
  point: pointSchema.describe("Where the door opens onto the hallway, as [y, x]"),
  label: z.string().nullable().describe("Room number or name, or null"),
  edge: hallwaySchema
    .nullable()
    .describe("The two node IDs of the hallway this door opens onto, or null if unclear"),
});

const printedRouteSchema = z.object({
  label: z.enum(["primary", "secondary"]).nullable(),
  nodeIds: z
    .array(z.string())
    .describe("Node IDs in walking order, from you-are-here all the way to the exit"),
});

export const signSchema = z.object({
  isEvacuationMap: z.boolean(),
  floorLabel: z.string().nullable().describe("The floor name exactly as printed, or null"),
  mapCorners: z
    .object({
      topLeft: pointSchema,
      topRight: pointSchema,
      bottomRight: pointSchema,
      bottomLeft: pointSchema,
    })
    .nullable()
    .describe("Corners of the floor plan drawing, not of the whole sign. null if this isn't an evacuation map."),
  youAreHere: pointSchema.nullable().describe("The you-are-here marker as [y, x], or null if there isn't one"),
  insideRoom: z
    .boolean()
    .nullable()
    .describe(
      "true if the you-are-here marker is inside a closed room, false if it's in a hallway, lobby or open area, " +
        "null if there is no marker",
    ),
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema).describe("Walkable hallways, each joining two nodes"),
  doors: z.array(doorSchema),
  printedRoutes: z
    .array(printedRouteSchema)
    .describe("Every escape route drawn on the sign, primary first. [] if none are drawn."),
  unsure: z.array(z.string()).describe("Short notes on anything you couldn't read or had to doubt"),
});

export type Point = z.infer<typeof pointSchema>;
export type NodeKind = z.infer<typeof nodeSchema>["kind"];
export type SignReading = z.infer<typeof signSchema>;

/** A reading that has been checked. Unusable parts are gone, and `warnings` says what and why. */
export type Sign = SignReading & {
  warnings: string[];
  /** `printedRoutes` holds the positions of dropped routes in Gemini's original list. */
  dropped: { doors: number; printedRoutes: number[] };
};

export const signJsonSchema = z.toJSONSchema(signSchema, {
  override: ({ jsonSchema }) => {
    // Pairs hold two of the same thing, so say it the plain way: Gemini's docs don't cover "items: false".
    if (jsonSchema.prefixItems) {
      jsonSchema.items = jsonSchema.prefixItems[0];
      delete jsonSchema.prefixItems;
    }
  },
});
delete signJsonSchema.$schema; // Not a keyword Gemini knows.

export class SignFormatError extends Error {
  constructor(problems: string[]) {
    super(problems.join("\n"));
    this.name = "SignFormatError";
  }
}

// A second Gemini call costs daily quota, so details that routing can live without never fail a
// reading. Unreadable text becomes null, and null needsStairs is treated as "might need stairs".
const coreSchema = signSchema.extend({
  floorLabel: signSchema.shape.floorLabel.catch(null),
  mapCorners: signSchema.shape.mapCorners.catch(null),
  insideRoom: signSchema.shape.insideRoom.catch(null), // Older saved readings don't have it.
  nodes: z.array(
    nodeSchema.extend({
      label: nodeSchema.shape.label.catch(null),
      needsStairs: nodeSchema.shape.needsStairs.catch(null),
    }),
  ),
  doors: z.array(z.unknown()).catch(["unreadable list"]),
  printedRoutes: z.array(z.unknown()).catch(["unreadable list"]),
  unsure: z.array(z.string()).catch([]),
});

const looseDoorSchema = doorSchema.extend({
  label: doorSchema.shape.label.catch(null),
  edge: doorSchema.shape.edge.catch(null),
});

const looseRouteSchema = printedRouteSchema.extend({
  label: printedRouteSchema.shape.label.catch(null),
});

const quote = (id: string) => `"${id}"`;

/** Checks Gemini's answer. Throws SignFormatError only when the hallway map itself can't be trusted. */
export function parseSign(json: unknown): Sign {
  const core = coreSchema.safeParse(json);
  if (!core.success) throw new SignFormatError([z.prettifyError(core.error)]);
  const { doors: rawDoors, printedRoutes: rawRoutes, ...rest } = core.data;

  const problems: string[] = [];
  const nodes = new Map<string, SignReading["nodes"][number]>();
  for (const node of rest.nodes) {
    if (nodes.has(node.id)) problems.push(`Duplicate node ID ${quote(node.id)}`);
    nodes.set(node.id, node);
  }
  for (const { from, to } of rest.edges) {
    for (const id of [from, to]) {
      if (!nodes.has(id)) problems.push(`Edge ${quote(from)} to ${quote(to)} names unknown node ${quote(id)}`);
    }
  }
  if (problems.length > 0) throw new SignFormatError(problems);

  const warnings: string[] = [];
  const edges = rest.edges.filter(({ from, to }) => {
    if (from !== to) return true;
    warnings.push(`Dropped a hallway from ${quote(from)} to itself`);
    return false;
  });
  const isHallway = (a: string, b: string) =>
    edges.some(({ from, to }) => (from === a && to === b) || (from === b && to === a));

  for (const { id, kind, needsStairs } of rest.nodes) {
    const count = new Set(edges.filter((e) => e.from === id || e.to === id).map((e) => (e.from === id ? e.to : e.from))).size;
    if (count > 1 && (kind === "stairs" || (kind === "exit" && needsStairs !== false))) {
      warnings.push(`${quote(id)} (${kind}) joins ${count} hallways, so routes without stairs can't go past it`);
    }
  }

  const sign: Sign = {
    ...rest,
    edges,
    doors: [],
    printedRoutes: [],
    warnings,
    dropped: { doors: 0, printedRoutes: [] },
  };

  rawDoors.forEach((raw, index) => {
    const door = looseDoorSchema.safeParse(raw);
    const label = (raw as { label?: unknown } | null)?.label;
    const name = `Door ${typeof label === "string" ? label : `#${index + 1}`}`;
    if (!door.success) {
      sign.dropped.doors++;
      warnings.push(`${name} dropped: its position is unusable, so doors can't be counted on this sign`);
      return;
    }
    const { edge } = door.data;
    if (!edge) warnings.push(`${name} has no hallway, so it is placed by position`);
    else if (!isHallway(...edge)) {
      warnings.push(`${name} is placed by position: ${edge.map(quote).join(" to ")} isn't a hallway`);
    }
    sign.doors.push(door.data);
  });

  rawRoutes.forEach((raw, index) => {
    const route = looseRouteSchema.safeParse(raw);
    const name = `Printed route ${index + 1}`;
    const drop = (why: string) => {
      sign.dropped.printedRoutes.push(index);
      warnings.push(`${name} dropped: ${why}`);
    };
    if (!route.success) return drop("it is unreadable");
    const { nodeIds } = route.data;
    const unknown = nodeIds.filter((id) => !nodes.has(id));
    if (unknown.length > 0) return drop(`it names unknown nodes ${unknown.map(quote).join(", ")}`);
    if (nodeIds.length < 2) return drop("it has fewer than 2 nodes");

    for (let i = 1; i < nodeIds.length; i++) {
      const [a, b] = [nodeIds[i - 1], nodeIds[i]];
      if (!isHallway(a, b)) warnings.push(`${name} has a gap: no hallway from ${quote(a)} to ${quote(b)}`);
    }
    const end = nodes.get(nodeIds[nodeIds.length - 1])!;
    if (end.kind !== "exit" && end.kind !== "stairs") {
      warnings.push(`${name} stops at ${quote(end.id)} (${end.kind}), which isn't a way out`);
    }
    sign.printedRoutes.push(route.data);
  });

  return sign;
}
