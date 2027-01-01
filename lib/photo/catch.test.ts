import { beforeEach, describe, expect, test } from "vitest";
import { catchDrops, catchPaste } from "./catch";

const PHOTO = new File(["a photo"], "map.jpg", { type: "image/jpeg" });
const PDF = new File(["a plan"], "map.pdf", { type: "application/pdf" });

let page: EventTarget;
let heard: unknown[];
let stop: () => void;

/** An event like the browser's. Its target is the element under the pointer. */
function send(type: string, { files = [], types = files.length ? ["Files"] : [], over = "page" }: { files?: File[]; types?: string[]; over?: string } = {}) {
  const data = { files, types, dropEffect: "none" };
  const event = Object.assign(new Event(type, { cancelable: true }), type === "paste" ? { clipboardData: data } : { dataTransfer: data });
  Object.defineProperty(event, "target", { value: over });
  page.dispatchEvent(event);
  return { isOurs: event.defaultPrevented, effect: data.dropEffect };
}

const listeners = {
  onPhoto: (photo: File) => void heard.push(photo),
  onProblem: (problem: string) => void heard.push(problem),
};

beforeEach(() => {
  page = new EventTarget();
  heard = [];
  stop = catchDrops({ ...listeners, onOver: (isOver) => heard.push(isOver) }, page);
});

describe("dragging a photo over the page", () => {
  test("says so once, however many elements it passes", () => {
    send("dragenter", { files: [PHOTO], over: "page" });
    send("dragenter", { files: [PHOTO], over: "button" }); // The new one comes before the old one is left.
    send("dragleave", { files: [PHOTO], over: "page" });
    send("dragenter", { files: [PHOTO], over: "button" }); // Firefox sometimes says it twice.
    expect(heard).toEqual([true]);
    send("dragleave", { files: [PHOTO], over: "button" });
    expect(heard).toEqual([true, false]);
  });

  test("lets go of it anywhere", () => {
    expect(send("dragover", { types: ["Files"] })).toEqual({ isOurs: true, effect: "copy" });
    send("dragenter", { types: ["Files"] });
    expect(send("drop", { files: [PHOTO] }).isOurs).toBe(true);
    expect(heard).toEqual([true, false, PHOTO]);
  });

  test("says what's wrong, and never opens the file in place of the page", () => {
    expect(send("drop", { files: [PDF] }).isOurs).toBe(true);
    expect(send("drop", { types: ["text/uri-list"] }).isOurs).toBe(true);
    expect(heard).toEqual(["cant_open", "only_a_link"]);
  });

  test("leaves text alone", () => {
    for (const type of ["dragenter", "dragover", "drop"]) expect(send(type, { types: ["text/plain"] }).isOurs).toBe(false);
    expect(heard).toEqual([]);
  });

  test("leaves pictures of this page alone", () => {
    send("dragstart", { types: ["text/uri-list", "Files"] });
    for (const type of ["dragenter", "dragover", "drop"]) expect(send(type, { files: [PHOTO] }).isOurs).toBe(false);
    send("dragend");
    expect(heard).toEqual([]);
    send("dragenter", { files: [PHOTO] });
    expect(heard).toEqual([true]);
  });
});

describe("pasting", () => {
  test("does nothing where nobody asked for a photo", () => {
    expect(send("paste", { files: [PHOTO] }).isOurs).toBe(false);
    expect(heard).toEqual([]);
  });

  test("takes a photo and leaves everything else alone", () => {
    const stopPaste = catchPaste(listeners, page);
    expect(send("paste", { files: [PHOTO] }).isOurs).toBe(true);
    expect(send("paste", { types: ["text/plain"] }).isOurs).toBe(false);
    expect(send("paste", { files: [PDF] }).isOurs).toBe(true);
    stopPaste();
    send("paste", { files: [PHOTO] });
    expect(heard).toEqual([PHOTO, "cant_open"]);
  });
});

test("stops when the page is left, and takes back what it said", () => {
  send("dragenter", { files: [PHOTO] });
  stop();
  send("drop", { files: [PHOTO] });
  expect(heard).toEqual([true, false]);
});
