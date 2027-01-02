import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { SIGN_KEYS } from "../lib/reading/events";
import { googleEvents, type Timed } from "../lib/reading/fixtures/google";
import { wordsIn, type GoogleEvent } from "../lib/reading/google";
import { LIVE_RHYTHM } from "../lib/reading/liveRhythm";
import { type Rhythm, stretch } from "../lib/reading/rhythm";
import { crop } from "../lib/sign/fixtures/crop";
import { ALL, reading } from "../lib/sign/fixtures/readings";
import { fail } from "./lib/env";

// A pretend Gemini on this computer. The unchanged app talks to it over a real socket, and no reading of the day is
// used up. What it sends next can be set while it runs, at http://127.0.0.1:4010 or with a plain GET:
// /set?sign=second/01&seconds=50&mode=ok

export const MODES = {
  ok: "a good answer",
  no_headings: "a good answer, but it thinks without saying what about",
  burst: "a good answer, all at once at the end",
  not_a_map: "the photo shows something else",
  unusable_once: "the first answer is unusable, the second one is good",
  unusable_twice: "both answers are unusable",
  cut: "the answer just stops in the middle",
  busy: "too busy",
  daily_limit: "the readings of the day are used up",
  daily_limit_inside: "the same, but it says so inside the stream",
  silent: "never answers",
};
export type Mode = keyof typeof MODES;
type Setting = { sign: string; seconds: number; mode: Mode };

const FAKE_KEY = "fake";

export async function startFakeGemini(
  options: { port?: number; rhythm?: Rhythm; log?: (line: string) => void } = {},
) {
  const { port = 4010, rhythm = LIVE_RHYTHM, log = console.log } = options;
  let setting: Setting = { sign: "second/01", seconds: 50, mode: "ok" };
  let count = 0;

  async function interactions(request: IncomingMessage, response: ServerResponse) {
    const { sign, seconds, mode } = setting;
    const number = ++count;
    const began = performance.now();
    const gone = new AbortController();
    response.on("close", () => {
      gone.abort();
      if (!response.writableFinished) log(`#${number} the app hung up after ${((performance.now() - began) / 1000).toFixed(1)} s`);
    });

    const secondTry = await hears(request, "Your last answer was rejected");
    if (request.headers["x-goog-api-key"] !== FAKE_KEY) {
      log(`#${number} refused: the app sent another key than the fake one. It didn't leave this computer`);
      return refuse(response, 401, "authentication", "This is the pretend Gemini. It only takes the fake key.");
    }
    log(`#${number} asked: ${sign}, ${seconds} s, ${mode}${secondTry ? ", second try" : ""}`);

    if (mode === "silent") return;
    if (mode === "busy") return refuse(response, 503, "service_unavailable", "The model is overloaded.");
    if (mode === "daily_limit") return refuse(response, 429, ...DAILY_LIMIT);

    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const { at, event } of eventsFor(sign, mode, secondTry, stretch(rhythm, seconds))) {
      const wait = began + at * seconds * 1000 - performance.now();
      if (wait > 0) await sleep(wait, null, { signal: gone.signal });
      response.write(`event: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`);
    }
    response.end(mode === "cut" ? undefined : "event: done\ndata: [DONE]\n\n");
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "POST" && url.pathname === "/v1/interactions") {
      // It throws only when the app hangs up, and that's in the log already.
      return void interactions(request, response).catch(() => response.destroy());
    }
    response.setHeader("access-control-allow-origin", "*"); // so a test can set it from the app's own page
    if (url.pathname === "/set") {
      try {
        setting = change(setting, url.searchParams);
      } catch (error) {
        return void response.writeHead(400, { "content-type": "text/plain" }).end((error as Error).message);
      }
      if (request.headers.accept?.includes("text/html")) return void response.writeHead(303, { location: "/" }).end();
      return void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(setting));
    }
    if (url.pathname === "/") return void response.writeHead(200, { "content-type": "text/html" }).end(page(setting));
    refuse(response, 404, "not_found", "The pretend Gemini only knows POST /v1/interactions.");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === "EADDRINUSE" ? new Error(`Port ${port} is taken. Is the pretend Gemini already running?`) : error;
  });

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    get setting() {
      return setting;
    },
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** Real daily limits come with this code. Only the text tells them from a short pause. */
const DAILY_LIMIT = [
  "too_many_requests",
  "Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 6h25m34s.",
] as const;

function refuse(response: ServerResponse, status: number, code: string, message: string) {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: { code, message } }));
}

/** Reads a request to its end and only says whether these words are in it. Nothing of it is kept: the photo is in it. */
async function hears(request: IncomingMessage, words: string): Promise<boolean> {
  let found = false;
  let end = "";
  for await (const chunk of request) {
    const text = end + (chunk as Buffer).toString("latin1");
    found ||= text.includes(words);
    end = text.slice(-words.length);
  }
  return found;
}

function eventsFor(sign: string, mode: Mode, secondTry: boolean, rhythm: Rhythm): Timed[] {
  const unusable = mode === "unusable_twice" || (mode === "unusable_once" && !secondTry);
  const answer = JSON.stringify(mode === "not_a_map" ? NOT_A_MAP : answerFor(sign, unusable));
  const events = googleEvents(answer, { rhythm, ...(mode === "no_headings" && { headings: null }) });
  if (mode === "burst") return events.map(({ event }) => ({ at: 1, event }));
  if (mode === "daily_limit_inside") {
    const [code, message] = DAILY_LIMIT;
    return [events[0], { at: 0, event: { event_type: "error", error: { code, message } } as GoogleEvent }];
  }
  if (mode === "cut") {
    let left = answer.length / 2;
    return events.filter(({ event }) => {
      const before = left;
      const words = wordsIn(event);
      if (words?.from === "answer") left -= words.text.length;
      return before > 0;
    });
  }
  return events;
}

/** The hotel's photo in the app lost a strip at its top, so its saved reading has to lose it too. Height: the whole photo's. */
const readingFor = (sign: string) => (reading(sign).name === "second/01-japan-hotel" ? crop(reading(sign).reading, "hotel", 900) : reading(sign).reading);

function answerFor(sign: string, unusable: boolean) {
  const saved = readingFor(sign);
  // The saved readings are older than `insideRoom`.
  const answer = Object.fromEntries(SIGN_KEYS.map((key) => [key, saved[key] ?? null]));
  // A hallway to a point that doesn't exist. Then the whole map can't be trusted.
  return unusable ? { ...answer, edges: [...saved.edges, { from: saved.nodes[0].id, to: "J99" }] } : answer;
}

const NOT_A_MAP = {
  isEvacuationMap: false,
  floorLabel: null,
  mapCorners: null,
  youAreHere: null,
  insideRoom: null,
  nodes: [],
  edges: [],
  doors: [],
  printedRoutes: [],
  unsure: ["The photo shows a cat, not an evacuation map"],
};

function change(setting: Setting, query: URLSearchParams): Setting {
  const next = { ...setting };
  for (const [name, value] of query) {
    const seconds = value.trim() === "" ? NaN : Number(value);
    if (name === "mode" && Object.hasOwn(MODES, value)) next.mode = value as Mode;
    else if (name === "seconds" && seconds >= 0 && seconds < Infinity) next.seconds = seconds;
    else if (name === "sign" && value && ALL.some((each) => each.name.startsWith(value))) next.sign = value;
    else {
      throw new Error(
        `Nothing changed: ${name}=${value} doesn't work.\n\nmode: ${Object.keys(MODES).join(", ")}\n` +
          `seconds: any number\nsign: the start of ${ALL.map((each) => each.name).join(", ")}\n`,
      );
    }
  }
  return next;
}

function page({ sign, seconds, mode }: Setting): string {
  const link = (query: string, text: string, now: boolean) =>
    `<li><a href="/set?${query}"${now ? ' aria-current="true"' : ""}>${text}</a>`;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pretend Gemini</title>
<style>body{font:16px/1.7 system-ui;max-width:44rem;margin:2rem auto;padding:0 1rem}[aria-current]{font-weight:700}</style>
<h1>Pretend Gemini</h1>
<p>Next answer: ${reading(sign).name}, ${seconds} seconds, ${mode}.</p>
<h2>What happens</h2>
<ul>${Object.entries(MODES).map(([name, what]) => `${link(`mode=${name}`, name, name === mode)}: ${what}</li>`).join("")}</ul>
<h2>How long it takes</h2>
<ul>${[5, 50, 120].map((each) => `${link(`seconds=${each}`, `${each} seconds`, each === seconds)}</li>`).join("")}</ul>
<p>Any other number works too, such as <code>/set?seconds=20</code>.</p>
<h2>Which sign it sees</h2>
<ul>${ALL.map(({ name }) => `${link(`sign=${name}`, name, name === reading(sign).name)}</li>`).join("")}</ul>
</html>`;
}

if (process.argv[1]?.endsWith("fake-gemini.ts")) {
  startFakeGemini()
    .then(({ url }) => console.log(`Pretend Gemini: ${url}`))
    .catch(fail);
}
