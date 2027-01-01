import type { Tokens } from "../../lib/sign/readSign";
import type { Route } from "../../lib/sign/route";
import type { Sign } from "../../lib/sign/schema";
import { COLORS } from "./overlay";
import { escapeHtml } from "./escape";
import type { TestSign } from "./testSet";

export type Result =
  | {
      ok: true;
      photo: string;
      /** With its thinking level, if it was given one: gemini-helium@low. */
      model: string;
      seconds: number;
      tokens: Tokens | null;
      /** US dollars on the paid tier. null if unknown. */
      cost: number | null;
      cached: boolean;
      sign: Sign;
      /** The route the app would give. */
      green: Route | null;
      /** The way out if that exit can't be used. */
      backup: Route | null;
      /** Path from the results folder. */
      overlay: string;
    }
  | { ok: false; photo: string; model: string; error: string };

/** Does our route reach the same exit as the first route printed on the sign? */
export function sameExit(sign: Sign, green: Route | null): "yes" | "no" | "none printed" | "unusable" {
  if (sign.dropped.printedRoutes.includes(0)) return "unusable";
  const first = sign.printedRoutes[0];
  if (!first) return "none printed";
  const endId = first.nodeIds[first.nodeIds.length - 1];
  const end = sign.nodes.find((node) => node.id === endId);
  if (end?.kind !== "exit" && end?.kind !== "stairs") return "unusable";
  return green?.destination.id === endId ? "yes" : "no";
}

const dollars = (cost: number | null) => (cost === null ? "unknown" : `$${cost.toFixed(4)}`);

const count = (tokens: number) => tokens.toLocaleString("en-US");

const countExits = (sign: Sign) => sign.nodes.filter((node) => node.kind === "exit").length;

export const TABLE_HEAD = ["Photo", "Model", "Seconds", "Cost", "Exits", "You are here", "Same exit"];

export function tableRow(result: Result): string[] {
  const { photo, model } = result;
  if (!result.ok) {
    const error = result.error.replace(/\s+/g, " ");
    return [photo, model, error.length > 60 ? `${error.slice(0, 59)}…` : error, "-", "-", "-", "-"];
  }
  const { sign, green, seconds, cost } = result;
  return [
    photo,
    model,
    seconds.toFixed(1),
    dollars(cost),
    String(countExits(sign)),
    sign.youAreHere ? "yes" : "no",
    sameExit(sign, green),
  ];
}

const list = (title: string, items: string[]) =>
  items.length === 0
    ? ""
    : `<h4>${title}</h4><ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;

function card(result: Result): string {
  const title = `<h3>${escapeHtml(result.model)}</h3>`;
  if (!result.ok) return `<article>${title}<p class="bad">${escapeHtml(result.error)}</p></article>`;
  const { sign, green, backup, seconds, tokens, cost, overlay } = result;
  const noRoute = sign.youAreHere ? "No route found" : "No route: can't tell where you are";
  const directions = (title: string, route: Route | null, missing: string) =>
    `<h4>${title}</h4><p class="${route ? "directions" : "bad"}">${escapeHtml(route?.text ?? missing)}</p>`;
  const src = escapeHtml(overlay.split("/").map(encodeURIComponent).join("/"));
  const facts = [
    `${seconds.toFixed(1)} s`,
    cost === null ? "cost unknown" : dollars(cost),
    tokens ? `${count(tokens.input)} tokens in, ${count(tokens.output)} out, ${count(tokens.thinking)} thinking` : "",
    `${countExits(sign)} exits`,
    `you are here: ${sign.youAreHere ? "found" : "not found"}`,
    `same exit: ${sameExit(sign, green)}`,
    sign.floorLabel ? `floor: ${sign.floorLabel}` : "",
    sign.isEvacuationMap ? "" : "not an evacuation map",
  ].filter(Boolean);
  return `<article>${title}
<p class="facts">${facts.map(escapeHtml).join(" · ")}</p>
<a href="${src}"><img src="${src}" alt="What ${escapeHtml(result.model)} read" loading="lazy"></a>
${directions("Directions (green)", green, noRoute)}
${green ? directions("If that exit is blocked (orange)", backup, "No route left") : ""}
${list("Warnings", sign.warnings)}${list("Gemini was unsure about", sign.unsure)}</article>`;
}

/** The average for each setup, over the readings whose cost is known. */
function costPerSign(results: Result[]): string {
  const costs = new Map<string, number[]>();
  for (const result of results) {
    if (result.ok && result.cost !== null) costs.set(result.model, [...(costs.get(result.model) ?? []), result.cost]);
  }
  return [...costs]
    .map(([model, each]) => `<li>${escapeHtml(model)}: ${dollars(each.reduce((a, b) => a + b) / each.length)} per sign</li>`)
    .join("");
}

const LEGEND: [keyof typeof COLORS, string][] = [
  ["corners", "map corners"],
  ["hallway", "hallways"],
  ["door", "doors"],
  ["youAreHere", "you are here"],
  ["printed", "printed routes"],
  ["computed", "route the app gives"],
  ["backup", "backup if that exit is blocked"],
];

function rightAnswer(sign: TestSign | undefined): string {
  if (!sign) return "";
  const rows = [["Answer", sign.answer], ["Backup", sign.backup ?? "None"], ["Note", sign.note ?? ""]];
  return `<dl>${rows
    .filter(([, text]) => text)
    .map(([name, text]) => `<dt>${name}</dt><dd>${escapeHtml(text)}</dd>`)
    .join("")}</dl>`;
}

export function buildPage(results: Result[], testSet: TestSign[] = []): string {
  const cells = (tag: string, row: string[]) =>
    `<tr>${row.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join("")}</tr>`;
  const photos = [...new Set(results.map((result) => result.photo))];
  return `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Exit B sign readings</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; margin: 2rem; }
  table { border-collapse: collapse; }
  th, td { text-align: left; padding: .35rem .9rem .35rem 0; border-bottom: 1px solid #8885; }
  h2 { margin: 3rem 0 .75rem; overflow-wrap: anywhere; }
  h3, h4 { margin: 0; }
  h4 { margin-top: 1rem; font-size: .9rem; }
  p, ul { margin: .25rem 0; }
  ul { padding-left: 1.2rem; }
  .photo { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 2rem; }
  article { min-width: 0; overflow-wrap: anywhere; }
  img { width: 100%; height: auto; margin-top: .5rem; }
  .legend { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; padding: 0; list-style: none; }
  .legend span { display: inline-block; width: 1.5rem; height: .4rem; margin-right: .4rem; vertical-align: middle; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: .15rem 1rem; max-width: 60rem; margin: 0 0 1.25rem; }
  dt { font-weight: 600; }
  dd { margin: 0; }
  .facts { font-size: .9rem; }
  .directions { font-size: 1.1rem; }
  .bad { color: light-dark(#b3261e, #ff8a80); }
</style>
<h1>Exit B sign readings</h1>
<table>${cells("th", TABLE_HEAD)}${results.map((result) => cells("td", tableRow(result))).join("")}</table>
<p>Cost is what the paid tier charges, with thinking at the output price. The free tier charges nothing.</p>
<ul>${costPerSign(results)}</ul>
<p>"Same exit" says if our route ends where the first route drawn on the sign does. Both come from the same reading, so a yes doesn't prove the map was read correctly. Check the pictures.</p>
<ul class="legend">${LEGEND.map(([key, name]) => `<li><span style="background:${COLORS[key]}"></span>${name}</li>`).join("")}</ul>
${photos
  .map((photo) => {
    const cards = results.filter((result) => result.photo === photo).map(card);
    const answer = rightAnswer(testSet.find(({ file }) => file === photo));
    return `<h2>${escapeHtml(photo)}</h2>${answer}<section class="photo">${cards.join("\n")}</section>`;
  })
  .join("\n")}
</html>
`;
}
